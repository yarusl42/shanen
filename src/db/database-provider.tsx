import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

import { openAppDatabase } from './client';
import { seedDefaultDictionary } from './seed';
import type { AppDatabase } from './types';

const DatabaseContext = createContext<AppDatabase | null>(null);

/** Opens the database, then renders its children. `onSettled` fires on success and on failure. */
export function DatabaseProvider({
  children,
  onSettled,
}: PropsWithChildren<{ onSettled: () => void }>) {
  const [db, setDb] = useState<AppDatabase | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    openAppDatabase()
      .then((opened) => {
        seedDefaultDictionary(opened);
        if (active) setDb(opened);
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
  if (db === null) return null; // The splash screen is still visible.

  return <DatabaseContext value={db}>{children}</DatabaseContext>;
}

export function useDatabase(): AppDatabase {
  const db = use(DatabaseContext);
  if (db === null) throw new Error('useDatabase must be used inside DatabaseProvider');
  return db;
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
