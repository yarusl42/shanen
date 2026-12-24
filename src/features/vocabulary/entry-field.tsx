import { StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { Language } from './text';

type Props = {
  label: string;
  language: Language;
  value: string;
  onChangeText: (value: string) => void;
  error?: string;
  autoFocus?: boolean;
};

export function EntryField({ label, language, value, onChangeText, error, autoFocus }: Props) {
  const theme = useTheme();

  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        autoFocus={autoFocus}
        multiline
        autoCapitalize="none"
        style={[
          styles.input,
          language === 'hebrew' ? styles.rtl : styles.ltr,
          {
            color: theme.text,
            backgroundColor: theme.backgroundElement,
            borderColor: error ? theme.danger : theme.backgroundElement,
          },
        ]}
      />
      {error !== undefined && (
        <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: Spacing.one,
  },
  input: {
    minHeight: 48,
    borderRadius: Spacing.two,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 18,
  },
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  ltr: {
    writingDirection: 'ltr',
    textAlign: 'left',
  },
});
