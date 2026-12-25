import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseAsync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import migrations from './migrations/migrations';
import { exchange, finish, getRestoreState, undo } from './swap';
import { swapFiles } from './swap-files';
import type { AppDatabase } from './types';

export const DATABASE_NAME = 'learning.db';

/** When each migration was made, which is how the database remembers them. */
export const MIGRATION_TIMES = migrations.journal.entries.map(({ when }) => when);

export type OpenDatabase = {
  db: AppDatabase;
  close: () => Promise<void>;
  /** Whether a restored backup was put in place just now, or could not be used. */
  restored: 'yes' | 'failed' | null;
};

async function open(): Promise<{ db: AppDatabase; sqlite: SQLiteDatabase }> {
  const sqlite = await openDatabaseAsync(DATABASE_NAME, { enableChangeListener: true });
  try {
    await sqlite.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    const db = drizzle(sqlite);
    await migrate(db, migrations);
    return { db, sqlite };
  } catch (error) {
    await sqlite.closeAsync().catch(() => {});
    throw error;
  }
}

/**
 * Opens the local database, and applies pending migrations. Finishes a restore first, also one that
 * was interrupted. If the restored data does not open, the earlier data comes back.
 */
export async function openAppDatabase(): Promise<OpenDatabase> {
  let restored: OpenDatabase['restored'] = null;
  const state = getRestoreState(swapFiles);
  if (state === 'undoing') undo(swapFiles);
  if (state === 'none') {
    try {
      finish(swapFiles); // The app was closed while a backup was being copied.
    } catch (error) {
      console.warn('Could not remove an unfinished restore', error);
    }
  }
  if (state === 'pending') {
    try {
      exchange(swapFiles);
      const { db, sqlite } = await open();
      finish(swapFiles);
      return { db, close: () => sqlite.closeAsync(), restored: 'yes' };
    } catch (error) {
      console.error('Could not use the restored data', error);
      undo(swapFiles);
      restored = 'failed';
    }
  }
  const { db, sqlite } = await open();
  return { db, close: () => sqlite.closeAsync(), restored };
}

/** Opens another database file, such as one from a backup, for as long as `work` takes. */
export async function withDatabaseFile<T>(
  directory: string,
  name: string,
  work: (db: AppDatabase, bringUpToDate: () => Promise<void>, fresh: AppDatabase) => Promise<T>
): Promise<T> {
  const sqlite = openDatabaseSync(name, { useNewConnection: true }, directory);
  const memory = openDatabaseSync(':memory:', { useNewConnection: true });
  try {
    const db = drizzle(sqlite);
    const fresh = drizzle(memory);
    await migrate(fresh, migrations);
    return await work(db, () => migrate(db, migrations), fresh);
  } finally {
    memory.closeSync();
    sqlite.closeSync();
  }
}
