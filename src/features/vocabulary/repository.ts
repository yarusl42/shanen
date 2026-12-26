import { and, desc, eq, ne, or, sql } from 'drizzle-orm';

import { vocabulary, type VocabularyEntry } from '@/db/schema';
import type { AppDatabase } from '@/db/types';

import { checkDuplicates, type DuplicateCheck } from './duplicates';
import { normalizeText } from './text';
import { formsOf, NO_FORMS, toFormColumns, type WordForms } from './word-forms';

export type VocabularyDraft = {
  hebrew: string;
  english: string;
  exampleHebrew: string;
  exampleEnglish: string;
};

/** An example sentence as a model wrote it. It counts as generated while it is not edited. */
export type GeneratedExample = { text: string; version: string };

/** A draft read from a file, which may come with the user's own niqqud and pronunciation. */
export type ImportDraft = VocabularyDraft & { forms?: WordForms };

export type SaveResult =
  | { status: 'saved'; entry: VocabularyEntry }
  | { status: 'invalid'; blank: ('hebrew' | 'english')[] }
  | { status: 'duplicate'; duplicate: Exclude<DuplicateCheck<VocabularyEntry>, { kind: 'none' }> }
  | { status: 'not-found' };

/** What importing a draft would do. `row` is its position in the list given to planImport(). */
export type PlannedImport = {
  row: number;
  draft: ImportDraft;
  /** `new`: added. `duplicate`: always skipped. `conflict`: added only when the user chose to. */
  kind: 'new' | 'duplicate' | 'conflict';
  /** For a conflict: the entries, saved or earlier in the same import, that share one side. */
  matches: Pick<VocabularyEntry, 'hebrew' | 'english'>[];
};

export type SaveOptions = {
  /** Set once the user confirmed that only one side matching an existing entry is intended. */
  allowPartialDuplicate?: boolean;
  /** Without it, an update keeps the saved forms that still belong to the Hebrew text. */
  forms?: WordForms;
  /** The last generated example. Without it, an update keeps the origin of an unchanged example. */
  generatedExample?: GeneratedExample | null;
};

export type VocabularyRepository = ReturnType<typeof createVocabularyRepository>;

function toValues(draft: VocabularyDraft) {
  return {
    hebrew: draft.hebrew.trim(),
    english: draft.english.trim(),
    hebrewNormalized: normalizeText(draft.hebrew),
    englishNormalized: normalizeText(draft.english),
    exampleHebrew: draft.exampleHebrew.trim() || null,
    exampleEnglish: draft.exampleEnglish.trim() || null,
  };
}

type Values = ReturnType<typeof toValues>;

/** The example of a saved entry, if it was generated. */
export function generatedExampleOf(
  entry: Pick<VocabularyEntry, 'exampleHebrew' | 'exampleOrigin' | 'exampleVersion'>
): GeneratedExample | null {
  return entry.exampleHebrew !== null && entry.exampleOrigin === 'generated'
    ? { text: entry.exampleHebrew, version: entry.exampleVersion ?? '' }
    : null;
}

function toExampleColumns(exampleHebrew: string | null, generated: GeneratedExample | null) {
  if (exampleHebrew === null) return { exampleOrigin: null, exampleVersion: null };
  return exampleHebrew === generated?.text.trim()
    ? { exampleOrigin: 'generated' as const, exampleVersion: generated.version }
    : { exampleOrigin: 'manual' as const, exampleVersion: null };
}

/** The sides that have no visible text. An entry with any of them cannot be saved. */
export function findBlankSides(draft: VocabularyDraft): ('hebrew' | 'english')[] {
  return (['hebrew', 'english'] as const).filter((side) => !normalizeText(draft[side]));
}

/** Finds entries by either normalized side without scanning all of them for every candidate. */
function createDuplicateIndex(entries: Values[]) {
  const byHebrew = new Map<string, Values[]>();
  const byEnglish = new Map<string, Values[]>();
  const push = (map: Map<string, Values[]>, key: string, entry: Values) => {
    const list = map.get(key);
    if (list) list.push(entry);
    else map.set(key, [entry]);
  };
  const add = (entry: Values) => {
    push(byHebrew, entry.hebrewNormalized, entry);
    push(byEnglish, entry.englishNormalized, entry);
  };
  entries.forEach(add);
  return {
    add,
    check(candidate: Values) {
      const matches = new Set([
        ...(byHebrew.get(candidate.hebrewNormalized) ?? []),
        ...(byEnglish.get(candidate.englishNormalized) ?? []),
      ]);
      return checkDuplicates(candidate, [...matches]);
    },
  };
}

/** Rows per INSERT, so that the number of bound parameters stays well below SQLite's limit. */
const INSERT_BATCH = 50;

/** All vocabulary reads and writes, scoped to one dictionary. */
export function createVocabularyRepository(
  db: AppDatabase,
  dictionaryId: string,
  { newId, now = Date.now }: { newId: () => string; now?: () => number }
) {
  const inDictionary = eq(vocabulary.dictionaryId, dictionaryId);

  function save(id: string | null, draft: VocabularyDraft, options: SaveOptions): SaveResult {
    const blank = findBlankSides(draft);
    if (blank.length > 0) return { status: 'invalid', blank };
    const values = toValues(draft);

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
      let { forms, generatedExample } = options;
      if ((!forms || generatedExample === undefined) && id !== null) {
        const [saved] = tx.select().from(vocabulary).where(eq(vocabulary.id, id)).all();
        if (saved) {
          forms ??= formsOf(saved);
          if (generatedExample === undefined) generatedExample = generatedExampleOf(saved);
        }
      }
      const formColumns = {
        ...toFormColumns(forms ?? NO_FORMS, values.hebrew),
        ...toExampleColumns(values.exampleHebrew, generatedExample ?? null),
      };
      const [entry] =
        id === null
          ? tx
              .insert(vocabulary)
              .values({
                ...values,
                ...formColumns,
                id: newId(),
                dictionaryId,
                createdAt: timestamp,
                updatedAt: timestamp,
              })
              .returning()
              .all()
          : tx
              .update(vocabulary)
              .set({ ...values, ...formColumns, updatedAt: timestamp })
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

    /** Entries whose Hebrew or English is this text, by the same rules as the duplicate check. */
    findSide(side: 'hebrew' | 'english', text: string): VocabularyEntry[] {
      const key = normalizeText(text);
      if (!key) return [];
      const column = side === 'hebrew' ? vocabulary.hebrewNormalized : vocabulary.englishNormalized;
      return db
        .select()
        .from(vocabulary)
        .where(and(inDictionary, eq(column, key)))
        .orderBy(desc(vocabulary.createdAt))
        .all();
    },

    /** Both sides of every entry, for finding them in a text. */
    allSides(): Pick<VocabularyEntry, 'hebrewNormalized' | 'englishNormalized'>[] {
      const { hebrewNormalized, englishNormalized } = vocabulary;
      return db.select({ hebrewNormalized, englishNormalized }).from(vocabulary).where(inDictionary).all();
    },

    create(draft: VocabularyDraft, options: SaveOptions = {}) {
      return save(null, draft, options);
    },

    update(id: string, draft: VocabularyDraft, options: SaveOptions = {}) {
      return save(id, draft, options);
    },

    /** Compares drafts with this dictionary and with each other. Changes nothing. */
    planImport(drafts: ImportDraft[]): PlannedImport[] {
      const index = createDuplicateIndex(
        db.select().from(vocabulary).where(inDictionary).all()
      );
      return drafts.map((draft, row) => {
        const values = toValues(draft);
        const duplicate = index.check(values);
        if (duplicate.kind === 'exact') return { row, draft, kind: 'duplicate', matches: [] };
        index.add(values);
        return duplicate.kind === 'partial'
          ? { row, draft, kind: 'conflict', matches: duplicate.entries }
          : { row, draft, kind: 'new', matches: [] };
      });
    },

    /**
     * Adds the drafts in order, all or none. Existing entries are never changed, and pairs that
     * are already saved are skipped. Drafts with a blank side must have been filtered out.
     */
    importAll(drafts: ImportDraft[]): { added: number; skipped: number } {
      return db.transaction((tx) => {
        const index = createDuplicateIndex(
          tx.select().from(vocabulary).where(inDictionary).all()
        );
        const timestamp = now();
        const rows: (typeof vocabulary.$inferInsert)[] = [];
        for (const draft of drafts) {
          if (findBlankSides(draft).length > 0) throw new Error('Cannot import a blank entry');
          const values = toValues(draft);
          if (index.check(values).kind === 'exact') continue;
          index.add(values);
          rows.push({
            ...values,
            ...toFormColumns(draft.forms ?? NO_FORMS, values.hebrew),
            ...toExampleColumns(values.exampleHebrew, null),
            id: newId(),
            dictionaryId,
            createdAt: timestamp,
            updatedAt: timestamp,
          });
        }
        for (let start = 0; start < rows.length; start += INSERT_BATCH) {
          tx.insert(vocabulary).values(rows.slice(start, start + INSERT_BATCH)).run();
        }
        return { added: rows.length, skipped: drafts.length - rows.length };
      });
    },

    remove(id: string) {
      db.delete(vocabulary)
        .where(and(inDictionary, eq(vocabulary.id, id)))
        .run();
    },
  };
}
