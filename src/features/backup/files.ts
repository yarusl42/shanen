import { Directory, File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';

import { DATABASE_NAME, withDatabaseFile } from '@/db/client';
import { INCOMING, markReady, RESTORE } from '@/db/swap';
import { swapFiles, toPath } from '@/db/swap-files';

import { nativePdf } from '@/features/reader/pdf/native';

import type { BackupFiles } from './service';

const MIME_TYPE = 'application/zip';

const pathOf = (file: File) => decodeURI(file.uri.replace(/^file:\/\//, ''));
const snapshot = () => new File(Paths.cache, 'backup.db');

export const backupFiles: BackupFiles = {
  find(name) {
    const file = new File(Paths.document, ...name.split('/').slice(1)); // Without `files`.
    return file.exists ? { path: pathOf(file), bytes: file.size ?? 0 } : null;
  },
  prepareSnapshot() {
    this.removeSnapshot();
    return pathOf(snapshot());
  },
  removeSnapshot() {
    const file = snapshot();
    if (file.exists) file.delete();
  },
  prepareIncoming() {
    this.removeIncoming();
    swapFiles.makeDirectory(INCOMING);
    return toPath(INCOMING);
  },
  removeIncoming: () => swapFiles.remove(RESTORE),
  openIncoming: (work) => withDatabaseFile(toPath(`${INCOMING}/db`), DATABASE_NAME, work),
  markReady: () => markReady(swapFiles),
};

/** Where to write a backup, and what to do with it afterwards. */
export type Target = { uri: string; name: string; finish: () => Promise<void>; discard: () => void };

/** A new file in a folder the user chooses. Null when they cancel. */
export async function chooseFolder(name: string): Promise<Target | null> {
  let directory: Directory;
  try {
    directory = await Directory.pickDirectoryAsync();
  } catch (error) {
    if (error instanceof Error && /cancel/i.test(error.message)) return null;
    throw error;
  }
  const file = directory.createFile(name, MIME_TYPE);
  return {
    uri: file.uri,
    name,
    finish: async () => {},
    discard: () => file.delete(),
  };
}

/** A temporary file for the share sheet. The next one replaces it, since sharing goes on for a while. */
export function makeShared(name: string): Target {
  const directory = new Directory(Paths.cache, 'backup');
  if (directory.exists) directory.delete();
  directory.create({ intermediates: true });
  const file = new File(directory, name);
  file.create();
  return {
    uri: file.uri,
    name,
    finish: () => shareAsync(file.uri, { mimeType: MIME_TYPE, dialogTitle: name }),
    discard: () => directory.delete(),
  };
}

/** Removes what was shared earlier. It takes as much storage as everything else in the app. */
export function removeShared() {
  const directory = new Directory(Paths.cache, 'backup');
  if (directory.exists) directory.delete();
}

/** Lets the user choose a backup. Null when they cancel. */
export async function pickBackup(): Promise<{ uri: string; name: string } | null> {
  // Any type: some apps report ZIP files as octet-stream.
  const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
  if (picked.canceled) return null;
  return describeBackup(picked.result.uri);
}

/** A file, chosen here or opened from another app. */
export async function describeBackup(uri: string): Promise<{ uri: string; name: string }> {
  return { uri, name: (await nativePdf?.getFileName(uri)) ?? new File(uri).name };
}

export const freeSpace = () => Paths.availableDiskSpace;
