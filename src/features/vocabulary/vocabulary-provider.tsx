import { randomUUID } from 'expo-crypto';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { openAppDatabase } from '@/db/client';
import { DEFAULT_DICTIONARY_ID } from '@/db/seed';

import { createVocabularyRepository, type VocabularyRepository } from './repository';

type VocabularyContextValue = {
  repository: VocabularyRepository;
  /** Shared so that saving a new entry can clear a search that would hide it. */
  query: string;
  setQuery: (query: string) => void;
};

const VocabularyContext = createContext<VocabularyContextValue | null>(null);

/** Opens the database, then renders its children. `onSettled` fires on success and on failure. */
export function VocabularyProvider({
  children,
  onSettled,
}: PropsWithChildren<{ onSettled: () => void }>) {
  const [repository, setRepository] = useState<VocabularyRepository | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    openAppDatabase()
      .then((db) => {
        if (!active) return;
        setRepository(createVocabularyRepository(db, DEFAULT_DICTIONARY_ID, { newId: randomUUID }));
      })
      .catch((reason: unknown) => {
        console.error('Could not open the database', reason);
        if (active) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (active) onSettled();
      });
    return () => {
      active = false;
    };
  }, [onSettled]);

  if (error !== null) {
    return (
      <ThemedView style={styles.error}>
        <ThemedText style={styles.errorTitle}>Could not open your vocabulary</ThemedText>
        <ThemedText themeColor="textSecondary">
          Your saved words were not changed. Close the app and open it again.
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" selectable>
          {error}
        </ThemedText>
      </ThemedView>
    );
  }
  if (repository === null) return null; // The splash screen is still visible.

  return <VocabularyContext value={{ repository, query, setQuery }}>{children}</VocabularyContext>;
}

export function useVocabulary(): VocabularyContextValue {
  const value = use(VocabularyContext);
  if (value === null) throw new Error('useVocabulary must be used inside VocabularyProvider');
  return value;
}

const styles = StyleSheet.create({
  error: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    gap: Spacing.two,
  },
  errorTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: 700,
  },
});
