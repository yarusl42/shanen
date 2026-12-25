import { eq } from 'drizzle-orm';

import { setting } from './schema';
import type { AppDatabase } from './types';

export type SettingKey =
  | 'activeDictionaryId'
  | 'translationWifiOnly'
  | 'phoneticsWifiOnly'
  | 'examplesWifiOnly'
  | 'reviewIntervals'
  | 'reminders'
  | 'speechVoice'
  | 'speechMonthlyLimit'
  | 'listeningAutoPlay'
  | 'readerFontSize'
  | 'recognitionWifiOnly'
  | 'transcriptionWifiOnly';

export function getSetting(db: AppDatabase, key: SettingKey): string | null {
  const [row] = db.select().from(setting).where(eq(setting.key, key)).all();
  return row?.value ?? null;
}

export function setSetting(db: AppDatabase, key: SettingKey, value: string) {
  db.insert(setting)
    .values({ key, value })
    .onConflictDoUpdate({ target: setting.key, set: { value } })
    .run();
}
