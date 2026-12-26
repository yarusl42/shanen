import type { ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  label: string;
  /** Shown directly before the label. */
  icon?: ReactNode;
  selected?: boolean;
  /** `radio` when exactly one of a group can be selected, `button` when there is no selection. */
  role: 'radio' | 'checkbox' | 'button';
  /** Read out instead of the label. */
  accessibilityLabel?: string;
  onPress: () => void;
};

export function Choice({ label, icon, selected = false, role, accessibilityLabel, onPress }: Props) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={role === 'button' ? undefined : { checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        { backgroundColor: selected ? theme.accent : theme.backgroundElement },
        pressed && styles.pressed,
      ]}>
      {icon}
      <ThemedText type="smallBold" themeColor={selected ? 'onAccent' : 'text'} style={styles.label}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  choice: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 24,
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.6,
  },
});
