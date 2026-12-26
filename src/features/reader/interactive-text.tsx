import { setStringAsync } from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { Alert, BackHandler, Platform, Pressable, StyleSheet, ToastAndroid, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useDatabase } from '@/db/database-provider';
import type { VocabularyEntry } from '@/db/schema';
import { usePhonetics } from '@/features/phonetics/phonetics-provider';
import { PhoneticsError } from '@/features/phonetics/service';
import { createVocabularyRepository } from '@/features/vocabulary/repository';
import { normalizeText } from '@/features/vocabulary/text';
import { useTheme } from '@/hooks/use-theme';
import { appSupport } from '@/lib/app-support';

import type { Block } from './model';
import { createMarks } from './niqqud';
import { parseMessage, type PageColors, type ToolbarAction, type ToPage } from './page/bridge';
import { buildPage } from './page/page';
import { ReaderDialog } from './reader-dialog';
import {
  marksByBlock,
  niqqudState,
  resolveSelection,
  selectedText,
  surroundingSentence,
  toChunks,
  toPageBlock,
  type SelectedPart,
  type Selection,
} from './render';
import type { BlockOutline, Mark, ReadingPosition } from './repository';
import { createSavedWords, type SavedWords } from './saved-words';
import { languageOf, tokenize } from './tokens';
import { TranslateDialog } from './translate-dialog';

const MAX_EXAMPLE = 300;

/** A text made of blocks, and what the user added to it: a document, or a transcript. */
export type TextSource = {
  outline(): BlockOutline[];
  /** In reading order. */
  blocks(ids: string[]): Block[];
  marks(blockIds: string[]): Mark[];
  addMarks(marks: Mark[]): void;
  removeMarks(places: Pick<Mark, 'blockId' | 'token'>[]): void;
  getPosition(): ReadingPosition | null;
  savePosition(position: ReadingPosition): void;
  /** The picture of an image block as a data URI. */
  image?(asset: string): string | undefined;
  /** What surrounds a selection, when the block alone says too little. */
  contextOf?(parts: SelectedPart[]): string | null;
};

export type InteractiveTextHandle = {
  send: (message: ToPage) => void;
  /** The block where the selection begins, or null without one. */
  selectedBlock: () => string | null;
};

export type PageInfo = {
  /** Both start at 1 and are 0 while they are not known. */
  page: number;
  pages: number;
  /** From 0 to 1, by the text. */
  progress: number;
  /** The pages go on to the left. */
  rtl: boolean;
};

type Dialog =
  | { name: 'translate'; text: string; language: 'hebrew' | 'english'; context: string }
  | { name: 'saved'; entries: VocabularyEntry[]; onNew: () => void };

type Props = {
  ref?: Ref<InteractiveTextHandle>;
  source: TextSource;
  /** Words are saved here, whatever dictionary is active. */
  dictionaryId: string;
  fontSize: number;
  /** Tells the word dialog where to return to. */
  entryParams: Record<string, string>;
  /** More about a new word, such as where it was heard. */
  newEntryParams?: (parts: SelectedPart[]) => Record<string, string>;
  /** The text was touched while something was open over it. */
  onDismiss?: () => void;
  onPage?: (info: PageInfo) => void;
  /** The volume keys turn the pages. */
  volumeKeys?: boolean;
};

/** Where every block is, and how much text comes before it. */
function indexOutline(outline: BlockOutline[]) {
  const chunks = toChunks(outline);
  const chunkOf = new Map(chunks.flatMap(({ ids }, index) => ids.map((id) => [id, index] as const)));
  const places = new Map<string, { order: number; before: number }>();
  let total = 0;
  let rightToLeft = 0;
  outline.forEach(({ id, length, direction }, order) => {
    if (direction === 'rtl') rightToLeft += length;
    places.set(id, { order, before: total });
    total += length;
  });
  return { outline, chunks, chunkOf, places, total, rtl: rightToLeft * 2 > total };
}

/**
 * Text in which every word can be selected: tap for one, drag for more, and four actions on the
 * selection. Shown page by page; blocks are read from the source when they are about to be shown.
 */
export function InteractiveText({
  ref,
  source,
  dictionaryId,
  fontSize,
  entryParams,
  newEntryParams,
  onDismiss,
  onPage,
  volumeKeys = false,
}: Props) {
  const router = useRouter();
  const theme = useTheme();
  const db = useDatabase();
  // The dictionary of the text, which stays the same whatever happens elsewhere.
  const vocabulary = useMemo(
    () => createVocabularyRepository(db, dictionaryId, { newId: randomUUID }),
    [db, dictionaryId]
  );
  const { service: phonetics } = usePhonetics();

  const [html] = useState(() => buildPage(randomUUID()));
  const [text] = useState(() => indexOutline(source.outline()));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  /** Raised to start the page over after the system has ended its process. */
  const [attempt, setAttempt] = useState(0);

  const webView = useRef<WebView<object>>(null);
  const selected = useRef<{ id: number; parts: SelectedPart[] } | null>(null);
  const niqqudRun = useRef<AbortController | null>(null);
  const position = useRef<ReadingPosition | null>(null);
  const pages = useRef({ page: 0, pages: 0 });
  /** Which words are in the dictionary, and the blocks the page has been told about. */
  const savedWords = useRef<SavedWords | null>(null);
  const shownBlocks = useRef(new Set<string>());

  const colors = useMemo(
    (): PageColors => ({
      text: theme.text,
      background: theme.background,
      secondary: theme.textSecondary,
      accent: theme.accent,
      highlight: theme.background === '#000000' ? '#1F4B7A' : '#BBD9F8',
      panel: theme.backgroundElement,
      saved: theme.saved,
    }),
    [theme]
  );

  const send = useCallback((message: ToPage) => {
    webView.current?.postMessage(JSON.stringify(message));
  }, []);

  useImperativeHandle(
    ref,
    () => ({ send, selectedBlock: () => selected.current?.parts[0].block.id ?? null }),
    [send]
  );
  useEffect(() => send({ type: 'colors', colors }), [send, colors]);
  useEffect(() => send({ type: 'size', size: fontSize }), [send, fontSize]);
  useEffect(() => () => niqqudRun.current?.abort(), []);

  const loadBlocks = useCallback(
    (ids: string[]) => {
      const marks = marksByBlock(source.marks(ids));
      const findSaved = (savedWords.current ??= createSavedWords(vocabulary.allSides()));
      ids.forEach((id) => shownBlocks.current.add(id));
      return source
        .blocks(ids)
        .map((block) =>
          toPageBlock(
            block,
            marks.get(block.id),
            block.asset ? source.image?.(block.asset) : undefined,
            findSaved(block.text)
          )
        );
    },
    [source, vocabulary]
  );

  /** Tells the page what the icons should show for the current selection. */
  const updateToolbar = useCallback(() => {
    const current = selected.current;
    if (!current) return;
    const { parts } = current;
    const marks = marksByBlock(source.marks(parts.map(({ block }) => block.id)));
    const plain = selectedText(parts);
    const { possible, active } = niqqudState(parts, marks);
    send({
      type: 'toolbar',
      id: current.id,
      saved: vocabulary.findSide(languageOf(plain), plain).length > 0,
      niqqud: active,
      canNiqqud: possible,
      busy: niqqudRun.current !== null,
    });
  }, [source, vocabulary, send]);

  // Also runs when coming back from the word dialog, where the word may have been saved.
  useFocusEffect(
    useCallback(() => {
      updateToolbar();
      if (shownBlocks.current.size === 0) return;
      const findSaved = (savedWords.current = createSavedWords(vocabulary.allSides()));
      const blocks = source.blocks([...shownBlocks.current]);
      send({ type: 'saved', words: Object.fromEntries(blocks.map(({ id, text: own }) => [id, findSaved(own)])) });
    }, [updateToolbar, vocabulary, source, send])
  );

  const covered = dialog !== null;
  useFocusEffect(
    useCallback(() => {
      if (!volumeKeys || covered || !appSupport) return;
      const support = appSupport;
      const subscription = support.addListener('onVolumeKey', ({ up }) => send({ type: 'turn', forward: up }));
      support.captureVolumeKeys(true);
      return () => {
        support.captureVolumeKeys(false);
        subscription.remove();
      };
    }, [volumeKeys, covered, send])
  );

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (dialog) setDialog(null);
        else if (selected.current) send({ type: 'deselect' });
        else return false;
        return true;
      });
      return () => subscription.remove();
    }, [dialog, send])
  );

  const open = () => {
    selected.current = null;
    const saved = position.current ?? source.getPosition();
    let anchor: Extract<ToPage, { type: 'open' }>['anchor'] = null;
    if (saved) {
      const known = text.chunkOf.has(saved.blockId);
      // The page may have been recognized again, which replaced its blocks.
      const block = known
        ? saved.blockId
        : (text.outline.find(({ section }) => section >= saved.section)?.id ?? text.outline.at(-1)?.id);
      if (block !== undefined) {
        anchor = {
          chunk: text.chunkOf.get(block) ?? 0,
          block,
          word: known ? saved.token : 0,
        };
      }
    }
    shownBlocks.current.clear();
    send({ type: 'open', chunks: text.chunks.length, anchor, rtl: text.rtl, size: fontSize, colors });
  };

  const tellPage = () => onPage?.({ ...pages.current, progress: position.current?.progress ?? 0, rtl: text.rtl });

  const savePosition = (block: string, word: number, end: boolean) => {
    const place = text.places.get(block);
    if (!place) return;
    const [content] = source.blocks([block]);
    const start = tokenize(content?.text ?? '')[word]?.start ?? 0;
    const progress = end ? 1 : Math.min(1, (place.before + start) / Math.max(1, text.total));
    position.current = { blockId: block, section: content?.section ?? 1, token: word, offset: 0, progress };
    source.savePosition(position.current);
    tellPage();
  };

  const select = (selectionId: number, selection: Selection) => {
    const from = text.places.get(selection.start.block)?.order;
    const to = text.places.get(selection.end.block)?.order;
    if (from === undefined || to === undefined || to < from) return;
    const ids = text.outline.slice(from, to + 1).map((block) => block.id);
    const parts = resolveSelection(source.blocks(ids), selection);
    selected.current = parts && { id: selectionId, parts };
    updateToolbar();
  };

  const copy = async (parts: SelectedPart[]) => {
    const marks = marksByBlock(source.marks(parts.map(({ block }) => block.id)));
    await setStringAsync(selectedText(parts, marks));
    // Newer versions of Android show their own message.
    if (Platform.OS === 'android' && Platform.Version < 33) {
      ToastAndroid.show('Copied', ToastAndroid.SHORT);
    }
  };

  const save = (parts: SelectedPart[]) => {
    const plain = selectedText(parts).replace(/\s+/g, ' ').trim();
    const language = languageOf(plain);
    const add = () => {
      const sentence = language === 'hebrew' ? surroundingSentence(parts) : null;
      const useful =
        sentence !== null &&
        sentence.length <= MAX_EXAMPLE &&
        normalizeText(sentence).replace(/[.!?]+$/, '') !== normalizeText(plain);
      router.push({
        pathname: '/entry',
        params: {
          prefill: plain,
          language,
          ...(useful && { example: sentence }),
          ...newEntryParams?.(parts),
          ...entryParams,
          dictionary: dictionaryId,
        },
      });
    };
    const entries = vocabulary.findSide(language, plain);
    if (entries.length === 0) add();
    else setDialog({ name: 'saved', entries, onNew: add });
  };

  const toggleNiqqud = async (parts: SelectedPart[]) => {
    if (niqqudRun.current) return;
    const marks = marksByBlock(source.marks(parts.map(({ block }) => block.id)));
    const state = niqqudState(parts, marks);
    if (state.targets.length === 0) {
      ToastAndroid.show('These words already have niqqud in the text', ToastAndroid.SHORT);
      return;
    }
    const changed = [...new Set(state.targets.map(({ part }) => part.block.id))];
    if (state.active) {
      source.removeMarks(
        state.targets.map(({ part, token }) => ({ blockId: part.block.id, token: token.index }))
      );
    } else {
      const run = new AbortController();
      niqqudRun.current = run;
      updateToolbar();
      try {
        const created = await createMarks(state, phonetics, run.signal);
        if (run.signal.aborted) return;
        source.addMarks(created);
      } catch (error) {
        if (run.signal.aborted) return;
        const code = error instanceof PhoneticsError ? error.code : 'failed';
        if (code === 'model-missing' || code === 'unsupported') router.push('/phonetics');
        else {
          console.warn('Could not add niqqud', error);
          Alert.alert('Could not add niqqud', 'The text was not changed.');
        }
        return;
      } finally {
        niqqudRun.current = null;
        updateToolbar();
      }
    }
    send({ type: 'blocks', blocks: loadBlocks(changed) });
    updateToolbar();
  };

  const act = (name: ToolbarAction, selectionId: number) => {
    const current = selected.current;
    if (!current || current.id !== selectionId) return;
    const { parts } = current;
    if (name === 'copy') copy(parts).catch((error) => console.warn('Could not copy', error));
    else if (name === 'save') save(parts);
    else if (name === 'niqqud') toggleNiqqud(parts);
    else {
      const plain = selectedText(parts).trim();
      setDialog({
        name: 'translate',
        text: plain,
        language: languageOf(plain),
        context: (source.contextOf ?? surroundingSentence)(parts) ?? '',
      });
    }
  };

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    const message = parseMessage(nativeEvent.data);
    if (message === null) return;
    switch (message.type) {
      case 'ready':
        return open();
      case 'need': {
        const chunk = text.chunks[message.index];
        if (chunk) send({ type: 'chunk', index: message.index, blocks: loadBlocks(chunk.ids) });
        return;
      }
      case 'position':
        return savePosition(message.block, message.word, message.end);
      case 'pages':
        pages.current = { page: message.page, pages: message.pages };
        return tellPage();
      case 'select':
        return select(message.id, message);
      case 'deselect':
        selected.current = null;
        return;
      case 'action':
        return act(message.name, message.id);
      case 'dismiss':
        return onDismiss?.();
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <View
        style={styles.screen}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={covered}>
        <WebView<object>
          key={attempt}
          ref={webView}
          source={{ html }}
          onMessage={onMessage}
          // Nothing but the page itself is ever loaded; its links and scripts are not of the book.
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
          setSupportMultipleWindows={false}
          allowFileAccess={false}
          domStorageEnabled={false}
          cacheEnabled={false}
          geolocationEnabled={false}
          mixedContentMode="never"
          textZoom={100}
          setBuiltInZoomControls={false}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
          overScrollMode="never"
          onRenderProcessGone={() => setAttempt((current) => current + 1)}
          style={{ backgroundColor: theme.background }}
        />
      </View>
      {dialog?.name === 'translate' && <TranslateDialog {...dialog} onClose={() => setDialog(null)} />}
      {dialog?.name === 'saved' && (
        <ReaderDialog title="Already in this dictionary" onClose={() => setDialog(null)}>
          {dialog.entries.map((entry) => (
            <Pressable
              key={entry.id}
              accessibilityRole="button"
              accessibilityHint="Opens the entry"
              onPress={() => {
                setDialog(null);
                router.push({
                  pathname: '/entry',
                  params: { ...entryParams, id: entry.id, dictionary: dictionaryId },
                });
              }}
              style={({ pressed }) => [
                styles.entry,
                { backgroundColor: theme.backgroundElement },
                pressed && styles.pressed,
              ]}>
              <ThemedText style={styles.bold}>{entry.hebrew}</ThemedText>
              <ThemedText>{entry.english}</ThemedText>
            </Pressable>
          ))}
          <Button
            label="Add another meaning"
            onPress={() => {
              setDialog(null);
              dialog.onNew();
            }}
          />
        </ReaderDialog>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  pressed: {
    opacity: 0.4,
  },
  entry: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  bold: {
    fontWeight: 700,
  },
});
