import { Alert } from 'react-native';

import type { Media } from '@/db/schema';
import { appSupport } from '@/lib/app-support';

import { shareCopy } from './files';

/** Kinds of addresses that could reach the files of this app, or run something. */
const FORBIDDEN = /^(?:file|javascript|data|intent|android-app|about|blob):/i;
export const isOrigin = (text: string) => /^[a-z][a-z\d+.-]*:\S+$/i.test(text) && !FORBIDDEN.test(text);

/** Shows a video in another app. This app has no player. */
export async function openVideo({ id, origin }: Media) {
  let opened = false;
  try {
    const address = origin ?? (await shareCopy(id));
    opened = address !== null && isOrigin(address) && (appSupport?.openElsewhere(address) ?? false);
  } catch (error) {
    console.warn('Could not open a video', error);
  }
  if (!opened) {
    Alert.alert(
      'Could not open this',
      'The file may have been moved or deleted, or no app on this phone can open it. You can set what should open with the pencil.'
    );
  }
}
