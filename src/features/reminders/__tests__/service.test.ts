import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { dictionary, reviewState } from '@/db/schema';
import { createDictionaryRepository } from '@/features/dictionaries/repository';
import type { TrainingModeId } from '@/features/training/modes';
import { createTrainingRepository } from '@/features/training/repository';
import { createVocabularyRepository } from '@/features/vocabulary/repository';

import type { Reminder } from '../planner';
import { createReminderService, type ReminderPermission } from '../service';
import { DEFAULT_REMINDERS, saveReminderSettings, setMode } from '../settings';

/** Dictionaries A and B with a word each, reminders on for both flashcard modes, at noon. */
function setup() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: 'src/db/migrations' });

  const clock = { now: new Date(2026, 2, 10, 12).getTime() };
  let nextId = 1;
  const deps = { newId: () => `id-${nextId++}`, now: () => clock.now, random: () => 0 };
  for (const id of ['A', 'B']) {
    db.insert(dictionary).values({ id, name: id, createdAt: 0 }).run();
    createVocabularyRepository(db, id, deps).importAll([
      { hebrew: 'סוד', english: `secret ${id}`, exampleHebrew: '', exampleEnglish: '' },
    ]);
  }
  const training = createTrainingRepository(db, deps);
  const train = (dictionaryId: string, mode: TrainingModeId = 'FLASHCARD_HE_EN') => {
    const result = training.startSession({
      mode,
      dictionaryIds: [dictionaryId],
      scope: 'due-new',
      size: null,
      maxNew: null,
      shuffle: false,
      prioritizeOverdue: false,
    });
    if (result.status !== 'started') throw new Error(result.status);
    training.submit(training.getSessionView(result.id)!.current!.item.id, 1, 'correct');
  };

  const waiting = new Map<string, Reminder>();
  const system = { permission: 'granted' as ReminderPermission, writes: 0 };
  const service = createReminderService({
    db,
    now: () => clock.now,
    notifier: {
      getPermission: async () => system.permission,
      requestPermission: async () => system.permission,
      getScheduled: async () => [...waiting].map(([id, reminder]) => ({ id, reminder })),
      schedule: async (reminder) => {
        system.writes++;
        waiting.set(reminder.id, reminder);
      },
      cancel: async (id) => {
        system.writes++;
        waiting.delete(id);
      },
    },
  });
  const settings = setMode(
    setMode(DEFAULT_REMINDERS, 'FLASHCARD_HE_EN', true),
    'FLASHCARD_EN_HE',
    true
  );
  saveReminderSettings(db, settings);
  return { db, deps, clock, train, waiting, system, service, settings };
}

describe('sync', () => {
  it('ignores new words, and never contains the words', async () => {
    const { service, waiting, train } = setup();
    expect(await service.sync()).toBeNull();
    train('A');
    await service.sync();
    expect(waiting.size).toBe(1);
    expect(JSON.stringify([...waiting.values()])).not.toMatch(/secret|סוד/);
  });

  it('changes nothing when nothing changed, also when called twice at once', async () => {
    const { service, system, train } = setup();
    train('A');
    await Promise.all([service.sync(), service.sync()]);
    await service.sync();
    expect(system.writes).toBe(1);
  });

  it('replaces the reminder after a review', async () => {
    const { service, waiting, train, clock } = setup();
    train('A');
    const first = await service.sync();
    clock.now += 2 * 3_600_000;
    train('A');
    const second = await service.sync();
    expect(second!.at).toBeGreaterThan(first!.at);
    expect([...waiting.keys()]).toEqual([second!.id]);
  });

  it('drops a deleted dictionary', async () => {
    const { db, deps, service, waiting, train } = setup();
    train('A');
    train('B');
    expect((await service.sync())!.dictionaryIds).toEqual(['A', 'B']);
    createDictionaryRepository(db, deps).remove('A');
    await service.sync();
    expect([...waiting.values()].map(({ dictionaryIds }) => dictionaryIds)).toEqual([['B']]);
  });

  it('stops for a mode that is turned off, without touching its schedule', async () => {
    const { db, service, waiting, train, settings } = setup();
    train('A');
    train('A', 'FLASHCARD_EN_HE');
    expect((await service.sync())!.modes).toHaveLength(2);
    const before = db.select().from(reviewState).all();

    saveReminderSettings(db, setMode(settings, 'FLASHCARD_EN_HE', false));
    expect((await service.sync())!.modes).toEqual(['FLASHCARD_HE_EN']);
    saveReminderSettings(db, DEFAULT_REMINDERS);
    await service.sync();
    expect(waiting.size).toBe(0);
    expect(db.select().from(reviewState).all()).toEqual(before);
  });

  it('removes everything without permission, and recovers', async () => {
    const { service, waiting, train, system } = setup();
    train('A');
    await service.sync();
    system.permission = 'blocked';
    expect(await service.sync()).toBeNull();
    expect(waiting.size).toBe(0);
    system.permission = 'granted';
    await service.sync();
    expect(waiting.size).toBe(1);
  });
});
