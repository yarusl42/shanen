import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { dictionary } from '@/db/schema';
import { DEFAULT_DICTIONARY_ID, seedDefaultDictionary } from '@/db/seed';

import { createVocabularyRepository, type VocabularyDraft } from '../repository';

/** The real migrations and queries, on an in-memory SQLite instead of expo-sqlite. */
function setup() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: 'src/db/migrations' });
  seedDefaultDictionary(db);

  let clock = 1000;
  let nextId = 1;
  const forDictionary = (dictionaryId: string) =>
    createVocabularyRepository(db, dictionaryId, {
      newId: () => `id-${nextId++}`,
      now: () => clock++,
    });
  return { db, forDictionary, repository: forDictionary(DEFAULT_DICTIONARY_ID) };
}

const draft = (hebrew: string, english: string, rest: Partial<VocabularyDraft> = {}) => ({
  hebrew,
  english,
  exampleHebrew: '',
  exampleEnglish: '',
  ...rest,
});

type Repository = ReturnType<typeof setup>['repository'];

function add(repository: Repository, value: VocabularyDraft) {
  const result = repository.create(value, { allowPartialDuplicate: true });
  if (result.status !== 'saved') throw new Error(`Expected to save, got ${result.status}`);
  return result.entry;
}

describe('seed', () => {
  it('creates exactly one dictionary, however often it runs', () => {
    const { db } = setup();
    seedDefaultDictionary(db);
    expect(db.select().from(dictionary).all()).toHaveLength(1);
  });
});

describe('create and read', () => {
  it('keeps the original spelling and stores normalized keys', () => {
    const { repository } = setup();
    const entry = add(
      repository,
      draft(' שָׁלוֹם ', 'Hello', { exampleHebrew: 'שלום לך', exampleEnglish: 'Hello to you' })
    );
    expect(repository.get(entry.id)).toMatchObject({
      id: 'id-1',
      dictionaryId: DEFAULT_DICTIONARY_ID,
      hebrew: 'שָׁלוֹם',
      english: 'Hello',
      hebrewNormalized: 'שלום',
      englishNormalized: 'hello',
      exampleHebrew: 'שלום לך',
      exampleEnglish: 'Hello to you',
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  it('stores blank examples as null', () => {
    const { repository } = setup();
    const entry = add(repository, draft('ספר', 'book', { exampleHebrew: '  ' }));
    expect(entry).toMatchObject({ exampleHebrew: null, exampleEnglish: null });
  });

  it('rejects blank sides', () => {
    const { repository } = setup();
    expect(repository.create(draft(' ', ''))).toEqual({
      status: 'invalid',
      blank: ['hebrew', 'english'],
    });
    expect(repository.create(draft('ספר', '\n'))).toEqual({ status: 'invalid', blank: ['english'] });
    expect(repository.search('')).toEqual([]);
  });
});

describe('search', () => {
  const found = (repository: Repository, query: string) =>
    repository.search(query).map((entry) => entry.english);

  it('matches fragments in both languages, with and without niqqud', () => {
    const { repository } = setup();
    add(repository, draft('שָׁלוֹם', 'Hello, peace'));
    add(repository, draft('בית ספר', 'School'));
    expect(found(repository, 'לום')).toEqual(['Hello, peace']);
    expect(found(repository, 'סֵפֶר')).toEqual(['School']);
    expect(found(repository, 'PEAC')).toEqual(['Hello, peace']);
    expect(found(repository, 'nothing')).toEqual([]);
  });

  it('returns everything, newest first, for a blank query', () => {
    const { repository } = setup();
    add(repository, draft('א', 'first'));
    add(repository, draft('ב', 'second'));
    expect(found(repository, '  ')).toEqual(['second', 'first']);
  });

  it('treats wildcards and quotes literally', () => {
    const { repository } = setup();
    add(repository, draft('מאה אחוז', '100%'));
    add(repository, draft('כלב', "dog's"));
    expect(found(repository, '%')).toEqual(['100%']);
    expect(found(repository, '_')).toEqual([]);
    expect(found(repository, "'")).toEqual(["dog's"]);
  });
});

describe('duplicates', () => {
  it('never creates the same pair twice, even when confirmed', () => {
    const { repository } = setup();
    const entry = add(repository, draft('שלום', 'hello'));
    const result = repository.create(draft('שָׁלוֹם', ' HELLO '), { allowPartialDuplicate: true });
    expect(result).toEqual({ status: 'duplicate', duplicate: { kind: 'exact', entry } });
    expect(repository.search('')).toHaveLength(1);
  });

  it('adds a homograph only after confirmation', () => {
    const { repository } = setup();
    const entry = add(repository, draft('ספר', 'book'));
    const homograph = draft('סַפָּר', 'barber');
    expect(repository.create(homograph)).toEqual({
      status: 'duplicate',
      duplicate: { kind: 'partial', entries: [entry] },
    });
    expect(repository.create(homograph, { allowPartialDuplicate: true }).status).toBe('saved');
    expect(repository.search('ספר')).toHaveLength(2);
  });
});

describe('update', () => {
  it('changes the entry without matching itself', () => {
    const { repository } = setup();
    const entry = add(repository, draft('ספר', 'book'));
    const result = repository.update(entry.id, draft('סֵפֶר', 'Book', { exampleEnglish: 'A book' }));
    expect(result.status).toBe('saved');
    expect(repository.get(entry.id)).toMatchObject({
      hebrew: 'סֵפֶר',
      english: 'Book',
      exampleEnglish: 'A book',
      createdAt: 1000,
      updatedAt: 1001,
    });
  });

  it('cannot turn an entry into a copy of another', () => {
    const { repository } = setup();
    add(repository, draft('ספר', 'book'));
    const other = add(repository, draft('בית', 'house'));
    expect(repository.update(other.id, draft('ספר', 'book'))).toMatchObject({
      status: 'duplicate',
      duplicate: { kind: 'exact' },
    });
    expect(repository.get(other.id)?.english).toBe('house');
  });

  it('reports an entry that no longer exists', () => {
    const { repository } = setup();
    expect(repository.update('gone', draft('ספר', 'book'))).toEqual({ status: 'not-found' });
  });
});

describe('remove', () => {
  it('deletes only the given entry', () => {
    const { repository } = setup();
    const first = add(repository, draft('ספר', 'book'));
    const second = add(repository, draft('בית', 'house'));
    repository.remove(first.id);
    expect(repository.get(first.id)).toBeNull();
    expect(repository.search('')).toEqual([second]);
  });
});

describe('dictionary scope', () => {
  it('does not read, match, change or delete entries of another dictionary', () => {
    const { db, repository, forDictionary } = setup();
    db.insert(dictionary).values({ id: 'other', name: 'Other', createdAt: 0 }).run();
    const other = forDictionary('other');
    const entry = add(repository, draft('ספר', 'book'));

    expect(other.search('ספר')).toEqual([]);
    expect(other.get(entry.id)).toBeNull();
    expect(other.update(entry.id, draft('בית', 'house')).status).toBe('not-found');
    other.remove(entry.id);
    expect(repository.get(entry.id)).toEqual(entry);
    expect(other.create(draft('ספר', 'book')).status).toBe('saved');
  });
});

describe('findSide', () => {
  it('finds a word by one side only, in its own dictionary', () => {
    const { db, repository, forDictionary } = setup();
    db.insert(dictionary).values({ id: 'other', name: 'Other', createdAt: 1 }).run();
    const book = add(repository, draft('ספר', 'book'));
    const barber = add(repository, draft('ספר', 'barber'));
    add(repository, draft('בית ספר', 'school'));
    add(forDictionary('other'), draft('ספר', 'frontier'));
    expect(repository.findSide('hebrew', ' סֵפֶר ').map(({ id }) => id)).toEqual([barber.id, book.id]);
    expect(repository.findSide('english', 'BOOK').map(({ id }) => id)).toEqual([book.id]);
    expect(repository.findSide('english', 'ספר')).toEqual([]);
    expect(repository.findSide('hebrew', '  ')).toEqual([]);
  });
});
