import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** `value` is 0 to 1. */
export function ProgressBar({ label, value }: { label: string; value: number }) {
  const theme = useTheme();
  const percent = Math.max(0, Math.min(100, Math.floor(value * 100)));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
      <View style={[styles.progress, { backgroundColor: theme.accent, width: `${percent}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: Spacing.two,
    borderRadius: Spacing.one,
    overflow: 'hidden',
  },
  progress: {
    height: '100%',
  },
});
