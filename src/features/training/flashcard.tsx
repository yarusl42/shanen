import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { HebrewText } from '@/features/vocabulary/hebrew-text';
import type { Language } from '@/features/vocabulary/text';

import type { TrainingMode } from './modes';
import type { CurrentCard } from './repository';

type Props = {
  mode: TrainingMode;
  card: CurrentCard;
  onAnswer: (outcome: 'correct' | 'incorrect') => void;
  onSkip: () => void;
};

/**
 * Buttons that have just appeared ignore taps for this long. They replace each other in the same
 * place, so the second tap of a double tap would otherwise grade a card before it was read.
 */
const TAP_GUARD = 400;

/** Shows one side, then the other for self-assessment. Give it a new `key` for every attempt. */
export function Flashcard({ mode, card, onAnswer, onSkip }: Props) {
  const [revealed, setRevealed] = useState(false);
  const { entry } = card;

  const changedAt = useRef(0);
  useEffect(() => {
    changedAt.current = Date.now();
  }, [revealed]);
  const guarded = (action: () => void) => () => {
    if (Date.now() - changedAt.current >= TAP_GUARD) action();
  };

  const answer = mode.prompt === 'hebrew' ? 'english' : 'hebrew';

  return (
    <View style={styles.card}>
      <ScrollView contentContainerStyle={styles.faces}>
        <Face language={mode.prompt} text={entry[mode.prompt]} />
        {revealed && (
          <View accessibilityLiveRegion="polite" style={styles.back}>
            <Face language={answer} text={entry[answer]} />
            {entry.exampleHebrew !== null && (
              <HebrewText themeColor="textSecondary" style={styles.centered}>
                {entry.exampleHebrew}
              </HebrewText>
            )}
            {entry.exampleEnglish !== null && (
              <ThemedText themeColor="textSecondary" style={styles.centered}>
                {entry.exampleEnglish}
              </ThemedText>
            )}
          </View>
        )}
      </ScrollView>
      <View style={styles.actions}>
        {card.practice && (
          <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
            Practice: this word is not due, so its schedule stays the same.
          </ThemedText>
        )}
        {revealed ? (
          <View style={styles.answers}>
            <View style={styles.answer}>
              <Button label="Incorrect" onPress={guarded(() => onAnswer('incorrect'))} />
            </View>
            <View style={styles.answer}>
              <Button label="Correct" primary onPress={guarded(() => onAnswer('correct'))} />
            </View>
          </View>
        ) : (
          <Button label="Show answer" primary onPress={guarded(() => setRevealed(true))} />
        )}
        {card.canSkip && <Button label="Skip for this session" onPress={guarded(onSkip)} />}
      </View>
    </View>
  );
}

function Face({ language, text }: { language: Language; text: string }) {
  return language === 'hebrew' ? (
    <HebrewText style={[styles.face, styles.hebrew]}>{text}</HebrewText>
  ) : (
    <ThemedText style={styles.face}>{text}</ThemedText>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
  },
  faces: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    gap: Spacing.four,
  },
  back: {
    gap: Spacing.three,
  },
  face: {
    fontSize: 32,
    lineHeight: 44,
    fontWeight: 700,
    textAlign: 'center',
  },
  hebrew: {
    fontSize: 40,
    lineHeight: 60,
  },
  centered: {
    textAlign: 'center',
  },
  actions: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  answers: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  answer: {
    flex: 1,
  },
});
