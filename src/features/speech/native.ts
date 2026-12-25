import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import * as SecureStore from 'expo-secure-store';

import type { AppDatabase } from '@/db/types';

import { synthesize } from './google';
import { canOpen } from './player';
import { createSpeechService, type AudioStorage, type KeyStore } from './service';

/** Not the cache directory, which the system may empty. */
const getDirectory = () => new Directory(Paths.document, 'speech');

const storage: AudioStorage = {
  async save(fileName, base64) {
    const directory = getDirectory();
    directory.create({ intermediates: true, idempotent: true });
    const partial = new File(directory, `${fileName}.part`);
    try {
      partial.create({ overwrite: true });
      await partial.write(base64, { encoding: 'base64' });
      if (!(await canOpen(partial.uri))) throw new Error('The recording cannot be opened');
      await partial.move(new File(directory, fileName));
    } catch (error) {
      if (partial.exists) partial.delete();
      throw error;
    }
  },
  getUri: (fileName) => new File(getDirectory(), fileName).uri,
  exists: (fileName) => new File(getDirectory(), fileName).exists,
  list() {
    const directory = getDirectory();
    return directory.exists ? directory.list().map(({ name }) => name) : [];
  },
  remove(fileName) {
    const file = new File(getDirectory(), fileName);
    if (file.exists) file.delete();
  },
};

const KEY_NAME = 'google-tts-api-key';

const keyStore: KeyStore = {
  get: () => SecureStore.getItemAsync(KEY_NAME),
  set: (apiKey) => SecureStore.setItemAsync(KEY_NAME, apiKey),
  remove: () => SecureStore.deleteItemAsync(KEY_NAME),
};

async function isOnline() {
  const { isConnected, isInternetReachable } = await getNetworkStateAsync();
  return isConnected !== false && isInternetReachable !== false;
}

/** Calls back whenever the device gets a connection. Returns a function that stops this. */
export function onOnline(callback: () => void) {
  const subscription = addNetworkStateListener(({ isInternetReachable }) => {
    if (isInternetReachable) callback();
  });
  return () => subscription.remove();
}

export const createNativeSpeechService = (db: AppDatabase) =>
  createSpeechService({ db, storage, keyStore, synthesize, isOnline, newId: randomUUID });
