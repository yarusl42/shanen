import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
} from 'react-native';

import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

import { DuplicateNotice } from './duplicate-notice';
import { EntryField } from './entry-field';
import type { SaveOptions, SaveResult, VocabularyDraft } from './repository';
import { detectLanguage } from './text';
import { useVocabulary } from './vocabulary-provider';

type Props = {
  /** The entry to edit. Without it the screen adds a new entry. */
  id?: string;
  /** Text to start a new entry with, placed in the field of its language. */
  prefill?: string;
};

function newDraft(prefill: string): VocabularyDraft {
  const hebrew = detectLanguage(prefill) === 'hebrew';
  return {
    hebrew: hebrew ? prefill : '',
    english: hebrew ? '' : prefill,
    exampleHebrew: '',
    exampleEnglish: '',
  };
}

export function EntryScreen({ id, prefill = '' }: Props) {
  const router = useRouter();
  const { repository, setQuery } = useVocabulary();
  const scrollRef = useRef<ScrollViewInstance>(null);

  const [existing] = useState(() => (id === undefined ? null : repository.get(id)));
  const [draft, setDraft] = useState<VocabularyDraft>(() =>
    existing
      ? {
          hebrew: existing.hebrew,
          english: existing.english,
          exampleHebrew: existing.exampleHebrew ?? '',
          exampleEnglish: existing.exampleEnglish ?? '',
        }
      : newDraft(prefill)
  );
  const [problem, setProblem] = useState<Exclude<SaveResult, { status: 'saved' }> | null>(null);

  const editing = id !== undefined;
  const missing = (editing && existing === null) || problem?.status === 'not-found';

  const setField = (field: keyof VocabularyDraft) => (value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    // Messages, and the offer to save anyway, only apply to the words they were shown for.
    if (field === 'hebrew' || field === 'english') setProblem(null);
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const save = (options?: SaveOptions) => {
    const result = editing
      ? repository.update(id, draft, options)
      : repository.create(draft, options);
    if (result.status === 'saved') {
      if (!editing) setQuery('');
      router.dismissTo('/');
      return;
    }
    setProblem(result);
    if (result.status === 'duplicate') Keyboard.dismiss();
    scrollRef.current?.scrollTo({ y: 0 });
  };

  const confirmDelete = () => {
    if (!editing) return;
    Alert.alert('Delete this entry?', `${draft.hebrew}\n${draft.english}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          repository.remove(id);
          router.dismissTo('/');
        },
      },
    ]);
  };

  const blankError = (side: 'hebrew' | 'english', message: string) =>
    problem?.status === 'invalid' && problem.blank.includes(side) ? message : undefined;

  return (
    <DialogScreen
      title={editing ? 'Edit word' : 'Add word'}
      closeLabel="Cancel"
      onClose={close}
      action={missing ? undefined : { label: 'Save', onPress: () => save() }}>
        {missing ? (
          <ThemedText style={styles.missing}>This entry no longer exists.</ThemedText>
        ) : (
          <ScrollView
            ref={scrollRef}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={dialogStyles.form}>
            {problem?.status === 'duplicate' && (
              <DuplicateNotice
                duplicate={problem.duplicate}
                onOpen={(entryId) => router.push({ pathname: '/entry', params: { id: entryId } })}
                onSaveAnyway={() => save({ allowPartialDuplicate: true })}
              />
            )}
            <EntryField
              label="Hebrew"
              language="hebrew"
              value={draft.hebrew}
              onChangeText={setField('hebrew')}
              error={blankError('hebrew', 'Enter the Hebrew word or phrase.')}
              autoFocus={!editing && draft.hebrew === ''}
            />
            <EntryField
              label="English"
              language="english"
              value={draft.english}
              onChangeText={setField('english')}
              error={blankError('english', 'Enter the English translation.')}
              autoFocus={!editing && draft.hebrew !== ''}
            />
            <EntryField
              label="Example sentence (optional)"
              language="hebrew"
              value={draft.exampleHebrew}
              onChangeText={setField('exampleHebrew')}
            />
            <EntryField
              label="Example translation (optional)"
              language="english"
              value={draft.exampleEnglish}
              onChangeText={setField('exampleEnglish')}
            />
            {editing && (
              <Pressable
                accessibilityRole="button"
                onPress={confirmDelete}
                style={({ pressed }) => [dialogStyles.delete, pressed && dialogStyles.pressed]}>
                <ThemedText themeColor="danger" style={dialogStyles.label}>
                  Delete entry
                </ThemedText>
              </Pressable>
            )}
          </ScrollView>
        )}
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  missing: {
    padding: Spacing.four,
    textAlign: 'center',
  },
});
