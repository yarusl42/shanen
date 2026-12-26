import { StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { directionOf } from '@/features/reader/model';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  link?: boolean;
  onSubmit?: () => void;
};

export function TextField({ label, value, onChangeText, link = false, onSubmit }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        maxLength={link ? 4000 : 200}
        onSubmitEditing={onSubmit}
        placeholderTextColor={theme.textSecondary}
        {...(link && { keyboardType: 'url', autoCapitalize: 'none', autoCorrect: false, placeholder: 'https://' })}
        style={[
          styles.input,
          { color: theme.text, backgroundColor: theme.backgroundElement },
          !link && directionOf(value) === 'rtl' && styles.rtl,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: Spacing.two,
  },
  input: {
    minHeight: 48,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
});
