import { count, isNotNull, isNull, sql } from 'drizzle-orm';

import {
  audioAsset,
  dictionary,
  media,
  readerBlock,
  readerDocument,
  trainingSession,
  vocabulary,
} from '@/db/schema';
import type { AppDatabase } from '@/db/types';

import { BackupError, isFileName, isId, type BackupCounts, type Manifest } from './manifest';

export function countContents(db: AppDatabase): BackupCounts {
  const [{ dictionaries }] = db.select({ dictionaries: count() }).from(dictionary).all();
  const [{ words }] = db.select({ words: count() }).from(vocabulary).all();
  const [{ sessions }] = db.select({ sessions: count() }).from(trainingSession).all();
  const [{ documents }] = db.select({ documents: count() }).from(readerDocument).all();
  const [{ items }] = db.select({ items: count() }).from(media).all();
  const [{ recordings }] = db.select({ recordings: count() }).from(audioAsset).all();
  return { dictionaries, words, sessions, documents, media: items, recordings };
}

/** The names, in the archive, of all files that belong to something in the database. */
export function listFiles(db: AppDatabase): { files: string[]; media: string[] } {
  const originals = db.select({ id: readerDocument.id }).from(readerDocument).all();
  const images = db
    .selectDistinct({ id: readerBlock.documentId, asset: readerBlock.asset })
    .from(readerBlock)
    .where(isNotNull(readerBlock.asset))
    .all();
  const recordings = db.select({ name: audioAsset.fileName }).from(audioAsset).all();
  const thumbnails = db
    .select({ id: media.id, name: media.thumbnail })
    .from(media)
    .where(isNotNull(media.thumbnail))
    .all();
  return {
    files: [
      ...originals.map(({ id }) => `files/reader/${id}/original`),
      ...images.map(({ id, asset }) => `files/reader/${id}/${asset}`),
      ...recordings.map(({ name }) => `files/speech/${name}`),
      ...thumbnails.map(({ id, name }) => `files/media/${id}/${name}`),
    ],
    // Only those from before version 0010 are copies. The others stay where they are.
    media: db
      .select({ id: media.id })
      .from(media)
      .where(isNull(media.address))
      .all()
      .map(({ id }) => `files/media/${id}/original`),
  };
}

type SchemaItem = { type: string; name: string; sql: string | null };

const readSchema = (db: AppDatabase) =>
  db
    .all<SchemaItem>(sql`SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY type, name`)
    .map(({ type, name, sql: text }) => `${type} ${name} ${(text ?? '').replace(/\s+/g, ' ')}`);

const DAMAGED = 'The data in this backup is damaged.';

/** Before the first statement that writes: rules in a foreign database could change its effect. */
export function checkBeforeMigrating(db: AppDatabase, knownMigrations: number[]) {
  const check = db.all<Record<string, unknown>>(sql`PRAGMA integrity_check`);
  if (check.length !== 1 || Object.values(check[0])[0] !== 'ok') throw new BackupError(DAMAGED);
  const foreign = db.all(sql`SELECT name FROM sqlite_master WHERE type NOT IN ('table', 'index') OR sql LIKE 'CREATE VIRTUAL%'`);
  if (foreign.length > 0) throw new BackupError(DAMAGED);
  let applied: { created_at: number }[];
  try {
    applied = db.all(sql`SELECT created_at FROM __drizzle_migrations ORDER BY created_at`);
  } catch {
    throw new BackupError(DAMAGED);
  }
  const times = applied.map((row) => Number(row.created_at));
  if (times.length === 0) throw new BackupError(DAMAGED);
  if (times.length > knownMigrations.length || times.some((time, index) => time !== knownMigrations[index])) {
    throw new BackupError('This backup was made by a newer version of the app. Update the app first.');
  }
}

/** After migrating: the database must be exactly what this version of the app expects. */
export function checkContents(db: AppDatabase, fresh: AppDatabase, manifest: Manifest) {
  if (readSchema(db).join('\n') !== readSchema(fresh).join('\n')) throw new BackupError(DAMAGED);
  if (db.all(sql`PRAGMA foreign_key_check`).length > 0) throw new BackupError(DAMAGED);

  const counts = countContents(db);
  for (const [name, value] of Object.entries(counts)) {
    if (manifest.counts[name as keyof BackupCounts] !== value) throw new BackupError(DAMAGED);
  }

  // These names become paths later, also when something is deleted.
  const ids = [
    ...db.select({ id: readerDocument.id }).from(readerDocument).all(),
    ...db.select({ id: media.id }).from(media).all(),
  ];
  const names = [
    ...db.select({ name: audioAsset.fileName }).from(audioAsset).all(),
    ...db.select({ name: media.thumbnail }).from(media).where(isNotNull(media.thumbnail)).all(),
    ...db.selectDistinct({ name: readerBlock.asset }).from(readerBlock).where(isNotNull(readerBlock.asset)).all(),
  ];
  if (!ids.every(({ id }) => isId(id)) || !names.every(({ name }) => isFileName(name ?? ''))) {
    throw new BackupError(DAMAGED);
  }

  const available = new Set([...manifest.files.map(({ name }) => name), ...manifest.missing]);
  const { files, media: recordings } = listFiles(db);
  const needed = manifest.includesMedia ? [...files, ...recordings] : files;
  if (!needed.every((name) => available.has(name))) throw new BackupError('Files are missing from this backup.');
}
