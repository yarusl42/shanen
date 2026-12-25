import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { VocabularyEntry } from '@/db/schema';
import { HebrewText } from '@/features/vocabulary/hebrew-text';
import type { Language } from '@/features/vocabulary/text';

import type { TrainingMode } from './modes';
import type { CurrentCard } from './repository';

/** What every exercise gets. It is mounted anew for every attempt. */
export type ExerciseProps = {
  card: CurrentCard;
  /** Records the answer. The card stays on screen until `onNext`. */
  onAnswer: (outcome: 'correct' | 'incorrect') => void;
  onNext: () => void;
  onSkip: () => void;
  /** Takes the word out of the session without an answer. */
  onLeaveOut: () => void;
};

/** A mode whose question is one side of the word. */
export type TextMode = Extract<TrainingMode, { prompt: Language }>;

/**
 * Buttons that have just appeared ignore taps for this long. They replace each other in the same
 * place, so the second tap of a double tap would otherwise answer a card before it was read.
 */
const TAP_GUARD = 400;

/** Wraps press handlers. `step` is the value whose change brings up new buttons. */
export function useTapGuard(step: unknown) {
  const changedAt = useRef(0);
  useEffect(() => {
    changedAt.current = Date.now();
  }, [step]);
  return (action: () => void) => () => {
    if (Date.now() - changedAt.current >= TAP_GUARD) action();
  };
}

export function Face({ language, text }: { language: Language; text: string }) {
  return language === 'hebrew' ? (
    <HebrewText style={[styles.face, styles.hebrew]}>{text}</HebrewText>
  ) : (
    <ThemedText style={styles.face}>{text}</ThemedText>
  );
}

/** The example sentence and its translation, if the word has them. */
export function Examples({ entry }: { entry: VocabularyEntry }) {
  return (
    <>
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
    </>
  );
}

export function PracticeNotice() {
  return (
    <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
      Practice: this word is not due, so its schedule stays the same.
    </ThemedText>
  );
}

export const exerciseStyles = StyleSheet.create({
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
  actions: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
});

const styles = StyleSheet.create({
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
});
