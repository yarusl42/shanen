import { mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { DEFAULT_DICTIONARY_ID, seedDefaultDictionary } from '@/db/seed';
import { parseDictionaryFile, serializeDictionary } from '@/features/transfer/format';

import { createVocabularyRepository } from '../repository';
import { currentValue, formsOf, NO_FORMS, type WordForm } from '../word-forms';

const MIGRATIONS = 'src/db/migrations';

function setup() {
  const db = drizzle(new Database(':memory:'));
  migrate(db, { migrationsFolder: MIGRATIONS });
  seedDefaultDictionary(db);
  let nextId = 1;
  return createVocabularyRepository(db, DEFAULT_DICTIONARY_ID, { newId: () => `id-${nextId++}` });
}

const draft = (hebrew: string) => ({ hebrew, english: 'x', exampleHebrew: '', exampleEnglish: '' });
const generated = (value: string, source: string): WordForm => ({
  value,
  origin: 'generated',
  source,
  version: 'v1',
});
const manual = (value: string, source: string): WordForm => ({
  value,
  origin: 'manual',
  source,
  version: null,
});

const niqqud = generated('כֶּלֶב', 'כלב');
const phonetic = manual('kelev', 'כלב');

function saved(result: ReturnType<ReturnType<typeof setup>['create']>) {
  if (result.status !== 'saved') throw new Error(result.status);
  return result.entry;
}

it('saves forms with where they came from', () => {
  const repository = setup();
  const { id } = saved(repository.create(draft('כלב'), { forms: { niqqud, phonetic } }));
  const entry = repository.get(id)!;
  expect(formsOf(entry)).toEqual({ niqqud, phonetic });
  expect(entry.hebrew).toBe('כלב');
});

it('drops generated forms and hides manual ones when the Hebrew text changes', () => {
  const repository = setup();
  const { id } = saved(repository.create(draft('כלב'), { forms: { niqqud, phonetic } }));
  const entry = saved(repository.update(id, draft('כלבה')));
  const forms = formsOf(entry);
  expect(forms).toEqual({ niqqud: null, phonetic });
  expect(currentValue(forms.phonetic, entry.hebrew)).toBeNull();
  // Keeping it, as the user can in the dialog, shows it again.
  const kept = { ...NO_FORMS, phonetic: { ...phonetic, source: 'כלבה' } };
  const again = saved(repository.update(id, draft('כלבה'), { forms: kept }));
  expect(currentValue(formsOf(again).phonetic, again.hebrew)).toBe('kelev');
});

it('keeps forms when only spacing, niqqud or another field changes', () => {
  const repository = setup();
  const { id } = saved(repository.create(draft('כלב'), { forms: { niqqud, phonetic } }));
  const entry = saved(repository.update(id, { ...draft(' כֶּלב '), english: 'dog' }));
  expect(formsOf(entry)).toEqual({ niqqud, phonetic });
  expect(currentValue(niqqud, entry.hebrew)).toBe('כֶּלֶב');
});

it('does not save blank forms, and accepts one typed before the Hebrew text', () => {
  const repository = setup();
  const forms = { niqqud: manual('  ', 'כלב'), phonetic: manual(' kelev ', '') };
  const entry = saved(repository.create(draft('כלב'), { forms }));
  expect(formsOf(entry)).toEqual({ niqqud: null, phonetic });
});

it('transfers only the current manual forms', () => {
  const repository = setup();
  saved(repository.create(draft('כלב'), { forms: { niqqud, phonetic } }));
  saved(repository.create({ ...draft('חתול'), english: 'y' }, { forms: { niqqud: null, phonetic } }));
  const file = serializeDictionary('Mine', repository.search(''), new Date(0));
  const target = setup();
  target.importAll(parseDictionaryFile(file).valid.map((entry) => entry.draft));
  const forms = Object.fromEntries(target.search('').map((entry) => [entry.hebrew, formsOf(entry)]));
  expect(forms).toEqual({ כלב: { niqqud: null, phonetic }, חתול: NO_FORMS });
});

it('adds the columns without changing saved words', () => {
  // A copy of the migrations as they were before the word forms.
  const before = mkdtempSync(path.join(tmpdir(), 'migrations-'));
  mkdirSync(path.join(before, 'meta'));
  const journal = JSON.parse(readFileSync(`${MIGRATIONS}/meta/_journal.json`, 'utf8'));
  journal.entries = journal.entries.slice(0, 4);
  writeFileSync(path.join(before, 'meta/_journal.json'), JSON.stringify(journal));
  for (const name of readdirSync(MIGRATIONS).filter((file) => /^000[0-3].*sql$/.test(file))) {
    writeFileSync(path.join(before, name), readFileSync(`${MIGRATIONS}/${name}`));
  }

  const sqlite = new Database(':memory:');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: before });
  seedDefaultDictionary(db);
  sqlite
    .prepare(
      `INSERT INTO vocabulary (id, dictionary_id, hebrew, english, hebrew_normalized,
        english_normalized, created_at, updated_at) VALUES ('a', ?, 'כלב', 'dog', 'כלב', 'dog', 1, 1)`
    )
    .run(DEFAULT_DICTIONARY_ID);
  migrate(db, { migrationsFolder: MIGRATIONS });

  const repository = createVocabularyRepository(db, DEFAULT_DICTIONARY_ID, { newId: () => 'b' });
  const entry = repository.get('a')!;
  expect([entry.hebrew, entry.english, entry.createdAt]).toEqual(['כלב', 'dog', 1]);
  expect(formsOf(entry)).toEqual(NO_FORMS);
});
