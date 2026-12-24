import { dictionary } from './schema';
import type { AppDatabase } from './types';

/** Id of the first dictionary on every install. The user may rename or delete it later. */
export const DEFAULT_DICTIONARY_ID = '7b0f6c1e-3f0a-4d53-9a51-0c6f4f1f9d10';

/** Creates the default dictionary, but only when there are none, so a deleted one stays deleted. */
export function seedDefaultDictionary(db: AppDatabase, now = Date.now()) {
  db.transaction((tx) => {
    const existing = tx.select({ id: dictionary.id }).from(dictionary).limit(1).all();
    if (existing.length > 0) return;
    tx.insert(dictionary)
      .values({ id: DEFAULT_DICTIONARY_ID, name: 'My dictionary', createdAt: now })
      .run();
  });
}
