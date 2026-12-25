import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { ReaderPage } from '@/db/schema';
import { useTheme } from '@/hooks/use-theme';

import { originalPath, previewFile } from './files';
import { LanguageChoice } from './language-choice';
import { finishBlocks } from './model';
import { missingPageNotice, pagePrefix } from './pdf/import-pdf';
import { nativePdf } from './pdf/native';
import { LOW_CONFIDENCE, textToBlocks, type RecognitionLanguages } from './pdf/recognition';
import { useRecognition } from './pdf/use-recognition';
import { useReaderRepository } from './reader-context';
import { hasHebrew } from './tokens';

const PREVIEW_WIDTH = 1000;

/** One page of a PDF next to its text, which can be recognized, corrected, accepted or left out. */
export function PageReviewScreen({ id, page }: { id: string; page: number }) {
  const router = useRouter();
  const theme = useTheme();
  const repository = useReaderRepository();
  const { service, state } = useRecognition();
  const load = () => repository.pages(id).find((row) => row.page === page) ?? null;
  const [row, setRow] = useState<ReaderPage | null>(load);
  const [text, setText] = useState(row?.draft?.text ?? '');
  const [picture, setPicture] = useState<{ uri: string; ratio: number } | 'failed' | null>(null);
  const [languages, setLanguages] = useState<RecognitionLanguages>('heb+eng');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => {
    let active = true;
    const { uri, path } = previewFile(`${id}-${page}.jpg`);
    const show = async () => {
      if (!nativePdf) throw new Error('The PDF module is missing');
      await nativePdf.renderPage(originalPath(id), page - 1, PREVIEW_WIDTH, path);
      const { width, height } = await Image.getSize(uri);
      if (active) setPicture({ uri, ratio: width / height });
    };
    show().catch((reason) => {
      console.warn('Could not show the page', reason);
      if (active) setPicture('failed');
    });
    return () => {
      active = false;
    };
  }, [id, page]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/reader'));
  if (!row) {
    return (
      <DialogScreen title="Page" closeLabel="Close" onClose={close}>
        <ThemedText style={styles.gone}>This page no longer exists.</ThemedText>
      </DialogScreen>
    );
  }
  const { status, draft } = row;

  const recognize = async () => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError(null);
    try {
      const failed = await service.recognize(originalPath(id), [page], languages, {
        signal: controller.signal,
        onResult: (_, result) => {
          repository.saveDraft(id, page, result);
          setRow(load());
          setText(result.text);
        },
      });
      if (failed.length > 0) setError('Could not recognize this page.');
    } catch (reason) {
      console.error('Recognition failed', reason);
      setError('Could not recognize this page.');
    } finally {
      running.current = null;
      setBusy(false);
    }
  };

  const replace = (next: 'recognized' | 'skipped') => {
    try {
      repository.replacePage(id, page, next, (revision) =>
        finishBlocks(
          page,
          next === 'skipped'
            ? [{ ...missingPageNotice(page), text: `[Page ${page} was left out.]` }]
            : textToBlocks(text, page),
          { prefix: pagePrefix(page, revision) }
        )
      );
      close();
    } catch (reason) {
      console.error('Could not save the page', reason);
      setError('Could not save the text. Try again.');
    }
  };

  const accept = () => {
    if (status !== 'text' && status !== 'recognized') return replace('recognized');
    const marks = repository.countMarks(id, page);
    Alert.alert(
      `Replace the text of page ${page}?`,
      `The page already has text you accepted.${
        marks > 0
          ? ` You added niqqud to ${marks} ${marks === 1 ? 'word' : 'words'} on it, which will no longer be shown.`
          : ''
      }`,
      [
        { text: 'Keep the old text', style: 'cancel' },
        { text: 'Replace', style: 'destructive', onPress: () => replace('recognized') },
      ]
    );
  };

  return (
    <DialogScreen
      title={`Page ${page}`}
      closeLabel="Close"
      onClose={close}
      action={draft && text.trim() !== '' && !busy ? { label: 'Accept', onPress: accept } : undefined}>
      <ScrollView contentContainerStyle={dialogStyles.form} keyboardShouldPersistTaps="handled">
        {picture === null && <ActivityIndicator accessibilityLabel="Loading the page" />}
        {picture === 'failed' && (
          <ThemedText themeColor="textSecondary">The page cannot be shown.</ThemedText>
        )}
        {picture !== null && picture !== 'failed' && (
          <Image
            accessibilityLabel={`Picture of page ${page}`}
            source={{ uri: picture.uri }}
            style={[styles.picture, { aspectRatio: picture.ratio }]}
          />
        )}
        {error !== null && (
          <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
            {error}
          </ThemedText>
        )}
        {draft === null && !busy && (
          <ThemedText>
            {status === 'text' &&
              'The text of this page comes from the file. If it is garbled, the app can try to recognize the page instead.'}
            {status === 'recognized' && 'You accepted recognized text for this page.'}
            {status === 'missing' && 'This page has no text that can be read.'}
            {status === 'skipped' && 'You left this page out.'}
            {status === 'blank' && 'This page is empty.'}
          </ThemedText>
        )}
        {busy && (
          <View style={styles.busy}>
            <ActivityIndicator />
            <ThemedText accessibilityLiveRegion="polite">Recognizing the page…</ThemedText>
          </View>
        )}
        {draft !== null && !busy && (
          <>
            <ThemedText style={[styles.warning, { backgroundColor: theme.warningBackground }]}>
              {draft.text === ''
                ? 'Nothing was recognized. You can type the text yourself.'
                : draft.confidence < LOW_CONFIDENCE
                  ? `Poor quality: only ${draft.confidence}% sure. Expect many mistakes.`
                  : `${draft.confidence}% sure of the letters. Compare it with the picture.`}
            </ThemedText>
            <TextInput
              accessibilityLabel="Text of the page"
              accessibilityHint="Paragraphs are separated by empty lines"
              multiline
              scrollEnabled={false}
              value={text}
              onChangeText={setText}
              style={[
                styles.input,
                { color: theme.text, backgroundColor: theme.backgroundElement },
                hasHebrew(text) && styles.rtl,
              ]}
            />
            <ThemedText type="small" themeColor="textSecondary">
              Leave an empty line between paragraphs.
            </ThemedText>
          </>
        )}
        {busy ? (
          <Button label="Stop" onPress={() => running.current?.abort()} />
        ) : state.model === 'ready' ? (
          <>
            <LanguageChoice value={languages} onChange={setLanguages} />
            <Button
              label={draft === null ? 'Recognize this page' : 'Recognize again'}
              onPress={recognize}
            />
          </>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            To recognize pages, first download the language files on the previous screen.
          </ThemedText>
        )}
        {(status === 'missing' || status === 'recognized') && !busy && (
          <Button label="Leave this page out" onPress={() => replace('skipped')} />
        )}
      </ScrollView>
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  gone: {
    padding: Spacing.four,
    textAlign: 'center',
  },
  picture: {
    width: '100%',
    backgroundColor: '#ffffff',
  },
  busy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  warning: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  input: {
    minHeight: 160,
    padding: Spacing.three,
    borderRadius: Spacing.two,
    fontSize: 16,
    lineHeight: 24,
    textAlignVertical: 'top',
  },
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
});
