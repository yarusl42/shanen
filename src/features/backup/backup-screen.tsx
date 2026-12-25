import Constants from 'expo-constants';
import { useKeepAwake } from 'expo-keep-awake';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ProgressBar } from '@/components/progress-bar';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { MIGRATION_TIMES } from '@/db/client';
import { useDatabaseControl } from '@/db/database-provider';
import { useExamples } from '@/features/examples/example-provider';
import { formatSize } from '@/features/media/labels';
import { useMedia } from '@/features/media/media-provider';
import { usePhonetics } from '@/features/phonetics/phonetics-provider';
import { useReminders } from '@/features/reminders/reminder-provider';
import { isModeOn } from '@/features/reminders/settings';
import { useSpeech } from '@/features/speech/speech-provider';
import { TRAINING_MODES } from '@/features/training/modes';
import { useTranslation } from '@/features/translation/translation-provider';
import { useTheme } from '@/hooks/use-theme';

import { backupFiles, chooseFolder, makeShared, pickBackup, removeShared, type Target } from './files';
import { backupFileName, totalBytes, type BackupCounts, type Manifest } from './manifest';
import { nativeArchive } from './native';
import { createBackupService, explain } from './service';

type Step =
  | { name: 'start'; message?: string; error?: string }
  | { name: 'busy'; label: string; progress: number; stopping: boolean }
  | { name: 'preview'; uri: string; fileName: string; manifest: Manifest; message?: string; error?: string };

const NOUNS: Record<keyof BackupCounts, [string, string]> = {
  dictionaries: ['dictionary', 'dictionaries'],
  words: ['word', 'words'],
  sessions: ['training session', 'training sessions'],
  documents: ['text in the reader', 'texts in the reader'],
  media: ['video or recording', 'videos and recordings'],
  recordings: ['spoken word or sentence', 'spoken words and sentences'],
};

const describeCounts = (counts: BackupCounts) =>
  (Object.keys(NOUNS) as (keyof BackupCounts)[]).map(
    (name) => `${counts[name]} ${NOUNS[name][counts[name] === 1 ? 0 : 1]}`
  );

const formatDate = (time: number) =>
  new Date(time).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** Saves everything in the app to a file, or replaces everything by such a file. */
export function BackupScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { db, restored, reopen } = useDatabaseControl();
  const { service: transcription } = useMedia();
  const [service] = useState(
    () =>
      nativeArchive &&
      createBackupService({
        db,
        native: nativeArchive,
        files: backupFiles,
        appVersion: Constants.expoConfig?.version ?? '',
        knownMigrations: MIGRATION_TIMES,
      })
  );
  const plan = useMemo(() => service?.measure() ?? { bytes: 0, mediaBytes: 0 }, [service]);
  const [includeMedia, setIncludeMedia] = useState(true);
  const [step, setStep] = useState<Step>({ name: 'start' });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const busy = step.name === 'busy';
  useEffect(() => {
    if (!busy) return;
    // Leaving by accident would throw away minutes of work.
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [busy]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  /** False when something is running that writes to the same files. */
  const isFree = () => {
    if (!transcription.isRunning()) return true;
    Alert.alert('A transcript is being made', 'Stop it or wait until it is done.');
    return false;
  };

  const begin = (label: string) => {
    const own = new AbortController();
    controller.current = own;
    setStep({ name: 'busy', label, progress: 0, stopping: false });
    return {
      signal: own.signal,
      onProgress: (progress: number) => {
        if (!own.signal.aborted) setStep({ name: 'busy', label, progress, stopping: false });
      },
    };
  };

  const stop = () => {
    controller.current?.abort();
    setStep((current) => (current.name === 'busy' ? { ...current, stopping: true } : current));
  };

  /** Writes a backup and then goes back to where the user was. */
  const backUp = async (choose: (name: string) => Promise<Target | null> | Target, before: Step) => {
    if (!service || !isFree()) return;
    let target: Target | null = null;
    let done = false;
    try {
      target = await choose(backupFileName(new Date()));
      if (target === null) return;
      const { signal, onProgress } = begin('Making the backup…');
      done = await service.create(target.uri, { includeMedia }, signal, onProgress);
      setStep({
        ...before,
        error: undefined,
        message: done ? `The backup is ready: ${target.name}` : 'The backup was cancelled.',
      } as Step);
      if (done) await target.finish();
    } catch (error) {
      console.error('Could not make a backup', error);
      setStep({
        ...before,
        message: undefined,
        error: done ? 'The backup could not be shared.' : `The backup was not made. ${explain(error)}`,
      } as Step);
    } finally {
      if (target && !done) {
        try {
          target.discard();
        } catch (error) {
          console.warn('Could not remove the unfinished backup', error);
        }
      }
    }
  };

  const choose = async () => {
    if (!service || !isFree()) return;
    try {
      const picked = await pickBackup();
      if (picked === null) return;
      setStep({ name: 'busy', label: 'Reading the backup…', progress: 0, stopping: false });
      const manifest = await service.inspect(picked.uri);
      setStep({ name: 'preview', uri: picked.uri, fileName: picked.name, manifest });
    } catch (error) {
      console.warn('Could not read the backup', error);
      setStep({ name: 'start', error: `${explain(error)} Nothing was changed.` });
    }
  };

  const restore = async (before: Extract<Step, { name: 'preview' }>) => {
    if (!service || !isFree()) return;
    const { signal, onProgress } = begin('Copying and checking the backup…');
    try {
      const ready = await service.prepareRestore(before.uri, before.manifest, signal, onProgress);
      if (ready) {
        removeShared();
        return reopen();
      }
      setStep({ name: 'start', message: 'The restore was cancelled. Nothing was changed.' });
    } catch (error) {
      console.warn('Could not restore the backup', error);
      setStep({ ...before, message: undefined, error: `${explain(error)} Nothing was changed.` });
    }
  };

  const confirmRestore = (preview: Extract<Step, { name: 'preview' }>) =>
    Alert.alert(
      'Replace everything?',
      'All dictionaries, words, progress, texts, videos and settings on this phone are deleted and replaced by those in the backup. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Replace everything', style: 'destructive', onPress: () => restore(preview) },
      ]
    );

  if (step.name === 'busy') {
    return (
      <DialogScreen title="Backup and restore" closeLabel="" onClose={() => {}}>
        <StayAwake />
        <View style={dialogStyles.form}>
          <ThemedText accessibilityLiveRegion="polite">{step.stopping ? 'Stopping…' : step.label}</ThemedText>
          <ProgressBar label={step.label} value={step.progress} />
          <ThemedText themeColor="textSecondary">
            {Math.floor(step.progress * 100)}%. Keep the app open until it is done.
          </ThemedText>
          <Button label="Cancel" disabled={step.stopping} onPress={stop} />
        </View>
      </DialogScreen>
    );
  }

  const outcome = (
    <>
      {step.message !== undefined && (
        <ThemedText style={dialogStyles.label} accessibilityLiveRegion="polite">
          {step.message}
        </ThemedText>
      )}
      {step.error !== undefined && (
        <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
          {step.error}
        </ThemedText>
      )}
    </>
  );
  const mediaSwitch = plan.mediaBytes > 0 && (
    <>
      <View style={styles.row}>
        <ThemedText style={styles.label}>
          Include videos and recordings ({formatSize(plan.mediaBytes)})
        </ThemedText>
        <Switch
          accessibilityLabel="Include videos and recordings"
          value={includeMedia}
          onValueChange={setIncludeMedia}
        />
      </View>
      {!includeMedia && (
        <ThemedText type="small" themeColor="textSecondary">
          Their transcripts are saved, but after a restore they can no longer be played.
        </ThemedText>
      )}
    </>
  );

  if (step.name === 'preview') {
    const { manifest, fileName } = step;
    return (
      <DialogScreen title="Restore a backup" closeLabel="Cancel" onClose={() => setStep({ name: 'start' })}>
        <ScrollView contentContainerStyle={dialogStyles.form}>
          <ThemedText>{fileName}</ThemedText>
          <ThemedText themeColor="textSecondary">
            Made on {formatDate(manifest.createdAt)} with version {manifest.appVersion}. It
            needs {formatSize(totalBytes(manifest))} of free storage.
          </ThemedText>
          <View>
            {describeCounts(manifest.counts).map((line) => (
              <ThemedText key={line}>• {line}</ThemedText>
            ))}
          </View>
          {!manifest.includesMedia && manifest.counts.media > 0 && (
            <ThemedText style={[styles.warning, { backgroundColor: theme.warningBackground }]}>
              The videos and recordings themselves are not in this backup, only their transcripts.
            </ThemedText>
          )}
          {manifest.missing.length > 0 && (
            <ThemedText style={[styles.warning, { backgroundColor: theme.warningBackground }]}>
              {manifest.missing.length === 1 ? '1 file was' : `${manifest.missing.length} files were`}{' '}
              already missing when this backup was made.
            </ThemedText>
          )}
          {outcome}
          <ThemedText type="smallBold">What is on this phone now will be deleted</ThemedText>
          <ThemedText>Save it first if you may still want it.</ThemedText>
          {mediaSwitch}
          <Button label="Back up this phone first" onPress={() => backUp(chooseFolder, step)} />
          <Button label="Replace everything" primary onPress={() => confirmRestore(step)} />
        </ScrollView>
      </DialogScreen>
    );
  }

  return (
    <DialogScreen title="Backup and restore" closeLabel="Close" onClose={close}>
      <ScrollView contentContainerStyle={dialogStyles.form}>
        {restored !== null && <AfterRestore successful={restored === 'yes'} />}
        {outcome}
        {service === null ? (
          <ThemedText>Backups cannot be made in this build of the app.</ThemedText>
        ) : (
          <>
            <ThemedText type="smallBold">Backup</ThemedText>
            <ThemedText>
              One file with everything: dictionaries, words, progress and history, texts and transcripts
              with your niqqud, videos, spoken words and settings. About{' '}
              {formatSize(plan.bytes + (includeMedia ? plan.mediaBytes : 0))}.
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              The file is not encrypted: whoever has it can read it. It does not contain your Google key or
              the downloaded models.
            </ThemedText>
            {mediaSwitch}
            <Button label="Save to a folder" primary onPress={() => backUp(chooseFolder, { name: 'start' })} />
            <Button label="Share" onPress={() => backUp(makeShared, { name: 'start' })} />
            <ThemedText type="smallBold" style={styles.second}>
              Restore
            </ThemedText>
            <ThemedText>
              Replaces everything in the app by a backup. You see what is in it before anything changes.
            </ThemedText>
            <Button label="Choose a backup" onPress={choose} />
          </>
        )}
      </ScrollView>
    </DialogScreen>
  );
}

/** Copying stops when the phone falls asleep. */
function StayAwake() {
  useKeepAwake();
  return null;
}

/** What a backup does not contain, and so has to be set up again. */
function AfterRestore({ successful }: { successful: boolean }) {
  const router = useRouter();
  const theme = useTheme();
  const { state: translation } = useTranslation();
  const { state: phonetics } = usePhonetics();
  const { state: examples } = useExamples();
  const { modelState: transcripts } = useMedia();
  const { shown } = useSpeech();
  const { supported, settings, permission } = useReminders();

  if (!successful) {
    return (
      <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
        The restored data could not be used, so your earlier data was put back.
      </ThemedText>
    );
  }
  const reminding = TRAINING_MODES.some(({ id }) => isModeOn(settings, id));
  const steps: { label: string; to: Href; needed: boolean }[] = [
    { label: 'Download offline translation', to: '/translation', needed: translation.model === 'missing' },
    { label: 'Download niqqud and pronunciation', to: '/phonetics', needed: phonetics.model === 'missing' },
    { label: 'Download example sentences', to: '/examples', needed: examples.model === 'missing' },
    { label: 'Download transcripts', to: '/transcription', needed: transcripts.model === 'missing' },
    { label: 'Enter your Google key', to: '/speech', needed: shown.hasKey() === false },
    {
      label: 'Allow notifications',
      to: '/reminders',
      needed: supported && reminding && permission !== null && permission !== 'granted',
    },
  ];
  const needed = steps.filter((step) => step.needed);
  return (
    <View style={[styles.restored, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText style={dialogStyles.label} accessibilityLiveRegion="polite">
        The backup is restored.
      </ThemedText>
      <ThemedText>
        {needed.length === 0
          ? 'Everything is set up on this phone. Reminders were planned again.'
          : 'Some things are not in a backup. Set up again what you use:'}
      </ThemedText>
      {needed.map(({ label, to }) => (
        <Button key={label} label={label} onPress={() => router.push(to)} />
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
  label: {
    flex: 1,
  },
  second: {
    paddingTop: Spacing.three,
  },
  warning: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  restored: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
});
