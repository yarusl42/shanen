import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';

import {
  Examples,
  exerciseStyles,
  Face,
  PracticeNotice,
  useTapGuard,
  type ExerciseProps,
  type TextMode,
} from './exercise';

/** Shows one side, then the other for self-assessment. Give it a new `key` for every attempt. */
export function Flashcard({ mode, card, onAnswer, onNext, onSkip }: ExerciseProps & { mode: Extract<TextMode, { exercise: 'flashcard' }> }) {
  const [revealed, setRevealed] = useState(false);
  const { entry } = card;
  const guarded = useTapGuard(revealed);
  const answer = mode.prompt === 'hebrew' ? 'english' : 'hebrew';
  const grade = (outcome: 'correct' | 'incorrect') =>
    guarded(() => {
      onAnswer(outcome);
      onNext();
    });

  return (
    <View style={exerciseStyles.card}>
      <ScrollView contentContainerStyle={exerciseStyles.faces}>
        <Face language={mode.prompt} text={entry[mode.prompt]} />
        {revealed && (
          <View accessibilityLiveRegion="polite" style={exerciseStyles.back}>
            <Face language={answer} text={entry[answer]} />
            <Examples entry={entry} />
          </View>
        )}
      </ScrollView>
      <View style={exerciseStyles.actions}>
        {card.practice && <PracticeNotice />}
        {revealed ? (
          <View style={styles.answers}>
            <View style={styles.answer}>
              <Button label="Incorrect" onPress={grade('incorrect')} />
            </View>
            <View style={styles.answer}>
              <Button label="Correct" primary onPress={grade('correct')} />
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

const styles = StyleSheet.create({
  answers: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  answer: {
    flex: 1,
  },
});
