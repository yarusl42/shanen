import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

import { ModeIcon } from './mode-icon';
import { TRAINING_MODES } from './modes';
import { formatDue, MAX_STAGE } from './scheduler';
import { useTraining } from './training-provider';

/** The progress of one word in each training mode. */
export function WordProgress({ vocabularyId }: { vocabularyId: string }) {
  const training = useTraining();
  const [{ progress, now }] = useState(() => ({
    progress: training.getWordProgress(vocabularyId),
    now: Date.now(),
  }));

  return (
    <View style={styles.section}>
      <ThemedText type="smallBold">Training progress</ThemedText>
      {TRAINING_MODES.map(({ id, label }) => {
        const state = progress.find(({ mode }) => mode === id);
        return (
          <View key={id} accessible style={styles.row}>
            <ModeIcon mode={id} />
            <ThemedText type="small" style={styles.label}>
              {label}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {state
                ? `Stage ${state.stage} of ${MAX_STAGE}, ${formatDue(state.nextReviewAt, now)}`
                : 'New'}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  label: {
    flex: 1,
  },
});
