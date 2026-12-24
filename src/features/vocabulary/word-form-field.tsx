import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { EntryField } from './entry-field';
import { isStale, type WordForm } from './word-forms';

type Props = {
  label: string;
  language: 'hebrew' | 'english';
  hebrew: string;
  form: WordForm | null;
  onChange: (form: WordForm | null) => void;
  /** For screen readers, e.g. "Generate niqqud". */
  generateLabel: string;
  busy: boolean;
  disabled: boolean;
  onGenerate: () => void;
};

/** Niqqud or pronunciation in the word dialog: typed by the user, or generated on request. */
export function WordFormField({
  label,
  language,
  hebrew,
  form,
  onChange,
  generateLabel,
  busy,
  disabled,
  onGenerate,
}: Props) {
  const theme = useTheme();
  // A form without a source was typed before there was any Hebrew text.
  const stale = form !== null && form.source !== '' && isStale(form, hebrew);
  const outdated = stale && form.origin === 'generated';

  return (
    <View style={styles.field}>
      <EntryField
        label={label}
        language={language}
        value={form === null || outdated ? '' : form.value}
        onChangeText={(value) =>
          onChange(value === '' ? null : { value, origin: 'manual', source: hebrew, version: null })
        }
        action={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={generateLabel}
            accessibilityState={{ busy, disabled }}
            disabled={disabled || busy}
            onPress={onGenerate}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: theme.backgroundElement },
              (pressed || disabled) && styles.dimmed,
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
        }
      />
      {outdated && (
        <ThemedText type="small" themeColor="textSecondary">
          The Hebrew text has changed. Generate this again if you need it.
        </ThemedText>
      )}
      {stale && !outdated && (
        <View style={styles.row}>
          <ThemedText type="small" themeColor="danger" style={styles.note}>
            You wrote this for “{form.source}”. It is not shown until you keep or change it.
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Keep ${label}`}
            onPress={() => onChange({ ...form, source: hebrew })}
            style={styles.keep}>
            <ThemedText themeColor="accent">Keep</ThemedText>
          </Pressable>
        </View>
      )}
      {form !== null && !stale && form.origin === 'generated' && (
        <ThemedText type="small" themeColor="textSecondary">
          Generated. Correct it if it is wrong.
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  note: {
    flex: 1,
  },
  keep: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
