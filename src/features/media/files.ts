import { Directory, File, Paths } from 'expo-file-system';

import { nativePdf } from '@/features/reader/pdf/native';

/** Not the cache directory, which the system may empty. One folder per file, named by its id. */
const getRoot = () => new Directory(Paths.document, 'media');
const getFolder = (id: string) => new Directory(getRoot(), id);
/** Without an extension: the content says what it is. */
const getOriginal = (id: string) => new File(getFolder(id), 'original');

const toPath = (file: File) => decodeURI(file.uri.replace(/^file:\/\//, ''));

export type PickedMedia = { name: string; size: number; saveAs: (id: string) => Promise<void> };

/** Lets the user choose a file. Null when they cancel. The chosen file is only ever read. */
export async function pickMedia(): Promise<PickedMedia | null> {
  const picked = await File.pickFileAsync({ mimeTypes: ['video/*', 'audio/*', 'application/ogg'] });
  if (picked.canceled) return null;
  const source = picked.result;
  return {
    name: (await nativePdf?.getFileName(source.uri)) ?? source.name,
    size: source.size ?? 0,
    async saveAs(id) {
      getFolder(id).create({ intermediates: true });
      await source.copy(getOriginal(id));
    },
  };
}

export const freeSpace = () => Paths.availableDiskSpace;
export const mediaSize = (id: string) => getOriginal(id).size ?? 0;
export const mediaExists = (id: string) => getOriginal(id).exists;
export const mediaUri = (id: string) => getOriginal(id).uri;
export const mediaPath = (id: string) => toPath(getOriginal(id));

export function removeFolder(id: string) {
  const folder = getFolder(id);
  if (folder.exists) folder.delete();
}

/** Removes copies that no longer belong to anything. Files outside the app are never touched. */
export function removeOrphans(ids: string[]) {
  const root = getRoot();
  if (root.exists) {
    for (const entry of root.list()) {
      if (!ids.includes(entry.name)) entry.delete();
    }
  }
  const sound = soundFile();
  if (sound.exists) sound.delete();
}

/** The decoded sound of the file being transcribed. It can be made again, so it is not kept. */
const soundFile = () => new File(Paths.cache, 'transcription.pcm');

export const sound = {
  path: () => toPath(soundFile()),
  /** Reads samples from one time to another. Never the whole file, which can be very large. */
  read(startMs: number, endMs: number): ArrayBuffer {
    const handle = soundFile().open();
    try {
      const from = Math.floor(startMs * 16) * 2;
      handle.offset = from;
      const bytes = handle.readBytesSync(Math.floor(endMs * 16) * 2 - from);
      return bytes.buffer.byteLength === bytes.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : (bytes.slice().buffer as ArrayBuffer);
    } finally {
      handle.close();
    }
  },
  remove() {
    const file = soundFile();
    if (file.exists) file.delete();
  },
};
