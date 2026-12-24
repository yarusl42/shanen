import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { dictionary } from '@/db/schema';
import { createVocabularyRepository, type VocabularyDraft } from '@/features/vocabulary/repository';

import { parseDictionaryFile, serializeDictionary } from '../format';

/** Two empty dictionaries, A and B, with the real migrations on an in-memory SQLite. */
function setup() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: 'src/db/migrations' });
  let nextId = 1;
  const open = (id: string, newId = () => `id-${nextId++}`) => {
    db.insert(dictionary).values({ id, name: id, createdAt: 0 }).onConflictDoNothing().run();
    return createVocabularyRepository(db, id, { newId, now: () => 1 });
  };
  return { open, a: open('A'), b: open('B') };
}

type Repository = ReturnType<typeof setup>['a'];

const draft = (hebrew: string, english: string, exampleHebrew = '', exampleEnglish = '') => ({
  hebrew,
  english,
  exampleHebrew,
  exampleEnglish,
});

const exportText = (repository: Repository) =>
  serializeDictionary('A', repository.search('').reverse(), new Date(0));

const draftsOf = (text: string): VocabularyDraft[] =>
  parseDictionaryFile(text).valid.map((entry) => entry.draft);

const kinds = (repository: Repository, drafts: VocabularyDraft[]) =>
  repository.planImport(drafts).map(({ kind }) => kind);

const contents = (repository: Repository) =>
  repository
    .search('')
    .map(({ hebrew, english, exampleHebrew, exampleEnglish }) => [
      hebrew,
      english,
      exampleHebrew,
      exampleEnglish,
    ]);

describe('round trip', () => {
  it('recreates A in B exactly, in the same order, with fresh ids', () => {
    const { a, b } = setup();
    a.create(draft('סֵפֶר', 'Book', 'קראתי "ספר"\nאתמול.', 'I read a book yesterday.'));
    a.create(draft('בית־ספר', 'school'));
    b.create(draft('כלב', 'dog'));

    const text = exportText(a);
    expect(text).not.toContain('dog');
    expect(b.importAll(draftsOf(text))).toEqual({ added: 2, skipped: 0 });

    expect(contents(b)).toEqual([...contents(a), ['כלב', 'dog', null, null]]);
    const idsOfA = a.search('').map(({ id }) => id);
    expect(b.search('').some(({ id }) => idsOfA.includes(id))).toBe(false);
  });

  it('skips everything the second time', () => {
    const { a, b } = setup();
    a.create(draft('ספר', 'book'));
    const drafts = draftsOf(exportText(a));
    b.importAll(drafts);
    expect(kinds(b, drafts)).toEqual(['duplicate']);
    expect(b.importAll(drafts)).toEqual({ added: 0, skipped: 1 });
    expect(b.search('')).toHaveLength(1);
  });
});

describe('planImport', () => {
  it('uses the same matching as adding by hand, and changes nothing', () => {
    const { b } = setup();
    b.create(draft('סֵפֶר', 'Book'));
    const plan = b.planImport([
      draft('ספר', ' BOOK '),
      draft('סַפָּר', 'barber'),
      draft('כרך', 'book'),
      draft('בית', 'house'),
    ]);
    expect(plan.map(({ kind }) => kind)).toEqual(['duplicate', 'conflict', 'conflict', 'new']);
    expect(plan[1].matches).toMatchObject([{ hebrew: 'סֵפֶר', english: 'Book' }]);
    expect(b.search('')).toHaveLength(1);
  });

  it('also compares the entries of the file with each other', () => {
    const { b } = setup();
    const drafts = [draft('ספר', 'book'), draft('ספר', 'barber'), draft('סֵפֶר', 'book')];
    expect(kinds(b, drafts)).toEqual(['new', 'conflict', 'duplicate']);
  });
});

describe('importAll', () => {
  it('never changes an existing entry', () => {
    const { b } = setup();
    b.create(draft('ספר', 'book', 'ישן', 'old'));
    b.importAll([draft('סֵפֶר', 'Book', 'חדש', 'new')]);
    expect(contents(b)).toEqual([['ספר', 'book', 'ישן', 'old']]);
  });

  it('adds nothing when a later batch fails', () => {
    const { open, b } = setup();
    let count = 0;
    // The last id repeats the first one, which breaks the primary key in the second batch.
    const failing = open('B', () => `id-${count++ % 60}`);
    const drafts = Array.from({ length: 61 }, (_, i) => draft(`מילה ${i}`, `word ${i}`));
    expect(() => failing.importAll(drafts)).toThrow();
    expect(b.search('')).toEqual([]);
  });

  it('imports a large file quickly', () => {
    const { b } = setup();
    const drafts = Array.from({ length: 20_000 }, (_, i) => draft(`מילה ${i}`, `word ${i}`));
    expect(b.importAll(drafts)).toEqual({ added: 20_000, skipped: 0 });
    expect(b.search('')).toHaveLength(20_000);
  });
});
