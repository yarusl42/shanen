import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { HebrewText } from '@/features/vocabulary/hebrew-text';
import { useTheme } from '@/hooks/use-theme';

import {
  Examples,
  exerciseStyles,
  Face,
  PracticeNotice,
  useTapGuard,
  type ExerciseProps,
} from './exercise';
import type { WritingTask } from './repository';
import { canAccept, isRightSpelling } from './writing';

type Props = Pick<ExerciseProps, 'card' | 'onNext' | 'onSkip'> & {
  task: WritingTask;
  onAnswer: (outcome: 'correct' | 'incorrect', answer: string | null) => void;
  /** Saves the wrong answer as another right spelling. Returns whether that worked. */
  onAccept: () => boolean;
};

type Result = { outcome: 'correct' | 'incorrect' | 'accepted'; answer: string | null };

/** Shows how a word sounds and what it means; the Hebrew spelling is typed. */
export function Writing({ card, task, onAnswer, onAccept, onNext, onSkip }: Props) {
  const theme = useTheme();
  const [text, setText] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const guarded = useTapGuard(result !== null);
  const blank = text.trim() === '';

  const answer = (given: string | null) => {
    if (result !== null) return;
    const right = given !== null && isRightSpelling(given, task.target, task.accepted);
    const outcome = right ? 'correct' : 'incorrect';
    onAnswer(outcome, given);
    setResult({ outcome, answer: given });
  };

  const confirmAccept = () =>
    Alert.alert(
      'Accept your spelling?',
      `“${result?.answer}” will count as correct for this word from now on, also next to ` +
        `“${task.target}”. You can remove it again when editing the word.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Accept',
          onPress: () => {
            if (onAccept()) setResult((current) => current && { ...current, outcome: 'accepted' });
          },
        },
      ],
      { cancelable: true }
    );

  return (
    <View style={exerciseStyles.card}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={exerciseStyles.faces}>
        <View style={styles.question}>
          <Face language="english" text={task.prompt} />
          {task.hint !== null && (
            <ThemedText themeColor="textSecondary" style={styles.centered}>
              Meaning: {task.hint}
            </ThemedText>
          )}
        </View>
        {result === null ? (
          <TextInput
            accessibilityLabel="Hebrew spelling"
            placeholder="כתיב בעברית"
            placeholderTextColor={theme.textSecondary}
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => !blank && answer(text)}
            submitBehavior="submit"
            autoFocus
            autoCapitalize="none"
            // Suggestions could show the answer.
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            style={[
              styles.input,
              { color: theme.text, backgroundColor: theme.backgroundElement },
            ]}
          />
        ) : (
          <View accessibilityLiveRegion="polite" style={exerciseStyles.back}>
            <ThemedText
              themeColor={result.outcome === 'incorrect' ? 'danger' : 'text'}
              style={styles.feedback}>
              {result.outcome === 'correct' && 'Correct'}
              {result.outcome === 'incorrect' && 'Incorrect'}
              {result.outcome === 'accepted' && 'Correct. Your spelling is accepted from now on.'}
            </ThemedText>
            <Face language="hebrew" text={task.target} />
            {result.answer !== null && (
              <View style={styles.previous}>
                <ThemedText type="small" themeColor="textSecondary">
                  Your answer
                </ThemedText>
                <HebrewText style={styles.answer}>{result.answer.trim()}</HebrewText>
              </View>
            )}
            <Examples entry={card.entry} />
          </View>
        )}
      </ScrollView>
      <View style={exerciseStyles.actions}>
        {card.practice && <PracticeNotice />}
        {result === null ? (
          <>
            <Button
              label="Check"
              primary
              disabled={blank}
              onPress={guarded(() => answer(text))}
            />
            <Button label="I don’t know" onPress={guarded(() => answer(null))} />
            {card.canSkip && <Button label="Skip for this session" onPress={guarded(onSkip)} />}
          </>
        ) : (
          <>
            {result.outcome === 'incorrect' && result.answer !== null && canAccept(result.answer) && (
              <Button label="My spelling is also right" onPress={guarded(confirmAccept)} />
            )}
            <Button label="Continue" primary onPress={guarded(onNext)} />
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  question: {
    gap: Spacing.two,
  },
  centered: {
    textAlign: 'center',
  },
  input: {
    minHeight: 64,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 28,
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  feedback: {
    fontWeight: 700,
    textAlign: 'center',
  },
  previous: {
    alignItems: 'center',
  },
  answer: {
    fontSize: 24,
    lineHeight: 36,
    textAlign: 'center',
  },
});
