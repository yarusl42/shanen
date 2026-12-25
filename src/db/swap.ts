/** Works on paths relative to the folder for the data of the app. */
export type SwapFiles = {
  exists(path: string): boolean;
  /** At once or not at all, also when the phone is switched off. */
  rename(from: string, to: string): void;
  remove(path: string): void;
  makeDirectory(path: string): void;
  writeMarker(path: string): void;
};

/**
 * Everything of a restore happens in this folder:
 * - `incoming` holds the checked contents of the backup,
 * - `previous` receives what is replaced,
 * - `ready` says that the exchange may begin. Until then nothing of the app has changed.
 * - `undo` says that the exchange has to be taken back.
 */
export const RESTORE = 'restore';
export const INCOMING = `${RESTORE}/incoming`;
const PREVIOUS = `${RESTORE}/previous`;
const READY = `${RESTORE}/ready`;
const UNDO = `${RESTORE}/undo`;

const LIVE_DATABASE = 'SQLite/learning.db';
const NEW_DATABASE = `${INCOMING}/db/learning.db`;
const OLD_DATABASE = `${PREVIOUS}/learning.db`;
/** Belong to the database next to them, and to no other. */
const COMPANIONS = ['-wal', '-shm'];
const FOLDERS = ['reader', 'speech', 'media'];

export type RestoreState = 'none' | 'pending' | 'undoing';

export function getRestoreState(files: SwapFiles): RestoreState {
  if (files.exists(UNDO)) return 'undoing';
  return files.exists(READY) ? 'pending' : 'none';
}

/** Call it when `incoming` is complete and checked. From here on the restore will be finished. */
export function markReady(files: SwapFiles) {
  files.makeDirectory(PREVIOUS);
  // An empty folder replaces one with files, so that every step can tell whether it is done.
  for (const folder of FOLDERS) {
    if (!files.exists(`${INCOMING}/files/${folder}`)) files.makeDirectory(`${INCOMING}/files/${folder}`);
  }
  files.writeMarker(READY);
}

/**
 * Puts the new data in the place of the old. The database must be closed. It can be interrupted at
 * any point and called again: what has left `incoming` is done.
 */
export function exchange(files: SwapFiles) {
  if (files.exists(NEW_DATABASE)) {
    for (const suffix of COMPANIONS) {
      if (files.exists(LIVE_DATABASE + suffix)) files.rename(LIVE_DATABASE + suffix, OLD_DATABASE + suffix);
    }
    if (files.exists(LIVE_DATABASE)) files.rename(LIVE_DATABASE, OLD_DATABASE);
    files.rename(NEW_DATABASE, LIVE_DATABASE);
  }
  for (const folder of FOLDERS) {
    const incoming = `${INCOMING}/files/${folder}`;
    if (!files.exists(incoming)) continue;
    if (files.exists(folder)) files.rename(folder, `${PREVIOUS}/${folder}`);
    files.rename(incoming, folder);
  }
}

/** The new data works: forgets the old. Without a restore that is ready, removes what is left of one. */
export function finish(files: SwapFiles) {
  if (files.exists(READY)) files.remove(READY);
  if (files.exists(RESTORE)) files.remove(RESTORE);
}

/** Puts the old data back. Like `exchange` it can be interrupted and called again. */
export function undo(files: SwapFiles) {
  if (!files.exists(UNDO)) files.writeMarker(UNDO);
  if (files.exists(OLD_DATABASE)) {
    if (files.exists(LIVE_DATABASE)) {
      for (const suffix of COMPANIONS) {
        if (files.exists(LIVE_DATABASE + suffix)) files.remove(LIVE_DATABASE + suffix);
      }
      files.remove(LIVE_DATABASE);
    }
    for (const suffix of COMPANIONS) {
      if (files.exists(OLD_DATABASE + suffix)) files.rename(OLD_DATABASE + suffix, LIVE_DATABASE + suffix);
    }
    files.rename(OLD_DATABASE, LIVE_DATABASE);
  }
  for (const folder of FOLDERS) {
    const previous = `${PREVIOUS}/${folder}`;
    if (!files.exists(previous)) continue;
    if (files.exists(folder)) files.remove(folder);
    files.rename(previous, folder);
  }
  // In this order: without the marker, whatever is left in the folder is only rubbish.
  if (files.exists(READY)) files.remove(READY);
  files.remove(UNDO);
  files.remove(RESTORE);
}
