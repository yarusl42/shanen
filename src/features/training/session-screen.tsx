import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { Flashcard } from './flashcard';
import { ModeIcon } from './mode-icon';
import { getMode } from './modes';
import { Recognition } from './recognition';
import type { SessionView } from './repository';
import { useTraining } from './training-provider';
import { Writing } from './writing-exercise';

/** Runs a session, then shows its summary. Leaving the screen keeps the session for later. */
export function SessionScreen({ id }: { id: string }) {
  const router = useRouter();
  const theme = useTheme();
  const training = useTraining();
  const [view, setView] = useState(() => training.getSessionView(id));
  const refresh = () => setView(training.getSessionView(id));

  useEffect(() => training.resumeSession(id), [training, id]);

  const close = () => router.dismissTo('/training');

  if (view === null || view.current === null) {
    return (
      <DialogScreen title="Summary" closeLabel="Done" onClose={close}>
        {view === null ? (
          <ThemedText style={styles.message}>This session no longer exists.</ThemedText>
        ) : (
          <Summary view={view} />
        )}
      </DialogScreen>
    );
  }

  const { session, current, summary } = view;
  const { item } = current;
  const mode = getMode(session.mode);
  const done = summary.planned - summary.unfinished;

  const confirmEnd = () =>
    Alert.alert(
      'End this session?',
      'Words you have not finished keep their current schedule.',
      [
        { text: 'Keep going', style: 'cancel' },
        {
          text: 'End',
          onPress: () => {
            training.endSession(id);
            refresh();
          },
        },
      ],
      { cancelable: true }
    );

  const exercise = () => {
    const attemptNumber = item.attempts + 1;
    const key = `${item.id}-${attemptNumber}`;
    const shared = {
      card: current,
      onNext: refresh,
      onSkip: () => {
        training.skip(item.id);
        refresh();
      },
      onLeaveOut: () => {
        training.leaveOut(item.id);
        refresh();
      },
    };
    if (mode.exercise === 'writing') {
      if (current.writing === null) return null;
      return (
        <Writing
          key={key}
          {...shared}
          task={current.writing}
          onAnswer={(outcome, answer) => training.submit(item.id, attemptNumber, outcome, answer)}
          onAccept={() => training.acceptAnswer(item.id, attemptNumber)}
        />
      );
    }
    const onAnswer = (outcome: 'correct' | 'incorrect') => {
      training.submit(item.id, attemptNumber, outcome);
    };
    return mode.exercise === 'recognition' ? (
      <Recognition key={key} {...shared} mode={mode} onAnswer={onAnswer} />
    ) : (
      <Flashcard key={key} {...shared} mode={mode} onAnswer={onAnswer} />
    );
  };

  return (
    <DialogScreen
      title={`${done} of ${summary.planned} done`}
      closeLabel="Pause"
      onClose={close}
      action={{ label: 'End', onPress: confirmEnd }}>
      <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
        <View
          style={[
            styles.fill,
            { backgroundColor: theme.accent, width: `${(done / summary.planned) * 100}%` },
          ]}
        />
      </View>
      {exercise()}
    </DialogScreen>
  );
}

const formatRate = (rate: number | null) =>
  rate === null ? 'N/A' : `${(rate * 100).toFixed(rate === 1 || rate === 0 ? 0 : 1)}%`;

function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes === 0 ? `${seconds} s` : `${minutes} min ${seconds % 60} s`;
}

function Summary({ view: { session, summary } }: { view: SessionView }) {
  const rows: [string, string | number][] = [
    ['Success rate (first try)', formatRate(summary.successRate)],
    ['Completed', formatRate(summary.completionRate)],
    ['Words planned', summary.planned],
    ['Words attempted', summary.attempted],
    ['Correct on the first try', summary.firstCorrect],
    ['Correct after retries', summary.retryCorrect],
    ['Skipped', summary.skipped],
    ['Unfinished', summary.unfinished],
    ['Answers given', summary.attempts],
    ['Time', formatDuration(session.activeMs)],
  ];
  return (
    <ScrollView contentContainerStyle={dialogStyles.form}>
      <ThemedText style={styles.bold}>
        {session.status === 'finished' ? 'Session complete' : 'Session ended early'}
      </ThemedText>
      <View style={styles.mode}>
        <ModeIcon mode={getMode(session.mode).id} color="textSecondary" />
        <ThemedText themeColor="textSecondary">{getMode(session.mode).label}</ThemedText>
      </View>
      {rows.map(([label, value]) => (
        <View key={label} accessible style={styles.row}>
          <ThemedText style={styles.label}>{label}</ThemedText>
          <ThemedText style={styles.bold}>{value}</ThemedText>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  message: {
    padding: Spacing.four,
    textAlign: 'center',
  },
  track: {
    height: 4,
  },
  fill: {
    height: 4,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  mode: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  label: {
    flex: 1,
  },
  bold: {
    fontWeight: 700,
  },
});
