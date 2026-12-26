import { Directory, File, Paths } from 'expo-file-system';

import type { DocumentFormat } from './model';
import { isMarkdownName } from './markdown';
import { nativePdf } from './pdf/native';

/** Not the cache directory, which the system may empty. One folder per document, named by its id. */
const getRoot = () => new Directory(Paths.document, 'reader');
const getFolder = (id: string) => new Directory(getRoot(), id);
const getOriginal = (id: string) => new File(getFolder(id), 'original');

export type PickedFile = { name: string; size: number; saveAs: (id: string) => Promise<void> };

/** Lets the user choose a file. Null when they cancel. The chosen file is only ever read. */
export async function pickDocument(): Promise<PickedFile | null> {
  // Any type: many apps report EPUB and even text files as octet-stream.
  const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
  if (picked.canceled) return null;
  return openDocument(picked.result.uri);
}

/** A file on this phone, chosen here or opened from another app. */
export async function openDocument(uri: string): Promise<PickedFile> {
  const source = new File(uri);
  return {
    name: (await nativePdf?.getFileName(source.uri)) ?? source.name,
    size: source.size ?? 0,
    async saveAs(id) {
      const folder = getFolder(id);
      folder.create({ intermediates: true });
      await source.copy(getOriginal(id));
    },
  };
}

export const originalSize = (id: string) => getOriginal(id).size ?? 0;
export const readOriginal = (id: string) => getOriginal(id).bytes();

/** The path for native code, which does not take a file:// address. */
export const originalPath = (id: string) => decodeURI(getOriginal(id).uri.replace(/^file:\/\//, ''));

/** By content, since names and reported types are unreliable. Only Markdown looks like any text. */
export function detectFormat(id: string, name: string): DocumentFormat {
  const handle = getOriginal(id).open();
  try {
    const start = String.fromCharCode(...handle.readBytesSync(1024));
    if (start.startsWith('PK')) return 'epub';
    if (start.includes('%PDF-')) return 'pdf';
    return isMarkdownName(name) ? 'md' : 'txt';
  } finally {
    handle.close();
  }
}

export async function saveAssets(id: string, assets: Map<string, Uint8Array>) {
  for (const [name, bytes] of assets) {
    const file = new File(getFolder(id), name);
    file.create();
    await file.write(bytes);
  }
}

const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

/** A picture as a data URI, so the page needs no access to files. Undefined when it is gone. */
export function readImage(id: string, name: string): string | undefined {
  const type = IMAGE_TYPES[name.split('.').pop() ?? ''];
  const file = new File(getFolder(id), name);
  if (!type || !file.exists) return undefined;
  return `data:${type};base64,${file.base64Sync()}`;
}

export function removeFolder(id: string) {
  const folder = getFolder(id);
  if (folder.exists) folder.delete();
}

/**
 * Removes the files of imports that never finished, and of documents deleted along with their
 * dictionary.
 */
export function removeOrphans(ids: string[]) {
  const root = getRoot();
  if (!root.exists) return;
  for (const entry of root.list()) {
    if (!ids.includes(entry.name)) entry.delete();
  }
}

/** For pictures of pages, which can be made again. */
export function previewFile(name: string): { uri: string; path: string } {
  const folder = new Directory(Paths.cache, 'reader');
  folder.create({ intermediates: true, idempotent: true });
  const { uri } = new File(folder, name);
  return { uri, path: decodeURI(uri.replace(/^file:\/\//, '')) };
}
