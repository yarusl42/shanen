import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseAsync } from 'expo-sqlite';

import migrations from './migrations/migrations';
import { seedDefaultDictionary } from './seed';
import type { AppDatabase } from './types';

const DATABASE_NAME = 'learning.db';

/** Opens the local database, applies pending migrations and seeds the default dictionary. */
export async function openAppDatabase(): Promise<AppDatabase> {
  const sqlite = await openDatabaseAsync(DATABASE_NAME);
  await sqlite.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const db = drizzle(sqlite);
  await migrate(db, migrations);
  seedDefaultDictionary(db);
  return db;
}
