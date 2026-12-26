import { Directory, File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';

import { checkFileSize, decodeFile } from './format';

const MIME_TYPE = 'application/json';

/** Lets the user pick a file and returns its text, or null when they cancel. */
export async function pickDictionaryFile(): Promise<string | null> {
  // Any type: Android reports JSON files as text/plain or octet-stream depending on their source.
  const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
  return picked.canceled ? null : readDictionaryFile(picked.result.uri);
}

/** The text of a file, chosen here or opened from another app. */
export async function readDictionaryFile(uri: string): Promise<string> {
  const file = new File(uri);
  checkFileSize(file.size);
  const bytes = await file.bytes();
  checkFileSize(bytes.length); // Some providers do not report the size beforehand.
  return decodeFile(bytes);
}

/** Opens the share sheet with a temporary copy in the cache directory. */
export async function shareDictionaryFile(name: string, content: string) {
  const directory = new Directory(Paths.cache, 'export');
  if (directory.exists) await directory.delete(); // Copies left from earlier exports.
  directory.create({ intermediates: true });
  const file = new File(directory, name);
  file.create();
  await file.write(content);
  await shareAsync(file.uri, { mimeType: MIME_TYPE, dialogTitle: name });
}

/** Lets the user choose a folder and saves the file there. Returns false when they cancel. */
export async function saveDictionaryFile(name: string, content: string): Promise<boolean> {
  let directory: Directory;
  try {
    directory = await Directory.pickDirectoryAsync();
  } catch (error) {
    if (error instanceof Error && /cancel/i.test(error.message)) return false;
    throw error;
  }
  const file = directory.createFile(name, MIME_TYPE);
  await file.write(content);
  return true;
}
