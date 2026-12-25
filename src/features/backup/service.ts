import { sql } from 'drizzle-orm';

import type { AppDatabase } from '@/db/types';

import { checkBeforeMigrating, checkContents, countContents, listFiles } from './contents';
import {
  BackupError,
  DATABASE,
  FORMAT,
  FORMAT_VERSION,
  parseManifest,
  type Manifest,
} from './manifest';
import type { NativeArchive } from './native';

/** The files of the app, for backups. Replaced by a fake in tests. */
export type BackupFiles = {
  /** By its name in the archive. Null when it does not exist. */
  find(name: string): { path: string; bytes: number } | null;
  /** An empty place for the copy of the database. Removes an earlier one. */
  prepareSnapshot(): string;
  removeSnapshot(): void;
  /** An empty folder for the contents of a backup. */
  prepareIncoming(): string;
  removeIncoming(): void;
  /** Opens the database in the incoming folder. */
  openIncoming<T>(
    work: (db: AppDatabase, bringUpToDate: () => Promise<void>, fresh: AppDatabase) => Promise<T>
  ): Promise<T>;
  /** From now on the restore is finished whenever the app starts. */
  markReady(): void;
};

export type BackupPlan = { bytes: number; mediaBytes: number };

const MESSAGES: Record<string, string> = {
  ERR_NOT_BACKUP: 'This file is not a backup of this app.',
  ERR_DAMAGED: 'This backup is damaged.',
  ERR_READ: 'This file cannot be opened.',
  ERR_NO_SPACE: 'There is not enough free storage.',
  ERR_WRITE: 'The files could not be written. Check that there is enough free storage.',
  ERR_CHANGED: 'Something changed while the backup was made. Try again.',
};

/** What to tell the user. */
export function explain(error: unknown): string {
  if (error instanceof BackupError) return error.message;
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  return MESSAGES[code] ?? 'Something went wrong.';
}

export type BackupService = ReturnType<typeof createBackupService>;

export function createBackupService({
  db,
  native,
  files,
  appVersion,
  knownMigrations,
  now = Date.now,
}: {
  db: AppDatabase;
  native: NativeArchive;
  files: BackupFiles;
  appVersion: string;
  knownMigrations: number[];
  now?: () => number;
}) {
  async function withProgress<T>(
    signal: AbortSignal,
    onProgress: (value: number) => void,
    work: () => Promise<T>
  ): Promise<T> {
    const subscription = native.addListener('onArchiveProgress', ({ progress }) => {
      if (!signal.aborted) onProgress(progress);
    });
    const cancel = () => native.cancel();
    signal.addEventListener('abort', cancel);
    try {
      return await work();
    } finally {
      subscription.remove();
      signal.removeEventListener('abort', cancel);
    }
  }

  return {
    /** How large a backup would be, roughly. */
    measure(): BackupPlan {
      const size = (names: string[]) =>
        names.reduce((sum, name) => sum + (files.find(name)?.bytes ?? 0), 0);
      const { files: names, media } = listFiles(db);
      // Not the size of its file: the latest changes are in another one.
      const [{ database }] = db.all<{ database: number }>(
        sql`SELECT page_count * page_size AS database FROM pragma_page_count, pragma_page_size`
      );
      return { bytes: database + size(names), mediaBytes: size(media) };
    },

    /**
     * Writes everything the user has made or imported to one file. False when cancelled; what was
     * written until then is worthless. Never includes models or the key for speech, which are not
     * in the database and not in these folders.
     */
    async create(
      target: string,
      { includeMedia }: { includeMedia: boolean },
      signal: AbortSignal,
      onProgress: (value: number) => void
    ): Promise<boolean> {
      const snapshot = files.prepareSnapshot();
      try {
        // A consistent copy, whatever is written meanwhile.
        db.run(sql`VACUUM INTO ${snapshot}`);
        const { files: names, media } = listFiles(db);
        const wanted = includeMedia ? [...names, ...media] : names;
        const missing: string[] = [];
        const list = [{ name: DATABASE, path: snapshot }];
        for (const name of wanted) {
          const found = files.find(name);
          if (found) list.push({ name, path: found.path });
          else missing.push(name);
        }
        const manifest: Omit<Manifest, 'files'> = {
          format: FORMAT,
          version: FORMAT_VERSION,
          appVersion,
          createdAt: now(),
          counts: countContents(db),
          includesMedia: includeMedia,
          missing,
        };
        if (signal.aborted) return false;
        return await withProgress(signal, onProgress, () =>
          native.write(target, JSON.stringify(manifest), list)
        );
      } finally {
        files.removeSnapshot();
      }
    },

    /** What is in a backup. Nothing is copied or changed. */
    inspect: async (source: string): Promise<Manifest> => parseManifest(await native.readManifest(source)),

    /**
     * Copies a backup next to the present data and checks all of it. Only when nothing is wrong it
     * is marked to replace the present data, which happens when the database is opened next. Until
     * then, and after any error, nothing has changed. False when cancelled.
     */
    async prepareRestore(
      source: string,
      manifest: Manifest,
      signal: AbortSignal,
      onProgress: (value: number) => void
    ): Promise<boolean> {
      const directory = files.prepareIncoming();
      let ready = false;
      try {
        const complete = await withProgress(signal, onProgress, () =>
          native.extract(source, directory, manifest.files)
        );
        if (!complete || signal.aborted) return false;
        try {
          await files.openIncoming(async (incoming, bringUpToDate, fresh) => {
            checkBeforeMigrating(incoming, knownMigrations);
            await bringUpToDate();
            checkContents(incoming, fresh, manifest);
          });
        } catch (error) {
          if (error instanceof BackupError) throw error;
          console.warn('The database of the backup cannot be used', error);
          throw new BackupError('The data in this backup is damaged.');
        }
        if (signal.aborted) return false;
        files.markReady();
        ready = true;
        return true;
      } finally {
        if (!ready) files.removeIncoming();
      }
    },
  };
}
