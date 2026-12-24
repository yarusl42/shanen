import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  /** For screen readers, e.g. "Translate Hebrew to English". */
  label: string;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
};

export function TranslateButton({ label, busy, disabled, onPress }: Props) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: theme.backgroundElement },
        (pressed || disabled) && styles.dimmed,
      ]}>
      {busy ? (
        <ActivityIndicator color={theme.accent} />
      ) : (
        <SymbolView
          name={{ ios: 'translate', android: 'translate', web: 'translate' }}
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
