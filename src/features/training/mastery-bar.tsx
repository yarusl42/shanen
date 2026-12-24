import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { ReviewState } from '@/db/schema';
import { useTheme } from '@/hooks/use-theme';

import { getMastery } from './mastery';
import { formatDue } from './scheduler';

/** Average mastery over the modes, and the earliest next review among the reviewed ones. */
export function MasteryBar({ progress, now }: { progress: ReviewState[]; now: number }) {
  const theme = useTheme();
  const percent = Math.round(getMastery(progress) * 100);
  const due = formatDue(Math.min(...progress.map(({ nextReviewAt }) => nextReviewAt)), now);

  return (
    <View
      accessible
      accessibilityLabel={`Mastery ${percent}%, next review ${due}`}
      style={styles.row}>
      <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
        <View style={[styles.fill, { backgroundColor: theme.accent, width: `${percent}%` }]} />
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        Review {due}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  track: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    borderRadius: 3,
  },
});
