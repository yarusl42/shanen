import { createContext, use, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

import { openAppDatabase, type OpenDatabase } from './client';
import { seedDefaultDictionary } from './seed';
import type { AppDatabase } from './types';

type DatabaseContextValue = {
  db: AppDatabase;
  /** How the restore ended that was finished when the database was opened. */
  restored: OpenDatabase['restored'];
  /** Closes the whole app down to its database and opens it again, which finishes a restore. */
  reopen: () => void;
};

const DatabaseContext = createContext<DatabaseContextValue | null>(null);

/** Opens the database, then renders its children. `onSettled` fires on success and on failure. */
export function DatabaseProvider({
  children,
  onSettled,
}: PropsWithChildren<{ onSettled: () => void }>) {
  const [current, setCurrent] = useState<OpenDatabase | null>(null);
  /** The database to close before opening it again. Nothing uses it any more by then. */
  const [closing, setClosing] = useState<OpenDatabase | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve(closing?.close())
      .then(openAppDatabase)
      .then((opened) => {
        seedDefaultDictionary(opened.db);
        if (active) setCurrent(opened);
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
  }, [onSettled, closing]);

  const value = useMemo(
    () =>
      current && {
        db: current.db,
        restored: current.restored,
        reopen() {
          setCurrent(null);
          setClosing(current);
        },
      },
    [current]
  );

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
  if (value === null) {
    if (closing === null) return null; // The splash screen is still visible.
    return (
      <ThemedView style={styles.error}>
        <ActivityIndicator size="large" />
        <ThemedText style={styles.opening}>Putting the restored data in place…</ThemedText>
      </ThemedView>
    );
  }

  return <DatabaseContext value={value}>{children}</DatabaseContext>;
}

export function useDatabaseControl(): DatabaseContextValue {
  const value = use(DatabaseContext);
  if (value === null) throw new Error('useDatabase must be used inside DatabaseProvider');
  return value;
}

export const useDatabase = (): AppDatabase => useDatabaseControl().db;

const styles = StyleSheet.create({
  error: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    gap: Spacing.two,
  },
  opening: {
    textAlign: 'center',
  },
  errorTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: 700,
  },
});
