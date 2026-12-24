import Database from 'better-sqlite3';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { dictionary, setting, vocabulary } from '@/db/schema';
import { DEFAULT_DICTIONARY_ID, seedDefaultDictionary } from '@/db/seed';
import { createVocabularyRepository } from '@/features/vocabulary/repository';

import { createDictionaryRepository } from '../repository';

const MIGRATIONS = 'src/db/migrations';

function openMemoryDatabase() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  return drizzle(sqlite);
}

function setup(db = openMemoryDatabase()) {
  migrate(db, { migrationsFolder: MIGRATIONS });
  seedDefaultDictionary(db, 0);
  let clock = 1;
  let nextId = 1;
  const newId = () => `id-${nextId++}`;
  const words = (dictionaryId: string) => createVocabularyRepository(db, dictionaryId, { newId });
  return { db, words, dictionaries: createDictionaryRepository(db, { newId, now: () => clock++ }) };
}

function create(dictionaries: ReturnType<typeof setup>['dictionaries'], name: string) {
  const result = dictionaries.create(name);
  if (result.status !== 'saved') throw new Error(`Expected to save, got ${result.status}`);
  return result.dictionary;
}

const word = (hebrew: string, english: string) => ({
  hebrew,
  english,
  exampleHebrew: '',
  exampleEnglish: '',
});

describe('upgrade from stage 00', () => {
  it('keeps the dictionary and its entries', () => {
    // A copy of the migrations as they were in stage 00: only the first one.
    const folder = mkdtempSync(join(tmpdir(), 'stage-00-'));
    try {
      cpSync(MIGRATIONS, folder, { recursive: true });
      const journalPath = join(folder, 'meta/_journal.json');
      const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
      journal.entries = journal.entries.slice(0, 1);
      writeFileSync(journalPath, JSON.stringify(journal));

      const db = openMemoryDatabase();
      migrate(db, { migrationsFolder: folder });
      db.insert(dictionary)
        .values({ id: DEFAULT_DICTIONARY_ID, name: 'My dictionary', createdAt: 5 })
        .run();
      const entry = {
        id: 'old',
        dictionaryId: DEFAULT_DICTIONARY_ID,
        hebrew: 'סֵפֶר',
        english: 'Book',
        hebrewNormalized: 'ספר',
        englishNormalized: 'book',
        exampleHebrew: null,
        exampleEnglish: 'A book',
        createdAt: 6,
        updatedAt: 7,
      };
      // The current schema has more columns than this database, so the insert names its own.
      db.run(sql`INSERT INTO vocabulary (id, dictionary_id, hebrew, english, hebrew_normalized,
        english_normalized, example_hebrew, example_english, created_at, updated_at)
        VALUES (${entry.id}, ${entry.dictionaryId}, ${entry.hebrew}, ${entry.english},
        ${entry.hebrewNormalized}, ${entry.englishNormalized}, ${entry.exampleHebrew},
        ${entry.exampleEnglish}, ${entry.createdAt}, ${entry.updatedAt})`);
      expect(() => db.select().from(setting).all()).toThrow();

      const { dictionaries, words } = setup(db);
      expect(dictionaries.list()).toEqual([
        { id: DEFAULT_DICTIONARY_ID, name: 'My dictionary', createdAt: 5, wordCount: 1 },
      ]);
      expect(dictionaries.getActive().id).toBe(DEFAULT_DICTIONARY_ID);
      expect(words(DEFAULT_DICTIONARY_ID).search('ספר')).toMatchObject([entry]);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});

describe('names', () => {
  it('trims, and rejects blank and look-alike names', () => {
    const { dictionaries } = setup();
    expect(create(dictionaries, '  Work   words ').name).toBe('Work words');
    expect(dictionaries.create(' \n ')).toEqual({ status: 'blank' });
    expect(dictionaries.create('work WORDS')).toEqual({ status: 'name-taken' });
    expect(dictionaries.list()).toHaveLength(2);
  });

  it('renames without conflicting with itself', () => {
    const { dictionaries } = setup();
    const a = create(dictionaries, 'a');
    expect(dictionaries.rename(a.id, 'A').status).toBe('saved');
    expect(dictionaries.rename(a.id, 'my dictionary')).toEqual({ status: 'name-taken' });
    expect(dictionaries.rename('gone', 'B')).toEqual({ status: 'not-found' });
    expect(dictionaries.list().map(({ name }) => name)).toEqual(['My dictionary', 'A']);
  });
});

describe('active dictionary', () => {
  it('is the default at first and is stored when changed', () => {
    const { db, dictionaries } = setup();
    expect(dictionaries.getActive().id).toBe(DEFAULT_DICTIONARY_ID);
    const a = create(dictionaries, 'A');
    dictionaries.setActive(a.id);
    // A new repository on the same data stands in for a restart.
    expect(createDictionaryRepository(db, { newId: () => '' }).getActive()).toEqual(a);
  });

  it('falls back to an existing dictionary when the stored one is gone', () => {
    const { dictionaries } = setup();
    dictionaries.setActive('gone');
    expect(dictionaries.getActive().id).toBe(DEFAULT_DICTIONARY_ID);
  });

  it('moves to a remaining dictionary when the active one is deleted', () => {
    const { dictionaries } = setup();
    const a = create(dictionaries, 'A');
    dictionaries.setActive(a.id);
    dictionaries.remove(a.id);
    expect(dictionaries.getActive().id).toBe(DEFAULT_DICTIONARY_ID);
  });
});

describe('remove', () => {
  it('deletes the dictionary with its entries and nothing else', () => {
    const { db, dictionaries, words } = setup();
    const a = create(dictionaries, 'A');
    const b = create(dictionaries, 'B');
    for (const { id } of [a, b]) words(id).create(word('ספר', 'book'));
    words(b.id).create(word('בית', 'house'));
    expect(dictionaries.list().map(({ wordCount }) => wordCount)).toEqual([0, 1, 2]);

    expect(dictionaries.remove(b.id)).toBe('removed');
    expect(words(a.id).search('')).toHaveLength(1);
    expect(db.select().from(vocabulary).where(eq(vocabulary.dictionaryId, b.id)).all()).toEqual([]);
  });

  it('refuses to delete the last dictionary', () => {
    const { dictionaries } = setup();
    expect(dictionaries.remove(DEFAULT_DICTIONARY_ID)).toBe('last-dictionary');
    expect(dictionaries.remove('gone')).toBe('not-found');
    expect(dictionaries.list()).toHaveLength(1);
  });

  it('does not bring back the deleted default dictionary on the next start', () => {
    const { db, dictionaries } = setup();
    const a = create(dictionaries, 'A');
    dictionaries.remove(DEFAULT_DICTIONARY_ID);
    seedDefaultDictionary(db);
    expect(dictionaries.list().map(({ id }) => id)).toEqual([a.id]);
  });
});

describe('the same word in two dictionaries', () => {
  it('is saved and edited independently', () => {
    const { dictionaries, words } = setup();
    const a = words(create(dictionaries, 'A').id);
    const b = words(create(dictionaries, 'B').id);
    expect(a.create(word('ספר', 'book')).status).toBe('saved');
    expect(b.create(word('ספר', 'book')).status).toBe('saved');

    const [inB] = b.search('ספר');
    expect(b.update(inB.id, word('ספר', 'barber')).status).toBe('saved');
    expect(a.search('').map(({ english }) => english)).toEqual(['book']);
    expect(b.search('').map(({ english }) => english)).toEqual(['barber']);
  });
});
