import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { ReaderPage } from '@/db/schema';
import { useTheme } from '@/hooks/use-theme';

import { originalPath } from './files';
import { LanguageChoice } from './language-choice';
import { finishBlocks } from './model';
import { listPages, pagePrefix } from './pdf/import-pdf';
import {
  DOWNLOAD_SIZE,
  LOW_CONFIDENCE,
  textToBlocks,
  type DownloadProblem,
  type RecognitionLanguages,
} from './pdf/recognition';
import { useRecognition } from './pdf/use-recognition';
import { useReaderRepository } from './reader-context';

const STATUS: Record<ReaderPage['status'], string> = {
  text: 'Text from the file',
  blank: 'Empty page',
  missing: 'No text',
  recognized: 'Recognized text',
  skipped: 'Left out',
};

const PROBLEMS: Record<DownloadProblem, string> = {
  offline: 'You are offline. Connect to the internet to download the language files.',
  'wifi-required': 'Connect to Wi-Fi, or allow downloading over mobile data.',
  'no-space': `There is not enough free storage. The files need ${DOWNLOAD_SIZE}.`,
  corrupt: 'The downloaded file was damaged and has been removed. Try again.',
  failed: 'The download stopped. Try again.',
};

/** The pages of a PDF, and recognition of those without text. */
export function PagesScreen({ id }: { id: string }) {
  const router = useRouter();
  const theme = useTheme();
  const repository = useReaderRepository();
  const { service, state, wifiOnly, setWifiOnly } = useRecognition();
  const [document] = useState(() => repository.get(id));
  const [pages, setPages] = useState<ReaderPage[]>(() => repository.pages(id));
  const [languages, setLanguages] = useState<RecognitionLanguages>('heb+eng');
  const [progress, setProgress] = useState<{ page: number; index: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  // Finished pages are kept, so leaving the screen only stops the rest.
  useEffect(() => () => running.current?.abort(), []);

  const refresh = useCallback(() => setPages(repository.pages(id)), [repository, id]);
  useFocusEffect(refresh);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/reader'));
  const missing = pages.filter(({ status, draft }) => status === 'missing' && !draft);
  const drafts = pages.filter(({ draft }) => draft !== null);
  const good = drafts.filter(({ status, draft }) => status === 'missing' && draft!.text && draft!.confidence >= LOW_CONFIDENCE);

  const recognize = async () => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setMessage(null);
    const wanted = missing.map(({ page }) => page);
    try {
      const failed = await service.recognize(originalPath(id), wanted, languages, {
        signal: controller.signal,
        onStart: (page, index) => setProgress({ page, index, total: wanted.length }),
        onResult: (page, result) => {
          repository.saveDraft(id, page, result);
          refresh();
        },
      });
      if (failed.length > 0) setMessage(`Could not recognize page ${listPages(failed)}.`);
    } catch (error) {
      console.error('Recognition failed', error);
      setMessage('Could not recognize the pages. Try again.');
    } finally {
      running.current = null;
      setProgress(null);
    }
  };

  const acceptGood = () => {
    try {
      for (const { page, draft } of good) {
        repository.replacePage(id, page, 'recognized', (revision) =>
          finishBlocks(page, textToBlocks(draft!.text, page), { prefix: pagePrefix(page, revision) })
        );
      }
    } catch (error) {
      console.error('Could not save the pages', error);
      setMessage('Could not save all pages. Try again.');
    }
    refresh();
  };

  const confirmDelete = () =>
    Alert.alert('Delete the language files?', `This frees ${DOWNLOAD_SIZE}. Your texts stay.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => service.deleteFiles() },
    ]);

  const percent = Math.floor(state.progress * 100);
  const header = (
    <View style={styles.header}>
      {missing.length > 0 && (
        <ThemedText>
          {missing.length === 1 ? 'Page' : 'Pages'} {listPages(missing.map(({ page }) => page))}{' '}
          {missing.length === 1 ? 'has' : 'have'} no text that can be read. The app can recognize
          what is written there, on this phone.
        </ThemedText>
      )}
      {state.model === 'unsupported' && (
        <ThemedText themeColor="danger">
          Text cannot be recognized in this build of the app. If you opened it in Expo Go, open the
          installed app instead.
        </ThemedText>
      )}
      {state.model === 'missing' && (
        <>
          <ThemedText>
            This needs the Hebrew and English files of Tesseract, a one-time download of{' '}
            {DOWNLOAD_SIZE}. After that it works offline. Pages are never uploaded.
          </ThemedText>
          <View style={styles.row}>
            <ThemedText style={styles.grow}>Download over Wi-Fi only</ThemedText>
            <Switch
              accessibilityLabel="Download over Wi-Fi only"
              value={wifiOnly}
              onValueChange={setWifiOnly}
            />
          </View>
          {state.problem !== null && (
            <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
              {PROBLEMS[state.problem]}
            </ThemedText>
          )}
          <Button label="Download language files" primary onPress={() => service.download({ wifiOnly })} />
        </>
      )}
      {state.model === 'downloading' && (
        <>
          <ThemedText accessibilityLiveRegion="polite">Downloading… {percent}%</ThemedText>
          <Button label="Cancel download" onPress={service.cancelDownload} />
        </>
      )}
      {progress !== null ? (
        <>
          <ThemedText accessibilityLiveRegion="polite">
            Recognizing page {progress.page} ({progress.index + 1} of {progress.total})…
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Keep the app open. Finished pages are kept when you stop.
          </ThemedText>
          <Button label="Stop" onPress={() => running.current?.abort()} />
        </>
      ) : (
        state.model === 'ready' &&
        missing.length > 0 && (
          <>
            <LanguageChoice value={languages} onChange={setLanguages} />
            <Button
              label={`Recognize ${missing.length} ${missing.length === 1 ? 'page' : 'pages'}`}
              primary
              onPress={recognize}
            />
          </>
        )
      )}
      {message !== null && (
        <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
          {message}
        </ThemedText>
      )}
      {drafts.length > 0 && progress === null && (
        <>
          <ThemedText style={[styles.warning, { backgroundColor: theme.warningBackground }]}>
            Recognized text can have wrong letters, missing marks or lines in the wrong order. Open
            a page to compare it with the picture and correct it. It becomes part of the text once
            you accept it.
          </ThemedText>
          {good.length > 1 && (
            <Button label={`Accept ${good.length} pages without checking`} onPress={acceptGood} />
          )}
        </>
      )}
      {state.model === 'ready' && progress === null && (
        <Button label="Delete language files" onPress={confirmDelete} />
      )}
    </View>
  );

  return (
    <DialogScreen title={document?.title ?? 'Pages'} closeLabel="Close" onClose={close}>
      <FlatList
        data={pages}
        keyExtractor={({ page }) => String(page)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={header}
        renderItem={({ item: { page, status, draft } }) => (
          <Pressable
            accessibilityRole="button"
            disabled={progress !== null}
            onPress={() => router.push({ pathname: '/reader-page', params: { id, page: String(page) } })}
            style={({ pressed }) => [
              styles.page,
              { backgroundColor: theme.backgroundElement },
              pressed && styles.pressed,
            ]}>
            <ThemedText style={styles.bold}>Page {page}</ThemedText>
            <ThemedText
              type="small"
              themeColor={draft && draft.confidence < LOW_CONFIDENCE ? 'danger' : 'textSecondary'}>
              {draft === null
                ? STATUS[status]
                : !draft.text
                  ? 'Nothing was recognized'
                  : draft.confidence < LOW_CONFIDENCE
                    ? `To check: poor quality, ${draft.confidence}% sure`
                    : `To check: ${draft.confidence}% sure`}
            </ThemedText>
          </Pressable>
        )}
      />
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: Spacing.two,
    padding: Spacing.three,
  },
  header: {
    gap: Spacing.three,
    paddingBottom: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  grow: {
    flex: 1,
  },
  warning: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  page: {
    minHeight: 48,
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  bold: {
    fontWeight: 700,
  },
  pressed: {
    opacity: 0.6,
  },
});
