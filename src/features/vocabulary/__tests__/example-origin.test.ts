import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { DEFAULT_DICTIONARY_ID, seedDefaultDictionary } from '@/db/seed';

import { createVocabularyRepository, generatedExampleOf } from '../repository';

const MIGRATIONS = 'src/db/migrations';

function setup() {
  const db = drizzle(new Database(':memory:'));
  migrate(db, { migrationsFolder: MIGRATIONS });
  seedDefaultDictionary(db);
  let id = 0;
  return createVocabularyRepository(db, DEFAULT_DICTIONARY_ID, { newId: () => `id-${id++}` });
}

const SENTENCE = 'הכלב ישן ליד הדלת.';
const word = { hebrew: 'כלב', english: 'dog', exampleHebrew: SENTENCE, exampleEnglish: '' };
const generatedExample = { text: SENTENCE, version: 'model/1' };

function saved(result: ReturnType<ReturnType<typeof setup>['create']>) {
  if (result.status !== 'saved') throw new Error(result.status);
  return result.entry;
}

it('saves who wrote the example', () => {
  const repository = setup();
  const entry = saved(repository.create(word, { generatedExample }));
  expect(entry).toMatchObject({ exampleOrigin: 'generated', exampleVersion: 'model/1' });
  expect(generatedExampleOf(entry)).toEqual(generatedExample);
});

it('makes an edited example the user’s own, and forgets a removed one', () => {
  const repository = setup();
  const { id } = saved(repository.create(word, { generatedExample }));
  const edited = { ...word, exampleHebrew: 'הכלב שלי ישן.' };
  expect(saved(repository.update(id, edited, { generatedExample }))).toMatchObject({
    exampleOrigin: 'manual',
    exampleVersion: null,
  });
  expect(saved(repository.update(id, { ...word, exampleHebrew: ' ' }))).toMatchObject({
    exampleHebrew: null,
    exampleOrigin: null,
  });
});

it('keeps the origin when another field is changed elsewhere', () => {
  const repository = setup();
  const { id } = saved(repository.create(word, { generatedExample }));
  expect(saved(repository.update(id, { ...word, english: 'a dog' })).exampleOrigin).toBe(
    'generated'
  );
});

it('treats typed and imported examples as the user’s own', () => {
  const repository = setup();
  expect(saved(repository.create(word)).exampleOrigin).toBe('manual');
  repository.importAll([{ ...word, hebrew: 'חתול', english: 'cat' }]);
  expect(repository.search('cat')[0].exampleOrigin).toBe('manual');
});

it('keeps the words of the previous version, with their examples as the user’s own', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migrations-'));
  try {
    fs.cpSync(MIGRATIONS, folder, { recursive: true });
    const journalFile = path.join(folder, 'meta/_journal.json');
    const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
    journal.entries = journal.entries.filter(({ idx }: { idx: number }) => idx < 7);
    fs.writeFileSync(journalFile, JSON.stringify(journal));

    const sqlite = new Database(':memory:');
    const db = drizzle(sqlite);
    migrate(db, { migrationsFolder: folder });
    seedDefaultDictionary(db);
    const insert = sqlite.prepare(
      `INSERT INTO vocabulary (id, dictionary_id, hebrew, english, hebrew_normalized,
        english_normalized, example_hebrew, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)`
    );
    insert.run('a', DEFAULT_DICTIONARY_ID, 'כלב', 'dog', 'כלב', 'dog', SENTENCE);
    insert.run('b', DEFAULT_DICTIONARY_ID, 'חתול', 'cat', 'חתול', 'cat', null);

    migrate(db, { migrationsFolder: MIGRATIONS });
    const repository = createVocabularyRepository(db, DEFAULT_DICTIONARY_ID, { newId: () => 'c' });
    expect(repository.get('a')).toMatchObject({ exampleHebrew: SENTENCE, exampleOrigin: 'manual' });
    expect(repository.get('b')).toMatchObject({ hebrew: 'חתול', exampleOrigin: null });
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
});
