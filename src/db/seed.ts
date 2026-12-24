import type { AppDatabase } from './types';
import { dictionary } from './schema';

/** The implicit dictionary. Its id is fixed so that seeding twice cannot create a second one. */
export const DEFAULT_DICTIONARY_ID = '7b0f6c1e-3f0a-4d53-9a51-0c6f4f1f9d10';

export function seedDefaultDictionary(db: AppDatabase, now = Date.now()) {
  db.insert(dictionary)
    .values({ id: DEFAULT_DICTIONARY_ID, name: 'My dictionary', createdAt: now })
    .onConflictDoNothing()
    .run();
}
