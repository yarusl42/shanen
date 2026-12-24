import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';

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
  const insets = useSafeAreaInsets();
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
    <ThemedView
      style={[
        styles.screen,
        { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right },
      ]}>
      <KeyboardAvoidingView behavior="padding" style={styles.content}>
        <View style={styles.bar}>
          <BarButton label="Cancel" onPress={close} />
          <ThemedText accessibilityRole="header" numberOfLines={1} style={styles.title}>
            {editing ? 'Edit word' : 'Add word'}
          </ThemedText>
          {missing ? (
            <View style={styles.barButton} />
          ) : (
            <BarButton label="Save" onPress={() => save()} />
          )}
        </View>
        {missing ? (
          <ThemedText style={styles.missing}>This entry no longer exists.</ThemedText>
        ) : (
          <ScrollView
            ref={scrollRef}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.form, { paddingBottom: insets.bottom + Spacing.four }]}>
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
                style={({ pressed }) => [styles.delete, pressed && styles.pressed]}>
                <ThemedText themeColor="danger" style={styles.barLabel}>
                  Delete entry
                </ThemedText>
              </Pressable>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

function BarButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.barButton, pressed && styles.pressed]}>
      <ThemedText themeColor="accent" style={styles.barLabel}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.one,
  },
  barButton: {
    minWidth: 80,
    minHeight: 56,
    paddingHorizontal: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barLabel: {
    fontWeight: 700,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: 700,
  },
  form: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  delete: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missing: {
    padding: Spacing.four,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
