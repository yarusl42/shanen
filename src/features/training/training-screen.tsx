import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useDatabase } from '@/db/database-provider';
import { getSetting, setSetting } from '@/db/settings';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';
import type { DictionarySummary } from '@/features/dictionaries/repository';
import { formatWordCount } from '@/features/dictionaries/word-count';
import { PROBLEMS } from '@/features/speech/problems';
import { useSpeech } from '@/features/speech/speech-provider';
import { useTheme } from '@/hooks/use-theme';

import { ModeIcon } from './mode-icon';
import { getMode, TRAINING_MODES, type TrainingModeId } from './modes';
import type { Scope } from './queue';
import type { SessionView, TrainingSetup, WordCount } from './repository';
import { useTraining } from './training-provider';

const SCOPES: { id: Scope; label: string; description: string }[] = [
  { id: 'due', label: 'Due', description: 'Words you reviewed before that are due now.' },
  { id: 'new', label: 'New', description: 'Words you have not reviewed in this mode.' },
  { id: 'due-new', label: 'Due + New', description: 'Words that are due, and new words.' },
  {
    id: 'all',
    label: 'All',
    description: 'Also words that are not due yet. Practising those does not change their schedule.',
  },
];

const SIZES = [10, 20, 30, 50, null] as const;

/** Reads a whole number, or null when the text is not one. */
const parseCount = (text: string) => (/^\d{1,6}$/.test(text.trim()) ? Number(text) : null);

/** What a tapped reminder asks to train. */
type Preset = { modes: TrainingModeId[]; dictionaryIds: string[] };

/** Set when the screen was opened from a reminder; see `ReminderProvider`. */
type Params = { reminder?: string; modes?: string; dictionaries?: string };

function readPreset({ reminder, modes = '', dictionaries = '' }: Params): Preset | null {
  if (!reminder) return null;
  const ids = modes.split(',');
  return {
    modes: TRAINING_MODES.map(({ id }) => id)
      .filter((id) => ids.includes(id))
      .sort((a, b) => ids.indexOf(a) - ids.indexOf(b)),
    dictionaryIds: dictionaries.split(',').filter((id) => id !== ''),
  };
}

export function TrainingScreen() {
  const params = useLocalSearchParams<Params>();
  const insets = useSafeAreaInsets();
  const training = useTraining();
  const [unfinished, setUnfinished] = useState<SessionView | null>(null);

  const refresh = useCallback(() => {
    const id = training.getActiveSessionId();
    setUnfinished(id === null ? null : training.getSessionView(id));
  }, [training]);
  useFocusEffect(refresh);

  return (
    <ThemedView
      style={[
        styles.screen,
        { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right },
      ]}>
      <ScrollView
        // The two contents differ in height. A kept scroll position could show nothing at all.
        key={unfinished ? 'unfinished' : 'setup'}
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.four }]}>
        <ThemedText accessibilityRole="header" style={styles.title}>
          Training
        </ThemedText>
        {unfinished ? <Unfinished view={unfinished} onEnded={refresh} /> : (
          // A new reminder starts the form over with its choices.
          <Setup key={params.reminder ?? ''} preset={readPreset(params)} />
        )}
      </ScrollView>
    </ThemedView>
  );
}

function Unfinished({ view, onEnded }: { view: SessionView; onEnded: () => void }) {
  const router = useRouter();
  const training = useTraining();
  const { session, summary } = view;

  return (
    <View style={styles.section}>
      <ThemedText style={styles.bold}>You have an unfinished session</ThemedText>
      <View style={styles.mode}>
        <ModeIcon mode={getMode(session.mode).id} color="textSecondary" />
        <ThemedText themeColor="textSecondary" style={styles.modeName}>
          {getMode(session.mode).label}: {summary.planned - summary.unfinished} of {summary.planned}{' '}
          done
        </ThemedText>
      </View>
      <Button
        label="Resume"
        primary
        onPress={() => router.push({ pathname: '/session', params: { id: session.id } })}
      />
      <Button
        label="End it and see the summary"
        onPress={() => {
          training.endSession(session.id);
          onEnded();
          router.push({ pathname: '/session', params: { id: session.id } });
        }}
      />
    </View>
  );
}

function Setup({ preset }: { preset: Preset | null }) {
  const router = useRouter();
  const theme = useTheme();
  const training = useTraining();
  const { active, list } = useDictionaries();

  const [dictionaries, setDictionaries] = useState<DictionarySummary[]>([]);
  // Null until the user chooses: the dictionary that is open in the word list.
  const [chosenIds, setChosenIds] = useState<string[] | null>(
    preset && preset.dictionaryIds.length > 0 ? preset.dictionaryIds : null
  );
  const [mode, setMode] = useState<TrainingModeId>(preset?.modes[0] ?? TRAINING_MODES[0].id);
  const [scope, setScope] = useState<Scope>(preset ? 'due' : 'due-new');
  const [size, setSize] = useState<number | 'custom' | null>(20);
  const [customSize, setCustomSize] = useState('');
  const [maxNew, setMaxNew] = useState('');
  const [shuffle, setShuffle] = useState(true);
  const [prioritizeOverdue, setPrioritizeOverdue] = useState(true);
  const [{ count, unavailable, withoutAudio }, setCount] = useState<WordCount>({
    count: 0,
    unavailable: 0,
    withoutAudio: [],
  });
  const db = useDatabase();
  const { speech } = useSpeech();
  const [autoPlay, setAutoPlay] = useState(() => getSetting(db, 'listeningAutoPlay') !== 'false');
  const [recording, setRecording] = useState(false);
  const [recordingProblem, setRecordingProblem] = useState<string | null>(null);

  useFocusEffect(useCallback(() => setDictionaries(list()), [list]));

  const hasNew = scope !== 'due';
  const customCount = parseCount(customSize);
  const maxNewCount = parseCount(maxNew);
  const problem =
    size === 'custom' && !customCount
      ? 'Enter how many words to train.'
      : hasNew && maxNew.trim() !== '' && maxNewCount === null
        ? 'Enter a whole number of new words, or leave it empty.'
        : null;

  const setup = useMemo(
    (): TrainingSetup => ({
      mode,
      scope,
      dictionaryIds: (chosenIds ?? [active.id]).filter((id) =>
        dictionaries.some((dictionary) => dictionary.id === id)
      ),
      size: size === 'custom' ? customCount : size,
      maxNew: hasNew ? maxNewCount : null,
      shuffle,
      prioritizeOverdue,
    }),
    [
      mode,
      scope,
      chosenIds,
      active.id,
      dictionaries,
      size,
      customCount,
      hasNew,
      maxNewCount,
      shuffle,
      prioritizeOverdue,
    ]
  );
  useFocusEffect(useCallback(() => setCount(training.countWords(setup)), [training, setup]));
  // Also when a recording was made while this screen is open.
  useEffect(
    () => speech.subscribe(() => setCount(training.countWords(setup))),
    [speech, training, setup]
  );

  const makeRecordings = async () => {
    setRecording(true);
    setRecordingProblem(null);
    try {
      const stopped = await speech.requestAll(withoutAudio);
      setRecordingProblem(stopped && 'problem' in stopped ? PROBLEMS[stopped.problem] : null);
    } catch {
      setRecordingProblem(PROBLEMS.unusable);
    } finally {
      setRecording(false);
    }
  };

  const confirmRecordings = () => {
    const characters = withoutAudio.reduce((sum, text) => sum + Array.from(text).length, 0);
    Alert.alert(
      `Make ${withoutAudio.length === 1 ? '1 recording' : `${withoutAudio.length} recordings`}?`,
      `The Hebrew text, ${characters} characters, is sent to Google with your API key.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Make', onPress: makeRecordings },
      ],
      { cancelable: true }
    );
  };

  const toggleDictionary = (id: string) =>
    setChosenIds(
      setup.dictionaryIds.includes(id)
        ? setup.dictionaryIds.filter((other) => other !== id)
        : [...setup.dictionaryIds, id]
    );

  const start = () => {
    const result = training.startSession(setup);
    if (result.status === 'started') {
      router.push({ pathname: '/session', params: { id: result.id } });
    } else {
      setCount(training.countWords(setup));
    }
  };

  const inputStyle = [
    styles.input,
    { color: theme.text, backgroundColor: theme.backgroundElement },
  ];

  return (
    <>
      <Section title="Mode">
        <View style={styles.choices}>
          {TRAINING_MODES.map(({ id, label }) => (
            <Choice
              key={id}
              role="radio"
              label={label}
              icon={<ModeIcon mode={id} color={mode === id ? 'onAccent' : 'text'} />}
              selected={mode === id}
              onPress={() => setMode(id)}
            />
          ))}
        </View>
        {preset !== null && preset.modes.length > 1 && (
          <ThemedText type="small" themeColor="textSecondary">
            Reviews are due in {preset.modes.length} modes:{' '}
            {preset.modes.map((id) => getMode(id).label).join(', ')}. Choose which to train first.
          </ThemedText>
        )}
      </Section>

      <Section title="Dictionaries">
        <View style={styles.choices}>
          {dictionaries.map(({ id, name, wordCount }) => (
            <Choice
              key={id}
              role="checkbox"
              label={`${name} (${wordCount})`}
              selected={setup.dictionaryIds.includes(id)}
              onPress={() => toggleDictionary(id)}
            />
          ))}
        </View>
      </Section>

      <Section title="Words">
        <View style={styles.choices}>
          {SCOPES.map(({ id, label }) => (
            <Choice
              key={id}
              role="radio"
              label={label}
              selected={scope === id}
              onPress={() => setScope(id)}
            />
          ))}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {SCOPES.find(({ id }) => id === scope)?.description}
        </ThemedText>
      </Section>

      <Section title="Session size">
        <View style={styles.choices}>
          {SIZES.map((value) => (
            <Choice
              key={String(value)}
              role="radio"
              label={value === null ? 'No limit' : String(value)}
              selected={size === value}
              onPress={() => setSize(value)}
            />
          ))}
          <Choice
            role="radio"
            label="Custom"
            selected={size === 'custom'}
            onPress={() => setSize('custom')}
          />
        </View>
        {size === 'custom' && (
          <TextInput
            accessibilityLabel="Number of words"
            placeholder="Number of words"
            placeholderTextColor={theme.textSecondary}
            keyboardType="number-pad"
            value={customSize}
            onChangeText={setCustomSize}
            style={inputStyle}
          />
        )}
      </Section>

      {hasNew && (
        <Section title="Most new words (optional)">
          <TextInput
            accessibilityLabel="Most new words"
            placeholder="No limit"
            placeholderTextColor={theme.textSecondary}
            keyboardType="number-pad"
            value={maxNew}
            onChangeText={setMaxNew}
            style={inputStyle}
          />
        </Section>
      )}

      <View style={styles.section}>
        <Toggle label="Shuffle" value={shuffle} onChange={setShuffle} />
        <Toggle
          label="Longest overdue words first"
          value={prioritizeOverdue}
          onChange={setPrioritizeOverdue}
        />
        {getMode(mode).prompt === 'audio' && (
          <Toggle
            label="Play recordings automatically"
            value={autoPlay}
            onChange={(value) => {
              setSetting(db, 'listeningAutoPlay', String(value));
              setAutoPlay(value);
            }}
          />
        )}
      </View>

      <View style={styles.section}>
        <ThemedText accessibilityLiveRegion="polite" themeColor={problem ? 'danger' : 'text'}>
          {problem ??
            (setup.dictionaryIds.length === 0
              ? 'Choose at least one dictionary.'
              : count === 0
                ? 'No words match these choices right now.'
                : `${formatWordCount(count)} to train.`)}
        </ThemedText>
        {unavailable > 0 && (
          <ThemedText type="small" themeColor="textSecondary">
            {formatWordCount(unavailable)} left out:{' '}
            {getMode(mode).exercise === 'writing'
              ? getMode(mode).prompt === 'audio'
                ? 'this mode needs a word in Hebrew letters.'
                : 'this mode needs a pronunciation in Latin letters. Open the word to generate or enter one.'
              : 'this mode needs another word with a different meaning in the chosen dictionaries, to offer as a wrong answer.'}
          </ThemedText>
        )}
        {withoutAudio.length > 0 && (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              {formatWordCount(withoutAudio.length)} left out: no recording in the chosen voice yet.
              They stay due.
            </ThemedText>
            <Button
              label={recording ? 'Making recordings…' : 'Make the missing recordings'}
              disabled={recording}
              onPress={confirmRecordings}
            />
          </>
        )}
        {recordingProblem !== null && (
          <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
            {recordingProblem}
          </ThemedText>
        )}
        <Button
          label="Start"
          primary
          onPress={start}
          disabled={problem !== null || count === 0}
        />
        <Button label="Review intervals" onPress={() => router.push('/intervals')} />
        <Button label="Reminders" onPress={() => router.push('/reminders')} />
      </View>
    </>
  );
}

function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.section}>
      <ThemedText accessibilityRole="header" type="smallBold">
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

type ToggleProps = { label: string; value: boolean; onChange: (value: boolean) => void };

function Toggle({ label, value, onChange }: ToggleProps) {
  return (
    <View style={styles.toggle}>
      <ThemedText style={styles.toggleLabel}>{label}</ThemedText>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
  },
  scroll: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  content: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.four,
  },
  title: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: 700,
    paddingVertical: Spacing.two,
  },
  section: {
    gap: Spacing.two,
  },
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  input: {
    minHeight: 48,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
  },
  toggleLabel: {
    flex: 1,
  },
  mode: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  modeName: {
    flexShrink: 1,
  },
  bold: {
    fontWeight: 700,
  },
});
