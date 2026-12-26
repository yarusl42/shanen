import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { ScrollView, SectionList, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { HebrewText } from '@/features/vocabulary/hebrew-text';
import type { PlannedImport } from '@/features/vocabulary/repository';
import { useVocabulary } from '@/features/vocabulary/vocabulary-provider';
import { useTheme } from '@/hooks/use-theme';

import { pickDictionaryFile, readDictionaryFile } from './files';
import { parseDictionaryFile, TransferError, type InvalidEntry } from './format';

type Preview = {
  /** The name stored in the file. Android does not reliably give the name of the file itself. */
  sourceName: string | null;
  plan: PlannedImport[];
  invalid: InvalidEntry[];
};

type Step =
  | { name: 'choose'; error?: string }
  | { name: 'preview'; preview: Preview; error?: string }
  | { name: 'done'; added: number; duplicates: number; declined: number; invalid: number };

const ofKind = (plan: PlannedImport[], kind: PlannedImport['kind']) =>
  plan.filter((item) => item.kind === kind);

/**
 * Imports a file into the active dictionary: choose, preview, confirm, summary. `uri` is a file that
 * was opened from another app, which only skips the choosing.
 */
export function ImportScreen({ uri }: { uri?: string }) {
  const router = useRouter();
  const { active } = useDictionaries();
  const { repository, setQuery } = useVocabulary();
  const [step, setStep] = useState<Step>({ name: 'choose' });
  const [busy, setBusy] = useState(false);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const choose = async (read: () => Promise<string | null>) => {
    setBusy(true);
    try {
      const text = await read();
      if (text === null) return;
      const { dictionaryName, valid, invalid } = parseDictionaryFile(text);
      const plan = repository.planImport(valid.map(({ draft }) => draft));
      setStep({ name: 'preview', preview: { sourceName: dictionaryName, plan, invalid } });
    } catch (error) {
      if (!(error instanceof TransferError)) console.error('Could not read the file', error);
      setStep({
        name: 'choose',
        error: error instanceof TransferError ? error.message : 'Could not read this file.',
      });
    } finally {
      setBusy(false);
    }
  };

  const begin = useEffectEvent(() => {
    if (uri) void choose(() => readDictionaryFile(uri));
  });
  useEffect(() => {
    const timer = setTimeout(() => begin(), 0);
    return () => clearTimeout(timer);
  }, []);

  const commit = (preview: Preview, accepted: Set<number>) => {
    const { plan, invalid } = preview;
    const chosen = plan.filter(
      ({ kind, row }) => kind === 'new' || (kind === 'conflict' && accepted.has(row))
    );
    try {
      const { added, skipped } = repository.importAll(chosen.map(({ draft }) => draft));
      setQuery('');
      setStep({
        name: 'done',
        added,
        duplicates: ofKind(plan, 'duplicate').length + skipped,
        declined: ofKind(plan, 'conflict').length - accepted.size,
        invalid: invalid.length,
      });
    } catch (error) {
      console.error('Import failed', error);
      setStep({ name: 'preview', preview, error: 'The import failed. Nothing was added.' });
    }
  };

  if (step.name === 'preview') {
    return (
      <ImportPreview
        dictionaryName={active.name}
        preview={step.preview}
        error={step.error}
        onCancel={close}
        onConfirm={(accepted) => commit(step.preview, accepted)}
      />
    );
  }

  if (step.name === 'done') {
    return (
      <DialogScreen
        title="Import finished"
        closeLabel="Done"
        onClose={() => router.dismissTo('/')}>
        <View style={dialogStyles.form}>
          <ThemedText accessibilityLiveRegion="polite">Imported into “{active.name}”.</ThemedText>
          <Count label="Added" value={step.added} />
          <Count label="Skipped, already saved" value={step.duplicates} />
          <Count label="Skipped, shares a word" value={step.declined} />
          <Count label="Skipped, invalid" value={step.invalid} />
        </View>
      </DialogScreen>
    );
  }

  return (
    <DialogScreen title="Import" closeLabel="Cancel" onClose={close}>
      <ScrollView contentContainerStyle={dialogStyles.form}>
        <ThemedText>
          Choose a JSON file exported from this app. Its words will be added to “{active.name}”.
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          You will see what is in the file before anything is added.
        </ThemedText>
        {step.error !== undefined && (
          <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
            {step.error} Nothing was added.
          </ThemedText>
        )}
        <Button label="Choose file" primary onPress={() => choose(pickDictionaryFile)} disabled={busy} />
      </ScrollView>
    </DialogScreen>
  );
}

type PreviewProps = {
  dictionaryName: string;
  preview: Preview;
  error?: string;
  onCancel: () => void;
  onConfirm: (accepted: Set<number>) => void;
};

type Row =
  | { key: string; type: 'conflict'; item: PlannedImport }
  | { key: string; type: 'invalid'; item: InvalidEntry };

function ImportPreview({ dictionaryName, preview, error, onCancel, onConfirm }: PreviewProps) {
  const theme = useTheme();
  const [accepted, setAccepted] = useState<ReadonlySet<number>>(new Set());

  const { plan, invalid } = preview;
  const conflicts = ofKind(plan, 'conflict');
  const newCount = ofKind(plan, 'new').length;
  const total = newCount + accepted.size;
  const allAccepted = accepted.size === conflicts.length;

  const toggle = (row: number, value: boolean) =>
    setAccepted((current) => {
      const next = new Set(current);
      if (value) next.add(row);
      else next.delete(row);
      return next;
    });

  const allSections: { title: string; data: Row[] }[] = [
    {
      title: 'Shares a word with another entry',
      data: conflicts.map((item) => ({ key: `conflict-${item.row}`, type: 'conflict', item })),
    },
    {
      title: 'Invalid entries',
      data: invalid.map((item) => ({ key: `invalid-${item.position}`, type: 'invalid', item })),
    },
  ];
  const sections = allSections.filter((section) => section.data.length > 0);

  return (
    <DialogScreen
      title="Import preview"
      closeLabel="Cancel"
      onClose={onCancel}
      action={
        total > 0 ? { label: 'Import', onPress: () => onConfirm(new Set(accepted)) } : undefined
      }>
      <SectionList
        sections={sections}
        keyExtractor={(row) => row.key}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          <View style={styles.summary}>
            {preview.sourceName !== null && (
              <ThemedText type="small" themeColor="textSecondary">
                From “{preview.sourceName}”
              </ThemedText>
            )}
            <ThemedText style={styles.bold}>
              {total === 0
                ? 'There is nothing to add.'
                : `${total} will be added to “${dictionaryName}”.`}
            </ThemedText>
            {error !== undefined && <ThemedText themeColor="danger">{error}</ThemedText>}
            <Count label="New" value={newCount} />
            <Count label="Already saved, will be skipped" value={ofKind(plan, 'duplicate').length} />
            <Count label="Share a word with another entry" value={conflicts.length} />
            <Count label="Invalid, will be skipped" value={invalid.length} />
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <ThemedText accessibilityRole="header" style={styles.bold}>
              {section.title}
            </ThemedText>
            {section.data[0].type === 'conflict' && (
              <>
                <ThemedText type="small" themeColor="textSecondary">
                  Turn on the ones to add as separate entries. The rest are skipped.
                </ThemedText>
                <Button
                  label={allAccepted ? 'Skip all' : 'Add all'}
                  onPress={() =>
                    setAccepted(new Set(allAccepted ? [] : conflicts.map(({ row }) => row)))
                  }
                />
              </>
            )}
          </View>
        )}
        renderItem={({ item: row }) =>
          row.type === 'invalid' ? (
            <ThemedText type="small">
              Entry {row.item.position}: {row.item.reason}
            </ThemedText>
          ) : (
            <View style={[styles.conflict, { backgroundColor: theme.backgroundElement }]}>
              <View style={styles.conflictText}>
                <HebrewText style={styles.bold}>{row.item.draft.hebrew}</HebrewText>
                <ThemedText>{row.item.draft.english}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Other entry:{' '}
                  {row.item.matches
                    .slice(0, 3)
                    // Isolates keep each word in its own direction within the line.
                    .map(({ hebrew, english }) => `\u2068${hebrew}\u2069 – \u2068${english}\u2069`)
                    .join('; ')}
                </ThemedText>
              </View>
              <Switch
                accessibilityLabel={`Add ${row.item.draft.hebrew}, ${row.item.draft.english}`}
                value={accepted.has(row.item.row)}
                onValueChange={(value) => toggle(row.item.row, value)}
              />
            </View>
          )
        }
      />
    </DialogScreen>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <View accessible style={styles.count}>
      <ThemedText style={styles.countLabel}>{label}</ThemedText>
      <ThemedText style={styles.bold}>{value}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  summary: {
    gap: Spacing.two,
  },
  sectionHeader: {
    gap: Spacing.two,
    paddingTop: Spacing.three,
  },
  conflict: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  conflictText: {
    flex: 1,
  },
  count: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  countLabel: {
    flex: 1,
  },
  bold: {
    fontWeight: 700,
  },
});
