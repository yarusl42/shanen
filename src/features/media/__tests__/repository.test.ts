import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { dictionary, vocabulary } from '@/db/schema';

import { createMediaRepository, matchWords, type NewMedia } from '../repository';

const FILE: NewMedia = {
  id: 'm', dictionaryId: 'a', title: ' סרט ', kind: 'video', fileName: 'a.mp4', bytes: 5, durationMs: 60_000, language: 'he',
  address: 'content://a/1', thumbnail: null,
};

function setup() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: 'src/db/migrations' });
  db.insert(dictionary).values([{ id: 'a', name: 'A', createdAt: 1 }, { id: 'b', name: 'B', createdAt: 2 }]).run();
  db.insert(vocabulary)
    .values({ id: 'w', dictionaryId: 'a', hebrew: 'שלום', english: 'peace', hebrewNormalized: 'שלום', englishNormalized: 'peace', createdAt: 1, updatedAt: 1 })
    .run();
  const repository = createMediaRepository(db, { now: () => 7 });
  repository.add(FILE);
  return { db, repository };
}
const heard = (start: number, text: string) => ({ start, end: start + 900, text });
const mark = (blockId: string, token: number, original: string, value: string) => ({ blockId, token, original, value });

it('matches words by their order', () => {
  expect(matchWords('אני הלכתי לשוק', 'אתמול אני הלכתי אל השוק')).toEqual([1, 2, undefined]);
  expect(matchWords('כן כן', 'כן')).toHaveLength(2);
  expect(matchWords('א', '')).toEqual([undefined]);
});

it('belongs to one dictionary, and goes with it', () => {
  const { db, repository } = setup();
  expect(repository.list('a').map(({ id, title, status }) => [id, title, status])).toEqual([['m', 'סרט', 'none']]);
  expect(repository.list('b')).toEqual([]);
  repository.setText('m', [heard(0, 'שלום')], 'v', 'he');
  db.delete(vocabulary).run(); // A dictionary with words cannot be deleted.
  db.delete(dictionary).run();
  expect(repository.allIds()).toEqual([]);
  expect(repository.segments('m')).toEqual([]);
});

it('replaces the whole text, in the order of its times', () => {
  const { repository } = setup();
  expect(repository.setText('m', [heard(5000, 'ב'), heard(1000, 'א')], 'v', 'he')).toBe(true);
  repository.addMarks('m', [mark('t1000', 0, 'א', 'אָ')]);
  repository.savePosition('m', 5000, 3);
  expect(repository.segments('m').map(({ id, text }) => [id, text])).toEqual([['t1000', 'א'], ['t5000', 'ב']]);
  repository.setText('m', [heard(1000, 'new')], 'w', 'en');
  expect(repository.segments('m').map(({ id, text }) => [id, text])).toEqual([['t1000', 'new']]);
  expect(repository.marks('m', ['t1000'])).toEqual([]);
  expect(repository.get('m')).toMatchObject({ status: 'done', transcribedMs: 1900, model: 'w', language: 'en', positionMs: 0, positionToken: 0 });
  expect(repository.setText('gone', [heard(0, 'א')], 'v', 'he')).toBe(false);
});

it('corrects a segment without losing its time, source or niqqud', () => {
  const { repository } = setup();
  repository.setText('m', [heard(1000, 'אני הלכתי לשוק'), heard(3000, 'שלום')], 'v', 'he');
  repository.addMarks('m', [mark('t1000', 1, 'הלכתי', 'הָלַכְתִּי'), mark('t1000', 2, 'לשוק', 'לַשּׁוּק'), mark('t3000', 0, 'שלום', 'שָׁלוֹם')]);
  repository.correct('m', 't1000', ' אתמול  אני הלכתי לבית ');
  expect(repository.segments('m')[0]).toMatchObject({
    id: 't1000', startMs: 1000, endMs: 1900, text: 'אתמול אני הלכתי לבית', recognized: 'אני הלכתי לשוק',
  });
  expect(repository.marks('m', ['t1000', 't3000'])).toEqual([mark('t1000', 2, 'הלכתי', 'הָלַכְתִּי'), mark('t3000', 0, 'שלום', 'שָׁלוֹם')]);
  expect(repository.countChanges('m')).toBe(3);

  repository.correct('m', 't1000', 'אני הלכתי לשוק');
  expect(repository.segments('m')[0].recognized).toBeNull();
  repository.correct('m', 't1000', ' ');
  expect(repository.segments('m').map(({ id }) => id)).toEqual(['t3000']);
  repository.removeMarks('m', [{ blockId: 't3000', token: 0 }]);
  expect(repository.marks('m', ['t3000'])).toEqual([]);
});

it('keeps a word when its recording is deleted', () => {
  const { db, repository } = setup();
  repository.setSource({ vocabularyId: 'w', mediaId: 'm', startMs: 1, endMs: 2 });
  repository.setSource({ vocabularyId: 'w', mediaId: 'm', startMs: 3, endMs: 4 });
  expect(repository.getSource('w')).toEqual({ mediaId: 'm', startMs: 3, endMs: 4 });
  expect(repository.countWords('m')).toBe(1);
  repository.remove('m');
  expect(repository.getSource('w')).toBeNull();
  expect(db.select().from(vocabulary).all()).toHaveLength(1);
});

it('changes only what is opened when the origin is edited', () => {
  const { repository } = setup();
  repository.setText('m', [heard(0, 'שלום')], 'v', 'he');
  expect(repository.get('m')?.origin).toBe('content://a/1');
  const before = repository.get('m');
  repository.edit('m', { title: ' חדש ', origin: 'https://b.org' });
  expect(repository.get('m')).toEqual({ ...before, title: 'חדש', origin: 'https://b.org' });
  expect(repository.segments('m')).toHaveLength(1);
  expect(['content://a/1', 'https://b.org', 'x'].map(repository.usesAddress)).toEqual([true, true, false]);
});
