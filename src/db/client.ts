import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseAsync } from 'expo-sqlite';

import migrations from './migrations/migrations';
import type { AppDatabase } from './types';

export const DATABASE_NAME = 'learning.db';

/** Opens the local database, and applies pending migrations. */
export async function openAppDatabase(): Promise<AppDatabase> {
  const sqlite = await openDatabaseAsync(DATABASE_NAME, { enableChangeListener: true });
  await sqlite.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const db = drizzle(sqlite);
  await migrate(db, migrations);
  return db;
}
