import { and, desc, eq, ne, or, sql } from 'drizzle-orm';

import { vocabulary, type VocabularyEntry } from '@/db/schema';
import type { AppDatabase } from '@/db/types';

import { checkDuplicates, type DuplicateCheck } from './duplicates';
import { normalizeText } from './text';

export type VocabularyDraft = {
  hebrew: string;
  english: string;
  exampleHebrew: string;
  exampleEnglish: string;
};

export type SaveResult =
  | { status: 'saved'; entry: VocabularyEntry }
  | { status: 'invalid'; blank: ('hebrew' | 'english')[] }
  | { status: 'duplicate'; duplicate: Exclude<DuplicateCheck<VocabularyEntry>, { kind: 'none' }> }
  | { status: 'not-found' };

export type SaveOptions = {
  /** Set once the user confirmed that only one side matching an existing entry is intended. */
  allowPartialDuplicate?: boolean;
};

export type VocabularyRepository = ReturnType<typeof createVocabularyRepository>;

/** All vocabulary reads and writes, scoped to one dictionary. */
export function createVocabularyRepository(
  db: AppDatabase,
  dictionaryId: string,
  { newId, now = Date.now }: { newId: () => string; now?: () => number }
) {
  const inDictionary = eq(vocabulary.dictionaryId, dictionaryId);

  function save(id: string | null, draft: VocabularyDraft, options: SaveOptions): SaveResult {
    const values = {
      hebrew: draft.hebrew.trim(),
      english: draft.english.trim(),
      hebrewNormalized: normalizeText(draft.hebrew),
      englishNormalized: normalizeText(draft.english),
      exampleHebrew: draft.exampleHebrew.trim() || null,
      exampleEnglish: draft.exampleEnglish.trim() || null,
    };

    const blank = (['hebrew', 'english'] as const).filter((side) => !values[`${side}Normalized`]);
    if (blank.length > 0) return { status: 'invalid', blank };

    // The check and the write share a transaction so a duplicate cannot slip in between.
    return db.transaction((tx): SaveResult => {
      const matches = tx
        .select()
        .from(vocabulary)
        .where(
          and(
            inDictionary,
            id === null ? undefined : ne(vocabulary.id, id),
            or(
              eq(vocabulary.hebrewNormalized, values.hebrewNormalized),
              eq(vocabulary.englishNormalized, values.englishNormalized)
            )
          )
        )
        .orderBy(desc(vocabulary.createdAt))
        .all();
      const duplicate = checkDuplicates(values, matches);
      if (
        duplicate.kind === 'exact' ||
        (duplicate.kind === 'partial' && !options.allowPartialDuplicate)
      ) {
        return { status: 'duplicate', duplicate };
      }

      const timestamp = now();
      const [entry] =
        id === null
          ? tx
              .insert(vocabulary)
              .values({
                ...values,
                id: newId(),
                dictionaryId,
                createdAt: timestamp,
                updatedAt: timestamp,
              })
              .returning()
              .all()
          : tx
              .update(vocabulary)
              .set({ ...values, updatedAt: timestamp })
              .where(and(inDictionary, eq(vocabulary.id, id)))
              .returning()
              .all();
      return entry ? { status: 'saved', entry } : { status: 'not-found' };
    });
  }

  return {
    /** Entries containing the query in either language, newest first. A blank query returns all. */
    search(query: string): VocabularyEntry[] {
      const key = normalizeText(query);
      // instr() rather than LIKE, so that % and _ in the query are matched literally.
      const matchesQuery = key
        ? or(
            sql`instr(${vocabulary.hebrewNormalized}, ${key}) > 0`,
            sql`instr(${vocabulary.englishNormalized}, ${key}) > 0`
          )
        : undefined;
      return db
        .select()
        .from(vocabulary)
        .where(and(inDictionary, matchesQuery))
        .orderBy(desc(vocabulary.createdAt), desc(sql`rowid`))
        .all();
    },

    get(id: string): VocabularyEntry | null {
      const [entry] = db
        .select()
        .from(vocabulary)
        .where(and(inDictionary, eq(vocabulary.id, id)))
        .all();
      return entry ?? null;
    },

    create(draft: VocabularyDraft, options: SaveOptions = {}) {
      return save(null, draft, options);
    },

    update(id: string, draft: VocabularyDraft, options: SaveOptions = {}) {
      return save(id, draft, options);
    },

    remove(id: string) {
      db.delete(vocabulary)
        .where(and(inDictionary, eq(vocabulary.id, id)))
        .run();
    },
  };
}
