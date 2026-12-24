import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { VocabularyEntry } from '@/db/schema';
import { useTheme } from '@/hooks/use-theme';

import type { DuplicateCheck } from './duplicates';
import { HebrewText } from './hebrew-text';

const MAX_SHOWN = 3;

type Props = {
  duplicate: Exclude<DuplicateCheck<VocabularyEntry>, { kind: 'none' }>;
  onOpen: (id: string) => void;
  onSaveAnyway: () => void;
};

export function DuplicateNotice({ duplicate, onOpen, onSaveAnyway }: Props) {
  const theme = useTheme();
  const exact = duplicate.kind === 'exact';
  const entries = exact ? [duplicate.entry] : duplicate.entries;
  const hidden = entries.length - MAX_SHOWN;

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: theme.warningBackground }]}>
      <ThemedText type="smallBold">
        {exact
          ? 'This pair is already in your vocabulary.'
          : 'Part of this pair is already in your vocabulary.'}
      </ThemedText>
      {entries.slice(0, MAX_SHOWN).map((entry) => (
        <Pressable
          key={entry.id}
          accessibilityRole="button"
          accessibilityLabel={`Open existing entry: ${entry.hebrew}, ${entry.english}`}
          onPress={() => onOpen(entry.id)}
          style={({ pressed }) => [
            styles.entry,
            { backgroundColor: theme.background },
            pressed && styles.pressed,
          ]}>
          <HebrewText style={styles.hebrew}>{entry.hebrew}</HebrewText>
          <ThemedText type="small">{entry.english}</ThemedText>
          <ThemedText type="smallBold" themeColor="accent">
            Open existing entry
          </ThemedText>
        </Pressable>
      ))}
      {hidden > 0 && <ThemedText type="small">and {hidden} more</ThemedText>}
      {!exact && (
        <Pressable
          accessibilityRole="button"
          onPress={onSaveAnyway}
          style={({ pressed }) => [
            styles.saveAnyway,
            { borderColor: theme.accent },
            pressed && styles.pressed,
          ]}>
          <ThemedText type="smallBold" themeColor="accent">
            Save as a separate entry
          </ThemedText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  entry: {
    borderRadius: Spacing.two,
    padding: Spacing.two,
  },
  hebrew: {
    fontWeight: 700,
  },
  saveAnyway: {
    minHeight: 48,
    borderRadius: Spacing.two,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
