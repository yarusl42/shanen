/** The list at the start of a backup. It says what is in it, and is checked before anything else. */
export const FORMAT = 'learning-app-backup';
/** Raise it when older versions of the app could not restore the archive any more. */
export const FORMAT_VERSION = 1;
export const DATABASE = 'db/learning.db';

export type BackupCounts = {
  dictionaries: number;
  words: number;
  sessions: number;
  documents: number;
  media: number;
  recordings: number;
};

export type ArchivedFile = { name: string; bytes: number; sha256: string };

export type Manifest = {
  format: typeof FORMAT;
  version: number;
  appVersion: string;
  /** UTC epoch milliseconds. */
  createdAt: number;
  counts: BackupCounts;
  /** False when the user left the videos and recordings out. Their transcripts are there. */
  includesMedia: boolean;
  /** Files that were already gone when the backup was made. */
  missing: string[];
  files: ArchivedFile[];
};

/** A problem with a backup. The message is shown to the user. */
export class BackupError extends Error {}

const ID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
/** Without a slash, and never only dots. */
const NAME = '[A-Za-z0-9][A-Za-z0-9_-]{0,80}(?:\\.[A-Za-z0-9]{1,8})?';
const ALLOWED = new RegExp(`^(?:db/learning\\.db|files/(?:reader|media)/${ID}/${NAME}|files/speech/${NAME})$`);

/** Only names the app itself gives to files. So nothing can end up outside of its folders. */
export const isAllowedName = (name: string) => ALLOWED.test(name);
export const isId = (value: string) => new RegExp(`^${ID}$`).test(value);
export const isFileName = (value: string) => new RegExp(`^${NAME}$`).test(value);

const DAMAGED = 'This backup is damaged.';
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** Checks the list completely. Throws a BackupError. */
export function parseManifest(json: string): Manifest {
  let value: Partial<Record<keyof Manifest, unknown>>;
  try {
    value = JSON.parse(json);
  } catch {
    throw new BackupError(DAMAGED);
  }
  if (typeof value !== 'object' || value === null || value.format !== FORMAT) {
    throw new BackupError('This file is not a backup of this app.');
  }
  if (!isCount(value.version) || value.version < 1) throw new BackupError(DAMAGED);
  if (value.version > FORMAT_VERSION) {
    throw new BackupError('This backup was made by a newer version of the app. Update the app first.');
  }
  const { appVersion, createdAt, includesMedia, missing, files } = value;
  const counts = value.counts as Partial<BackupCounts> | null | undefined;
  const names: (keyof BackupCounts)[] = ['dictionaries', 'words', 'sessions', 'documents', 'media', 'recordings'];
  if (
    typeof appVersion !== 'string' ||
    !isCount(createdAt) ||
    typeof includesMedia !== 'boolean' ||
    typeof counts !== 'object' ||
    counts === null ||
    !names.every((name) => isCount(counts[name])) ||
    !Array.isArray(missing) ||
    !missing.every((name) => typeof name === 'string' && isAllowedName(name)) ||
    !Array.isArray(files)
  ) {
    throw new BackupError(DAMAGED);
  }
  const seen = new Set<string>();
  for (const file of files as Partial<ArchivedFile>[]) {
    if (
      typeof file !== 'object' ||
      file === null ||
      typeof file.name !== 'string' ||
      !isAllowedName(file.name) ||
      seen.has(file.name) ||
      !isCount(file.bytes) ||
      typeof file.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(file.sha256)
    ) {
      throw new BackupError(DAMAGED);
    }
    seen.add(file.name);
  }
  if (!seen.has(DATABASE)) throw new BackupError(DAMAGED);
  return {
    format: FORMAT,
    version: value.version,
    appVersion: appVersion.slice(0, 40),
    createdAt,
    counts: counts as BackupCounts,
    includesMedia,
    missing: missing as string[],
    files: files as ArchivedFile[],
  };
}

export const totalBytes = ({ files }: Pick<Manifest, 'files'>) =>
  files.reduce((sum, { bytes }) => sum + bytes, 0);

export function backupFileName(now: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `learning-app-backup-${day}-${two(now.getHours())}${two(now.getMinutes())}.zip`;
}
