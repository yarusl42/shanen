import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { DialogScreen } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { HebrewText } from '@/features/vocabulary/hebrew-text';
import { useTheme } from '@/hooks/use-theme';

import { usePhonetics } from './phonetics-provider';
import { checkSamples, SAMPLE_COUNT, type Sample } from './samples';

/** Lets the user judge the model, and shows whether it works on this phone as it should. */
export function SamplesScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { service } = usePhonetics();
  const [samples, setSamples] = useState<Sample[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let closed = false;
    (async () => {
      try {
        for await (const sample of checkSamples(service.predict)) {
          if (closed) return;
          setSamples((current) => [...current, sample]);
        }
      } catch {
        if (!closed) setFailed(true);
      }
    })();
    return () => {
      closed = true;
    };
  }, [service]);

  const matching = samples.filter((sample) => sample.matches).length;

  return (
    <DialogScreen
      title="Samples"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <FlatList
        data={samples}
        keyExtractor={(_, index) => String(index)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <ThemedText style={styles.bold}>
              {samples.length < SAMPLE_COUNT
                ? `Checked ${samples.length} of ${SAMPLE_COUNT}…`
                : `${matching} of ${SAMPLE_COUNT} match the original model.`}
            </ThemedText>
            {failed && (
              <ThemedText themeColor="danger">The model could not be run on this phone.</ThemedText>
            )}
            <ThemedText themeColor="textSecondary">
              A match means that this phone gives the same result as the original model, not that the
              Hebrew is right. Read through the list to see what kind of mistakes to expect.
            </ThemedText>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
            <HebrewText style={styles.hebrew}>{item.niqqud}</HebrewText>
            <ThemedText>{item.phonetic}</ThemedText>
            <ThemedText type="small" themeColor={item.matches ? 'textSecondary' : 'danger'}>
              {item.matches ? item.group : `${item.group} · differs from the original model`}
            </ThemedText>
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
    marginBottom: Spacing.two,
  },
  bold: {
    fontWeight: 700,
  },
  card: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
  },
  hebrew: {
    fontSize: 22,
    lineHeight: 36,
  },
});
