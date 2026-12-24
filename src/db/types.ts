import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

/** Any synchronous Drizzle SQLite database: expo-sqlite in the app, better-sqlite3 in tests. */
export type AppDatabase = BaseSQLiteDatabase<'sync', unknown>;
