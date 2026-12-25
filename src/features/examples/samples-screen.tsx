import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { DialogScreen } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { HebrewText } from '@/features/vocabulary/hebrew-text';
import { useTheme } from '@/hooks/use-theme';

import { useExamples } from './example-provider';
import { SAMPLES, writeSamples, type SampleResult } from './samples';

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Lets the user judge the sentences, and shows how fast this phone writes them. */
export function ExampleSamplesScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { service } = useExamples();
  const [results, setResults] = useState<SampleResult[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        for await (const result of writeSamples(service, controller.signal)) {
          if (controller.signal.aborted) return;
          setResults((current) => [...current, result]);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [service]);

  const examples = results.flatMap(({ example }) => (example ? [example] : []));
  const loadMs = examples.reduce((sum, example) => sum + example.loadMs, 0);
  const writeMs = examples.reduce((sum, example) => sum + example.ms, 0) - loadMs;

  return (
    <DialogScreen
      title="Sample sentences"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <FlatList
        data={results}
        keyExtractor={(_, index) => String(index)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <ThemedText style={styles.bold}>
              {results.length < SAMPLES.length && !failed
                ? `Writing sentence ${results.length + 1} of ${SAMPLES.length}…`
                : `Wrote ${examples.length} of ${SAMPLES.length} sentences.`}
            </ThemedText>
            {examples.length > 0 && (
              <ThemedText>
                {seconds(writeMs / examples.length)} per sentence, after {seconds(loadMs)} to load
                the model.
              </ThemedText>
            )}
            {failed && (
              <ThemedText themeColor="danger">The model could not be run on this phone.</ThemedText>
            )}
            <ThemedText themeColor="textSecondary">
              Nothing here is saved. Read whether each sentence is good Hebrew and shows the meaning
              next to the word.
            </ThemedText>
          </View>
        }
        renderItem={({ item: { hebrew, english, example } }) => (
          <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
            <HebrewText style={styles.bold}>{hebrew}</HebrewText>
            <ThemedText>{english}</ThemedText>
            {example === null ? (
              <ThemedText themeColor="danger">No usable sentence.</ThemedText>
            ) : (
              <>
                <HebrewText>{example.sentence}</HebrewText>
                <ThemedText type="small" themeColor="textSecondary">
                  {seconds(example.ms - example.loadMs)}
                  {!example.usesWord && ' · the word may be missing'}
                </ThemedText>
              </>
            )}
          </View>
        )}
      />
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  list: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  header: {
    gap: Spacing.two,
    paddingBottom: Spacing.two,
  },
  card: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  bold: {
    fontWeight: 700,
  },
});
