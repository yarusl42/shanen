import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView } from 'react-native';

import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { EntryField } from '@/features/vocabulary/entry-field';
import { detectLanguage } from '@/features/vocabulary/text';

import { useDictionaries } from './dictionary-provider';
import type { SaveDictionaryResult } from './repository';
import { formatWordCount } from './word-count';

const MESSAGES: Record<Exclude<SaveDictionaryResult['status'], 'saved'>, string> = {
  blank: 'Enter a name.',
  'name-taken': 'Another dictionary already has this name.',
  'not-found': 'This dictionary no longer exists.',
};

/** Creates a dictionary, or renames and deletes the one with the given id. */
export function DictionaryScreen({ id }: { id?: string }) {
  const router = useRouter();
  const { list, create, rename, remove, select } = useDictionaries();
  const [existing] = useState(() => list().find((dictionary) => dictionary.id === id));
  const [isLast] = useState(() => list().length === 1);
  const [name, setName] = useState(existing?.name ?? '');
  const [error, setError] = useState<string>();

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const save = () => {
    const result = id === undefined ? create(name) : rename(id, name);
    if (result.status !== 'saved') {
      setError(MESSAGES[result.status]);
    } else if (id === undefined) {
      select(result.dictionary.id);
      router.dismissTo('/');
    } else {
      close();
    }
  };

  const confirmDelete = (dictionary: NonNullable<typeof existing>) => {
    const contents =
      dictionary.wordCount === 0
        ? 'It has no words.'
        : `This also deletes the ${formatWordCount(dictionary.wordCount)} in it.`;
    Alert.alert(`Delete “${dictionary.name}”?`, `${contents} This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          remove(dictionary.id);
          close();
        },
      },
    ]);
  };

  return (
    <DialogScreen
      title={id === undefined ? 'New dictionary' : 'Edit dictionary'}
      closeLabel="Cancel"
      onClose={close}
      action={{ label: 'Save', onPress: save }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={dialogStyles.form}>
        <EntryField
          label="Name"
          language={detectLanguage(name) ?? 'english'}
          value={name}
          onChangeText={(value) => {
            setName(value);
            setError(undefined);
          }}
          error={error}
          autoFocus={id === undefined}
        />
        {existing &&
          (isLast ? (
            <ThemedText type="small" themeColor="textSecondary">
              This is your only dictionary, so it cannot be deleted.
            </ThemedText>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => confirmDelete(existing)}
              style={({ pressed }) => [dialogStyles.delete, pressed && dialogStyles.pressed]}>
              <ThemedText themeColor="danger" style={dialogStyles.label}>
                Delete dictionary
              </ThemedText>
            </Pressable>
          ))}
      </ScrollView>
    </DialogScreen>
  );
}
