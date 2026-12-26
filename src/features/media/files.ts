import { Directory, File, Paths } from 'expo-file-system';
import { getContentUriAsync } from 'expo-file-system/legacy';

import { nativePdf } from '@/features/reader/pdf/native';

import { nativeMedia } from './native';
import { MAX_SUBTITLE_BYTES } from './subtitles';

/** Not the cache directory, which the system may empty. One folder per file, named by its id. */
const getRoot = () => new Directory(Paths.document, 'media');
const getFolder = (id: string) => new Directory(getRoot(), id);
/** Earlier versions of the app copied videos. New ones stay where they are. */
const getOriginal = (id: string) => new File(getFolder(id), 'original');

const toPath = (file: File) => decodeURI(file.uri.replace(/^file:\/\//, ''));

/** `address` can be read later too, until the file is deleted or moved. */
export type PickedMedia = { name: string; size: number; address: string };

/** Lets the user choose a file. Null when they cancel. It is only ever read, and never copied. */
export async function pickMedia(): Promise<PickedMedia | null> {
  const picked = await File.pickFileAsync({ mimeTypes: ['video/*', 'audio/*', 'application/ogg'] });
  if (picked.canceled) return null;
  const source = picked.result;
  return {
    name: (await nativePdf?.getFileName(source.uri)) ?? source.name,
    size: source.size ?? 0,
    address: source.uri,
  };
}

/** Lets the user choose a file of subtitles, and reads it. Null when they cancel. */
export async function pickSubtitles(): Promise<Uint8Array | null> {
  // Any type: hardly any app knows what an SRT file is.
  const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
  if (picked.canceled) return null;
  const handle = picked.result.open();
  try {
    // One byte too many tells that it is too large, without reading all of it.
    return handle.readBytesSync(Math.min(handle.size ?? Infinity, MAX_SUBTITLE_BYTES + 1));
  } finally {
    handle.close();
  }
}

/** The path of a copy from an earlier version of the app, or null. */
export const copyOf = (id: string) => (getOriginal(id).exists ? toPath(getOriginal(id)) : null);

/** An address with which another app can read that copy, or null. */
export const shareCopy = async (id: string) =>
  getOriginal(id).exists ? getContentUriAsync(getOriginal(id).uri) : null;

const THUMBNAIL = 'thumbnail.jpg';
const MAX_THUMBNAIL = 5_000_000;
export const thumbnailUri = (id: string, name: string) => new File(getFolder(id), name).uri;

/** Saves the picture of a video. Returns its name, or null: a video can do without. */
export async function saveThumbnail(
  id: string,
  from: { video: string } | { image: string }
): Promise<string | null> {
  const file = new File(getFolder(id), THUMBNAIL);
  try {
    getFolder(id).create({ intermediates: true, idempotent: true });
    if ('video' in from) await nativeMedia?.saveThumbnail(from.video, toPath(file));
    else await File.downloadFileAsync(from.image, file, { idempotent: true });
    if (file.exists && file.size > 0 && file.size <= MAX_THUMBNAIL) return THUMBNAIL;
  } catch (error) {
    console.warn('Could not save a thumbnail', error);
  }
  if (file.exists) file.delete();
  return null;
}

export function removeFolder(id: string) {
  const folder = getFolder(id);
  if (folder.exists) folder.delete();
}

/** Removes thumbnails and copies that no longer belong to anything. Files outside the app are never touched. */
export function removeOrphans(ids: string[]) {
  const root = getRoot();
  if (root.exists) {
    for (const entry of root.list()) {
      if (!ids.includes(entry.name)) entry.delete();
    }
  }
}
