import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { AnswerChoice } from './choices';
import {
  Examples,
  exerciseStyles,
  Face,
  PracticeNotice,
  useTapGuard,
  type ExerciseProps,
} from './exercise';
import { Listening } from './listening';
import type { TrainingMode } from './modes';

type Props = ExerciseProps & { mode: Extract<TrainingMode, { exercise: 'recognition' }> };

/** Shows or plays a word with a few translations to choose from, then which one was correct. */
export function Recognition({ mode, card, onAnswer, onNext, onSkip, onLeaveOut }: Props) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const answered = chosenId !== null;
  const guarded = useTapGuard(answered);
  const { entry, choices } = card;

  const choose = (id: string) =>
    guarded(() => {
      onAnswer(id === entry.id ? 'correct' : 'incorrect');
      // The first answer counts, also when two choices are tapped at the same time.
      setChosenId((current) => current ?? id);
    });

  return (
    <View style={exerciseStyles.card}>
      <ScrollView contentContainerStyle={exerciseStyles.faces}>
        {mode.prompt === 'audio' ? (
          card.audio !== null && (
            <>
              <Listening audio={card.audio} onLeaveOut={answered ? undefined : onLeaveOut} />
              {answered && <Face language="hebrew" text={card.audio.text} />}
            </>
          )
        ) : (
          <Face language={mode.prompt} text={entry[mode.prompt]} />
        )}
        <View style={styles.choices}>
          {choices.map((choice) => (
            <ChoiceRow
              key={choice.id}
              choice={choice}
              result={
                !answered
                  ? null
                  : choice.id === entry.id
                    ? 'correct'
                    : choice.id === chosenId
                      ? 'wrong'
                      : 'other'
              }
              onPress={choose(choice.id)}
            />
          ))}
        </View>
        {answered && (
          <View style={exerciseStyles.back}>
            <ThemedText
              accessibilityLiveRegion="polite"
              themeColor={chosenId === entry.id ? 'text' : 'danger'}
              style={styles.feedback}>
              {chosenId === entry.id ? 'Correct' : `Incorrect. The answer is “${entry.english}”.`}
            </ThemedText>
            <Examples entry={entry} />
          </View>
        )}
      </ScrollView>
      <View style={exerciseStyles.actions}>
        {card.practice && <PracticeNotice />}
        {answered ? (
          <Button label="Continue" primary onPress={guarded(onNext)} />
        ) : (
          card.canSkip && <Button label="Skip for this session" onPress={guarded(onSkip)} />
        )}
      </View>
    </View>
  );
}

type ChoiceRowProps = {
  choice: AnswerChoice;
  /** Null until the question is answered. */
  result: 'correct' | 'wrong' | 'other' | null;
  onPress: () => void;
};

const MARKS = { correct: '✓', wrong: '✗', other: null };
const DESCRIPTIONS = { correct: ', correct answer', wrong: ', your answer, incorrect', other: '' };

function ChoiceRow({ choice, result, onPress }: ChoiceRowProps) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={choice.label + (result === null ? '' : DESCRIPTIONS[result])}
      accessibilityState={{ disabled: result !== null }}
      disabled={result !== null}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        { backgroundColor: theme.backgroundElement, borderColor: theme.backgroundElement },
        result === 'correct' && { borderColor: theme.accent },
        result === 'wrong' && { borderColor: theme.danger },
        (pressed || result === 'other') && styles.dimmed,
      ]}>
      <ThemedText style={styles.label}>{choice.label}</ThemedText>
      {result !== null && MARKS[result] !== null && (
        <ThemedText themeColor={result === 'correct' ? 'accent' : 'danger'} style={styles.mark}>
          {MARKS[result]}
        </ThemedText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  choices: {
    gap: Spacing.two,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 56,
    borderRadius: Spacing.two,
    borderWidth: 2,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  label: {
    flex: 1,
  },
  mark: {
    fontWeight: 700,
  },
  feedback: {
    fontWeight: 700,
    textAlign: 'center',
  },
  dimmed: {
    opacity: 0.5,
  },
});
