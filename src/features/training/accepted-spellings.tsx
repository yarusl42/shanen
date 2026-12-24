import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { HebrewText } from '@/features/vocabulary/hebrew-text';

import { useTraining } from './training-provider';

type Props = {
  vocabularyId: string;
  /** The saved Hebrew text of the word. */
  hebrew: string;
};

/** Spellings accepted while training, with a way to take that back. Empty for most words. */
export function AcceptedSpellings({ vocabularyId, hebrew }: Props) {
  const training = useTraining();
  const [spellings, setSpellings] = useState(() =>
    training.getAcceptedSpellings(vocabularyId, hebrew)
  );
  if (spellings.length === 0) return null;

  const remove = (spelling: string) => {
    training.removeAcceptedSpelling(vocabularyId, hebrew, spelling);
    setSpellings(training.getAcceptedSpellings(vocabularyId, hebrew));
  };

  return (
    <View>
      <ThemedText type="smallBold">Also accepted when writing</ThemedText>
      {spellings.map((spelling) => (
        <View key={spelling} style={styles.row}>
          <HebrewText style={styles.spelling}>{spelling}</HebrewText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${spelling}`}
            onPress={() => remove(spelling)}
            style={styles.remove}>
            <ThemedText themeColor="danger">Remove</ThemedText>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  spelling: {
    flex: 1,
  },
  remove: {
    minHeight: 48,
    justifyContent: 'center',
  },
});
