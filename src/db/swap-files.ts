import { Directory, File, Paths } from 'expo-file-system';

import { nativeArchive } from '@/features/backup/native';

import type { SwapFiles } from './swap';

const toUri = (path: string) => `${Paths.document.uri.replace(/\/$/, '')}/${path}`;
/** For native code, which does not take a file:// address. */
export const toPath = (path: string) => decodeURI(toUri(path).replace(/^file:\/\//, ''));

const find = (path: string) => {
  const file = new File(toUri(path));
  if (file.exists) return file;
  const directory = new Directory(toUri(path));
  return directory.exists ? directory : null;
};

/** The folder with the data of the app. */
export const swapFiles: SwapFiles = {
  exists: (path) => find(path) !== null,
  rename(from, to) {
    if (!nativeArchive) throw new Error('The backup module is missing');
    nativeArchive.rename(toPath(from), toPath(to));
  },
  remove: (path) => find(path)?.delete(),
  makeDirectory: (path) => new Directory(toUri(path)).create({ intermediates: true, idempotent: true }),
  writeMarker: (path) => new File(toUri(path)).create({ intermediates: true, overwrite: true }),
};
