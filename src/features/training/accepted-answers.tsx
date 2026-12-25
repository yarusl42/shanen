import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { HebrewText } from '@/features/vocabulary/hebrew-text';
import type { Language } from '@/features/vocabulary/text';

import { useTraining } from './training-provider';

type Props = {
  vocabularyId: string;
  language: Language;
  /** The saved text of the word in that language. */
  target: string;
};

/** Other answers accepted while training, with a way to take that back. Empty for most words. */
export function AcceptedAnswers({ vocabularyId, language, target }: Props) {
  const training = useTraining();
  const [spellings, setSpellings] = useState(() =>
    training.getAcceptedSpellings(vocabularyId, target)
  );
  if (spellings.length === 0) return null;

  const remove = (spelling: string) => {
    training.removeAcceptedSpelling(vocabularyId, target, spelling);
    setSpellings(training.getAcceptedSpellings(vocabularyId, target));
  };

  return (
    <View>
      <ThemedText type="smallBold">Also accepted when writing {language === 'hebrew' ? 'Hebrew' : 'English'}</ThemedText>
      {spellings.map((spelling) => (
        <View key={spelling} style={styles.row}>
          {language === 'hebrew' ? (
            <HebrewText style={styles.spelling}>{spelling}</HebrewText>
          ) : (
            <ThemedText style={styles.spelling}>{spelling}</ThemedText>
          )}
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
