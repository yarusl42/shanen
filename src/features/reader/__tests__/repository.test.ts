import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { dictionary, readerAnnotation, readerBlock, readerPage, readerState } from '@/db/schema';
import { DEFAULT_DICTIONARY_ID, seedDefaultDictionary } from '@/db/seed';
import { createDictionaryRepository } from '@/features/dictionaries/repository';
import { createVocabularyRepository } from '@/features/vocabulary/repository';

import { finishBlocks, type ImportedDocument } from '../model';
import { pagePrefix } from '../pdf/import-pdf';
import { createReaderRepository } from '../repository';

function setup() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: 'src/db/migrations' });
  seedDefaultDictionary(db);
  let clock = 1000;
  return { db, sqlite, repository: createReaderRepository(db, { now: () => clock++ }) };
}

const makeDocument = (paragraphs: string[], pages: ImportedDocument['pages'] = []): ImportedDocument => ({
  format: pages.length > 0 ? 'pdf' : 'txt',
  title: 'Default',
  blocks:
    pages.length > 0
      ? pages.flatMap(({ page }, index) =>
          finishBlocks(page, [{ kind: 'paragraph', text: paragraphs[index] }], { prefix: pagePrefix(page) })
        )
      : finishBlocks(1, paragraphs.map((text) => ({ kind: 'paragraph', text }))),
  warnings: ['careful'],
  assets: new Map(),
  pages,
});

const add = (repository: ReturnType<typeof setup>['repository'], id: string, title = id, dictionaryId = DEFAULT_DICTIONARY_ID) =>
  repository.publish(id, dictionaryId, makeDocument(['אחת שתיים', 'שלוש']), { title, fileName: `${id}.txt` });

it('publishes a document with its blocks in order', () => {
  const { repository } = setup();
  const paragraphs = Array.from({ length: 120 }, (_, index) => `פסקה ${index}`);
  repository.publish('a', DEFAULT_DICTIONARY_ID, makeDocument(paragraphs), { title: '  ', fileName: 'a.txt' });
  expect(repository.get('a')).toMatchObject({ title: 'Default', fileName: 'a.txt', warnings: ['careful'] });
  const outline = repository.outline('a');
  expect(outline).toHaveLength(120);
  expect(outline[11]).toEqual({ id: 's1b12', section: 1, direction: 'rtl', length: 7 });
  const blocks = repository.blocks('a', ['s1b100', 's1b2', 'nothing', 's1b10']);
  expect(blocks.map(({ text }) => text)).toEqual(['פסקה 1', 'פסקה 9', 'פסקה 99']);
});

it('saves nothing when a part of an import fails', () => {
  const { db, repository } = setup();
  const document = makeDocument(['א', 'ב']);
  document.blocks.push(document.blocks[0]);
  expect(() => repository.publish('a', DEFAULT_DICTIONARY_ID, document, { title: 'a', fileName: 'a' })).toThrow();
  expect(repository.get('a')).toBeNull();
  expect(db.select().from(readerBlock).all()).toEqual([]);
});

it('lists the documents of one dictionary, last read first', () => {
  const { db, repository } = setup();
  db.insert(dictionary).values({ id: 'other', name: 'Other', createdAt: 1 }).run();
  add(repository, 'a');
  add(repository, 'b');
  add(repository, 'c', 'c', 'other');
  expect(repository.list(DEFAULT_DICTIONARY_ID).map(({ id }) => id)).toEqual(['b', 'a']);
  repository.savePosition('a', { blockId: 's1b2', section: 1, token: 0, offset: -3.5, progress: 0.7 });
  repository.savePosition('a', { blockId: 's1b1', section: 1, token: 1, offset: 4, progress: 0.4 });
  expect(repository.list(DEFAULT_DICTIONARY_ID)).toMatchObject([
    { id: 'a', progress: 0.4 },
    { id: 'b', progress: null },
  ]);
  expect(repository.getPosition('a')).toMatchObject({ blockId: 's1b1', token: 1, offset: 4 });
  expect(repository.allIds().sort()).toEqual(['a', 'b', 'c']);
});

it('deletes everything of a document but not the words saved from it', () => {
  const { db, repository } = setup();
  add(repository, 'a');
  add(repository, 'b');
  const words = createVocabularyRepository(db, DEFAULT_DICTIONARY_ID, { newId: () => 'w' });
  words.create({ hebrew: 'אחת', english: 'one', exampleHebrew: '', exampleEnglish: '' }, { allowPartialDuplicate: false });
  for (const id of ['a', 'b']) {
    repository.savePosition(id, { blockId: 's1b1', section: 1, token: 0, offset: 0, progress: 0 });
    repository.addMarks(id, [{ blockId: 's1b1', token: 0, original: 'אחת', value: 'אַחַת' }]);
  }
  repository.remove('a');
  for (const table of [readerState, readerAnnotation]) expect(db.select().from(table).all()).toHaveLength(1);
  expect(db.select().from(readerBlock).all()).toHaveLength(2);
  expect(words.findSide('hebrew', 'אַחַת')).toHaveLength(1);
  // Deleting a dictionary takes its texts along.
  createDictionaryRepository(db, { newId: () => 'other' }).create('Other');
  createDictionaryRepository(db, { newId: () => '' }).remove(DEFAULT_DICTIONARY_ID);
  expect(repository.allIds()).toEqual([]);
});

it('keeps niqqud of one occurrence and replaces it on conflict', () => {
  const { repository } = setup();
  add(repository, 'a');
  repository.addMarks('a', [
    { blockId: 's1b1', token: 0, original: 'אחת', value: 'x' },
    { blockId: 's1b2', token: 0, original: 'שלוש', value: 'שָׁלוֹשׁ' },
  ]);
  repository.addMarks('a', [{ blockId: 's1b1', token: 0, original: 'אחת', value: 'אַחַת' }]);
  expect(repository.marks('a', ['s1b1'])).toEqual([{ blockId: 's1b1', token: 0, original: 'אחת', value: 'אַחַת' }]);
  repository.removeMarks('a', [{ blockId: 's1b1', token: 0 }]);
  expect(repository.marks('a', ['s1b1', 's1b2']).map(({ blockId }) => blockId)).toEqual(['s1b2']);
});

describe('pages of a PDF', () => {
  function withPages() {
    const context = setup();
    context.repository.publish(
      'p',
      DEFAULT_DICTIONARY_ID,
      makeDocument(['טקסט ראשון', '[Page 2]', 'טקסט שלישי'], [
        { page: 1, status: 'text' },
        { page: 2, status: 'missing' },
        { page: 3, status: 'text' },
      ]),
      { title: 'p', fileName: 'p.pdf' }
    );
    return context;
  }
  const blocks = (page: number, text: string) => (revision: number) =>
    finishBlocks(page, [{ kind: 'paragraph', text }], { prefix: pagePrefix(page, revision) });

  it('keeps recognized text apart until it is accepted', () => {
    const { repository } = withPages();
    repository.saveDraft('p', 2, { text: 'סרוק', confidence: 80 });
    expect(repository.pages('p')[1]).toMatchObject({ status: 'missing', draft: { text: 'סרוק', confidence: 80 } });
    expect(repository.blocks('p', ['p2b1'])[0].text).toBe('[Page 2]');
    expect(repository.list(DEFAULT_DICTIONARY_ID)[0].missingPages).toBe(1);

    repository.replacePage('p', 2, 'recognized', blocks(2, 'סרוק'));
    expect(repository.outline('p').map(({ id }) => id)).toEqual(['p1b1', 'p2r1b1', 'p3b1']);
    expect(repository.pages('p')[1]).toMatchObject({ status: 'recognized', revision: 1, draft: null });
    expect(repository.list(DEFAULT_DICTIONARY_ID)[0].missingPages).toBe(0);
  });

  it('never puts old niqqud on new text', () => {
    const { db, repository } = withPages();
    repository.replacePage('p', 2, 'recognized', blocks(2, 'סרוק'));
    const mark = { token: 0, original: 'סרוק', value: 'סָרוּק' };
    repository.addMarks('p', [{ blockId: 'p2r1b1', ...mark }, { blockId: 'p1b1', token: 0, original: 'טקסט', value: 'טֶקְסְט' }]);
    expect(repository.countMarks('p', 2)).toBe(1);
    repository.replacePage('p', 2, 'recognized', blocks(2, 'סרוק'));
    expect(repository.marks('p', ['p2r1b1', 'p2r2b1', 'p1b1']).map(({ blockId }) => blockId)).toEqual(['p1b1']);
    expect(repository.countMarks('p', 2)).toBe(0);
    expect(db.select().from(readerAnnotation).all().map(({ blockId, status }) => [blockId, status])).toContainEqual(['p2r1b1', 'unresolved']);
  });

  it('changes nothing when the new text cannot be saved', () => {
    const { db, repository } = withPages();
    const before = db.select().from(readerBlock).all();
    expect(() => repository.replacePage('p', 1, 'recognized', () => { throw new Error('no'); })).toThrow('no');
    expect(db.select().from(readerBlock).all()).toEqual(before);
    expect(db.select().from(readerPage).all()[0]).toMatchObject({ status: 'text', revision: 0 });
  });
});
