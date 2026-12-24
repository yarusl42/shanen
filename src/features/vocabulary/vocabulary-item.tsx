import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { ReviewState, VocabularyEntry } from '@/db/schema';
import { MasteryBar } from '@/features/training/mastery-bar';
import { useTheme } from '@/hooks/use-theme';

import { HebrewText } from './hebrew-text';
import { currentValue, formsOf } from './word-forms';

type Props = {
  entry: VocabularyEntry;
  /** Undefined for a word that was never reviewed. */
  progress: ReviewState[] | undefined;
  /** The time at which `progress` was read. */
  now: number;
  onPress: (id: string) => void;
};

export function VocabularyItem({ entry, progress, now, onPress }: Props) {
  const theme = useTheme();
  const forms = formsOf(entry);
  const niqqud = currentValue(forms.niqqud, entry.hebrew);
  const phonetic = currentValue(forms.phonetic, entry.hebrew);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens the entry for editing"
      onPress={() => onPress(entry.id)}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement },
      ]}>
      <HebrewText style={styles.hebrew}>{entry.hebrew}</HebrewText>
      {niqqud !== null && niqqud !== entry.hebrew && (
        <HebrewText themeColor="textSecondary" style={styles.niqqud}>
          {niqqud}
        </HebrewText>
      )}
      {phonetic !== null && <ThemedText themeColor="textSecondary">{phonetic}</ThemedText>}
      <ThemedText>{entry.english}</ThemedText>
      {entry.exampleHebrew !== null && (
        <HebrewText themeColor="textSecondary" style={styles.example}>
          {entry.exampleHebrew}
        </HebrewText>
      )}
      {entry.exampleEnglish !== null && (
        <ThemedText type="small" themeColor="textSecondary">
          {entry.exampleEnglish}
        </ThemedText>
      )}
      {progress !== undefined && <MasteryBar progress={progress} now={now} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  hebrew: {
    fontSize: 24,
    lineHeight: 36,
    fontWeight: 700,
  },
  niqqud: {
    fontSize: 20,
    lineHeight: 34,
  },
  example: {
    marginTop: Spacing.two,
  },
});
