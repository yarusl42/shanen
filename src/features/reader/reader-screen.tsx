import { setStringAsync } from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import { NavigationBar } from 'expo-navigation-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Platform, Pressable, StyleSheet, ToastAndroid, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useDatabase } from '@/db/database-provider';
import type { ReaderDocument, VocabularyEntry } from '@/db/schema';
import { getSetting, setSetting } from '@/db/settings';
import { usePhonetics } from '@/features/phonetics/phonetics-provider';
import { PhoneticsError } from '@/features/phonetics/service';
import { createVocabularyRepository } from '@/features/vocabulary/repository';
import { normalizeText } from '@/features/vocabulary/text';
import { useTheme } from '@/hooks/use-theme';

import { readImage } from './files';
import { createMarks } from './niqqud';
import { parseMessage, type PageColors, type ToolbarAction, type ToPage } from './page/bridge';
import { buildPage } from './page/page';
import { ReaderDialog } from './reader-dialog';
import { useReaderRepository } from './reader-context';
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
import type { BlockOutline, ReadingPosition } from './repository';
import { languageOf, tokenize } from './tokens';
import { TranslateDialog } from './translate-dialog';

/** The blank strip above the text. A tap there opens the menu, so it must not cover any words. */
const MENU_ZONE = 44;
const FONT_SIZES = { min: 14, max: 40, step: 2, initial: 20 };
const MAX_EXAMPLE = 300;

type Dialog =
  | { name: 'translate'; text: string; language: 'hebrew' | 'english'; context: string }
  | { name: 'saved'; entries: VocabularyEntry[]; onNew: () => void };

export function ReaderScreen({ id }: { id: string }) {
  const router = useRouter();
  const repository = useReaderRepository();
  const [document] = useState(() => repository.get(id));

  if (!document) {
    return (
      <View style={styles.missing}>
        <ThemedText>This text no longer exists.</ThemedText>
        <Button label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/reader'))} />
      </View>
    );
  }
  return <OpenDocument document={document} />;
}

/** Where every block is, and how much text comes before it. */
function indexOutline(outline: BlockOutline[]) {
  const chunks = toChunks(outline);
  const chunkOf = new Map(chunks.flatMap(({ ids }, index) => ids.map((id) => [id, index] as const)));
  const places = new Map<string, { order: number; before: number }>();
  let total = 0;
  outline.forEach(({ id, length }, order) => {
    places.set(id, { order, before: total });
    total += length;
  });
  return { outline, chunks, chunkOf, places, total };
}

function OpenDocument({ document }: { document: ReaderDocument }) {
  const { id, dictionaryId } = document;
  const router = useRouter();
  const theme = useTheme();
  const db = useDatabase();
  const repository = useReaderRepository();
  // The dictionary of the text, which stays the same whatever happens elsewhere.
  const vocabulary = useMemo(
    () => createVocabularyRepository(db, dictionaryId, { newId: randomUUID }),
    [db, dictionaryId]
  );
  const { service: phonetics } = usePhonetics();

  const [html] = useState(() => buildPage(randomUUID()));
  const [text] = useState(() => indexOutline(repository.outline(id)));
  const [fontSize, setFontSize] = useState(() => {
    const saved = Number(getSetting(db, 'readerFontSize'));
    return saved >= FONT_SIZES.min && saved <= FONT_SIZES.max ? saved : FONT_SIZES.initial;
  });
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [focused, setFocused] = useState(true);
  /** Raised to start the page over after the system has ended its process. */
  const [attempt, setAttempt] = useState(0);

  const webView = useRef<WebView<object>>(null);
  const selected = useRef<{ id: number; parts: SelectedPart[] } | null>(null);
  const niqqudRun = useRef<AbortController | null>(null);
  const position = useRef<ReadingPosition | null>(null);

  const colors = useMemo(
    (): PageColors => ({
      text: theme.text,
      background: theme.background,
      secondary: theme.textSecondary,
      accent: theme.accent,
      highlight: theme.background === '#000000' ? '#1F4B7A' : '#BBD9F8',
      panel: theme.backgroundElement,
    }),
    [theme]
  );

  const send = useCallback((message: ToPage) => {
    webView.current?.postMessage(JSON.stringify(message));
  }, []);

  useEffect(() => send({ type: 'colors', colors }), [send, colors]);
  useEffect(() => () => niqqudRun.current?.abort(), []);

  const loadBlocks = useCallback(
    (ids: string[], images: boolean) => {
      const marks = marksByBlock(repository.marks(id, ids));
      return repository
        .blocks(id, ids)
        .map((block) =>
          toPageBlock(
            block,
            marks.get(block.id),
            images && block.asset ? readImage(id, block.asset) : undefined
          )
        );
    },
    [repository, id]
  );

  /** Tells the page what the icons should show for the current selection. */
  const updateToolbar = useCallback(() => {
    const current = selected.current;
    if (!current) return;
    const { parts } = current;
    const marks = marksByBlock(repository.marks(id, parts.map(({ block }) => block.id)));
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
  }, [repository, vocabulary, send, id]);

  // Also runs when coming back from the word dialog, where the word may have been saved.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      updateToolbar();
      return () => setFocused(false);
    }, [updateToolbar])
  );

  const changeMenu = useCallback(
    (open: boolean) => {
      setMenu(open);
      send({ type: 'overlay', open });
    },
    [send]
  );

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (dialog) setDialog(null);
        else if (menu) changeMenu(false);
        else if (selected.current) send({ type: 'deselect' });
        else return false;
        return true;
      });
      return () => subscription.remove();
    }, [dialog, menu, changeMenu, send])
  );

  const open = () => {
    selected.current = null;
    const saved = position.current ?? repository.getPosition(id);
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
          offset: known ? saved.offset : 0,
        };
      }
    }
    send({ type: 'open', chunks: text.chunks.map(({ length }) => length), anchor, size: fontSize, colors });
  };

  const savePosition = (block: string, word: number, offset: number, end: boolean) => {
    const place = text.places.get(block);
    if (!place) return;
    const [content] = repository.blocks(id, [block]);
    const start = tokenize(content?.text ?? '')[word]?.start ?? 0;
    const progress = end ? 1 : Math.min(1, (place.before + start) / Math.max(1, text.total));
    position.current = { blockId: block, section: content?.section ?? 1, token: word, offset, progress };
    repository.savePosition(id, position.current);
  };

  const select = (selectionId: number, selection: Selection) => {
    const from = text.places.get(selection.start.block)?.order;
    const to = text.places.get(selection.end.block)?.order;
    if (from === undefined || to === undefined || to < from) return;
    const ids = text.outline.slice(from, to + 1).map((block) => block.id);
    const parts = resolveSelection(repository.blocks(id, ids), selection);
    selected.current = parts && { id: selectionId, parts };
    updateToolbar();
  };

  const copy = async (parts: SelectedPart[]) => {
    const marks = marksByBlock(repository.marks(id, parts.map(({ block }) => block.id)));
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
          reader: id,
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
    const marks = marksByBlock(repository.marks(id, parts.map(({ block }) => block.id)));
    const state = niqqudState(parts, marks);
    if (state.targets.length === 0) {
      ToastAndroid.show('These words already have niqqud in the text', ToastAndroid.SHORT);
      return;
    }
    const changed = [...new Set(state.targets.map(({ part }) => part.block.id))];
    if (state.active) {
      repository.removeMarks(
        id,
        state.targets.map(({ part, token }) => ({ blockId: part.block.id, token: token.index }))
      );
    } else {
      const run = new AbortController();
      niqqudRun.current = run;
      updateToolbar();
      try {
        const created = await createMarks(state, phonetics, run.signal);
        if (run.signal.aborted) return;
        repository.addMarks(id, created);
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
    send({ type: 'blocks', blocks: loadBlocks(changed, true) });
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
        context: surroundingSentence(parts) ?? '',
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
        if (chunk) send({ type: 'chunk', index: message.index, blocks: loadBlocks(chunk.ids, true) });
        return;
      }
      case 'position':
        return savePosition(message.block, message.word, message.offset, message.end);
      case 'select':
        return select(message.id, message);
      case 'deselect':
        selected.current = null;
        return;
      case 'action':
        return act(message.name, message.id);
      case 'dismiss':
        return setMenu(false);
    }
  };

  const changeFontSize = (change: number) => {
    const next = Math.min(FONT_SIZES.max, Math.max(FONT_SIZES.min, fontSize + change));
    setFontSize(next);
    setSetting(db, 'readerFontSize', String(next));
    send({ type: 'size', size: next });
  };

  const covered = dialog !== null;
  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      {focused && (
        <>
          <StatusBar hidden />
          <NavigationBar hidden />
        </>
      )}
      <View
        style={styles.screen}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={covered}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Reader menu"
          accessibilityState={{ expanded: menu }}
          onPress={() => changeMenu(!menu)}
          style={styles.zone}
        />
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
        {menu && (
          <View style={[styles.menu, { backgroundColor: theme.backgroundElement }]}>
            <MenuButton
              label="Back to the library"
              icon={{ ios: 'arrow.left', android: 'arrow_back', web: 'arrow_back' }}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/reader'))}
            />
            <View style={styles.gap} />
            <MenuButton
              label="Smaller text"
              icon={{ ios: 'textformat.size.smaller', android: 'text_decrease', web: 'text_decrease' }}
              disabled={fontSize <= FONT_SIZES.min}
              onPress={() => changeFontSize(-FONT_SIZES.step)}
            />
            <MenuButton
              label="Larger text"
              icon={{ ios: 'textformat.size.larger', android: 'text_increase', web: 'text_increase' }}
              disabled={fontSize >= FONT_SIZES.max}
              onPress={() => changeFontSize(FONT_SIZES.step)}
            />
          </View>
        )}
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
                  params: { id: entry.id, reader: id, dictionary: dictionaryId },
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

type MenuButtonProps = {
  label: string;
  icon: React.ComponentProps<typeof SymbolView>['name'];
  disabled?: boolean;
  onPress: () => void;
};

function MenuButton({ label, icon, disabled = false, onPress }: MenuButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.menuButton, (pressed || disabled) && styles.pressed]}>
      <SymbolView name={icon} tintColor={theme.text} size={26} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  missing: {
    flex: 1,
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  zone: {
    height: MENU_ZONE,
  },
  menu: {
    position: 'absolute',
    top: MENU_ZONE,
    left: Spacing.two,
    right: Spacing.two,
    flexDirection: 'row',
    borderRadius: Spacing.three,
    padding: Spacing.one,
    elevation: 6,
  },
  gap: {
    flex: 1,
  },
  menuButton: {
    width: 56,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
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
