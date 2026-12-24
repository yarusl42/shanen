import { asc, count, eq, sql } from 'drizzle-orm';

import { dictionary, setting, vocabulary, type Dictionary } from '@/db/schema';
import type { AppDatabase } from '@/db/types';
import { normalizeText } from '@/features/vocabulary/text';

const ACTIVE_DICTIONARY_KEY = 'activeDictionaryId';

export type DictionarySummary = Dictionary & { wordCount: number };

export type SaveDictionaryResult =
  | { status: 'saved'; dictionary: Dictionary }
  | { status: 'blank' }
  | { status: 'name-taken' }
  | { status: 'not-found' };

export type RemoveDictionaryResult = 'removed' | 'last-dictionary' | 'not-found';

export type DictionaryRepository = ReturnType<typeof createDictionaryRepository>;

export function createDictionaryRepository(
  db: AppDatabase,
  { newId, now = Date.now }: { newId: () => string; now?: () => number }
) {
  // rowid breaks ties between dictionaries created in the same millisecond.
  const oldestFirst = [asc(dictionary.createdAt), asc(sql`${dictionary}.rowid`)];

  function save(id: string | null, input: string): SaveDictionaryResult {
    const name = input.replace(/\s+/g, ' ').trim();
    const key = normalizeText(name);
    if (!key) return { status: 'blank' };

    return db.transaction((tx): SaveDictionaryResult => {
      const taken = tx
        .select()
        .from(dictionary)
        .all()
        .some((other) => other.id !== id && normalizeText(other.name) === key);
      if (taken) return { status: 'name-taken' };

      const [saved] =
        id === null
          ? tx.insert(dictionary).values({ id: newId(), name, createdAt: now() }).returning().all()
          : tx.update(dictionary).set({ name }).where(eq(dictionary.id, id)).returning().all();
      return saved ? { status: 'saved', dictionary: saved } : { status: 'not-found' };
    });
  }

  function setActive(id: string) {
    db.insert(setting)
      .values({ key: ACTIVE_DICTIONARY_KEY, value: id })
      .onConflictDoUpdate({ target: setting.key, set: { value: id } })
      .run();
  }

  return {
    /** All dictionaries with their number of entries, oldest first. */
    list(): DictionarySummary[] {
      return db
        .select({
          id: dictionary.id,
          name: dictionary.name,
          createdAt: dictionary.createdAt,
          wordCount: count(vocabulary.id),
        })
        .from(dictionary)
        .leftJoin(vocabulary, eq(vocabulary.dictionaryId, dictionary.id))
        .groupBy(dictionary.id)
        .orderBy(...oldestFirst)
        .all();
    },

    /**
     * The selected dictionary. When none is stored, or the stored one no longer exists, the oldest
     * dictionary becomes the selected one.
     */
    getActive(): Dictionary {
      const [selected] = db
        .select({ dictionary })
        .from(setting)
        .innerJoin(dictionary, eq(dictionary.id, setting.value))
        .where(eq(setting.key, ACTIVE_DICTIONARY_KEY))
        .all();
      if (selected) return selected.dictionary;

      const [oldest] = db.select().from(dictionary).orderBy(...oldestFirst).limit(1).all();
      if (!oldest) throw new Error('There are no dictionaries');
      setActive(oldest.id);
      return oldest;
    },

    setActive,

    create(name: string) {
      return save(null, name);
    },

    rename(id: string, name: string) {
      return save(id, name);
    },

    /** Deletes a dictionary together with its entries. The last dictionary cannot be deleted. */
    remove(id: string): RemoveDictionaryResult {
      return db.transaction((tx): RemoveDictionaryResult => {
        const ids = tx.select({ id: dictionary.id }).from(dictionary).all();
        if (!ids.some((row) => row.id === id)) return 'not-found';
        if (ids.length === 1) return 'last-dictionary';
        tx.delete(vocabulary).where(eq(vocabulary.dictionaryId, id)).run();
        tx.delete(dictionary).where(eq(dictionary.id, id)).run();
        return 'removed';
      });
    },
  };
}
