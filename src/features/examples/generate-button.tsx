import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  busy: boolean;
  disabled: boolean;
  onGenerate: () => void;
  onCancel: () => void;
};

/** Generates an example sentence. While that runs, the same button stops it. */
export function GenerateButton({ busy, disabled, onGenerate, onCancel }: Props) {
  const theme = useTheme();
  const inactive = disabled && !busy;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? 'Stop generating the example' : 'Generate example'}
      accessibilityState={{ busy, disabled: inactive }}
      disabled={inactive}
      onPress={busy ? onCancel : onGenerate}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: theme.backgroundElement },
        (pressed || inactive) && styles.dimmed,
      ]}>
      {busy ? (
        <ActivityIndicator color={theme.accent} />
      ) : (
        <SymbolView
          name={{ ios: 'wand.and.stars', android: 'auto_fix_high', web: 'auto_fix_high' }}
          tintColor={theme.accent}
          size={24}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 48,
    height: 48,
    borderRadius: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: {
    opacity: 0.4,
  },
});
