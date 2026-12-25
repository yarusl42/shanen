import { eq } from 'drizzle-orm';

import { audioAsset } from '@/db/schema';
import { getSetting } from '@/db/settings';
import type { AppDatabase } from '@/db/types';

/** Google's Hebrew WaveNet voices. */
export const VOICES = ['he-IL-Wavenet-A', 'he-IL-Wavenet-B', 'he-IL-Wavenet-C', 'he-IL-Wavenet-D'];

/** Raise it when the same text and voice would be requested differently: format, speed. */
const REQUEST_VERSION = 'google-v1-mp3';

/** The text that is spoken. Niqqud is kept, since it changes the pronunciation. */
export const toSpeechText = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Identifies a recording by its content. */
export const getAudioKey = (text: string, voice: string) =>
  [REQUEST_VERSION, voice, toSpeechText(text)].join('|');

/** The text of a recording. */
export const getTextOfKey = (key: string) => key.split('|').slice(2).join('|');

export function getVoice(db: AppDatabase): string {
  const stored = getSetting(db, 'speechVoice');
  return stored !== null && VOICES.includes(stored) ? stored : VOICES[0];
}

/** Finds the key of the recording of a text in the current voice, or null when there is none. */
export function createAudioIndex(db: AppDatabase): (text: string) => string | null {
  const voice = getVoice(db);
  const rows = db.select().from(audioAsset).where(eq(audioAsset.voice, voice)).all();
  const keys = new Set(rows.map(({ key }) => key));
  return (text) => {
    const key = getAudioKey(text, voice);
    return keys.has(key) ? key : null;
  };
}
