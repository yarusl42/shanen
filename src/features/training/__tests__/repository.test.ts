import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { attempt, dictionary, reviewEvent, reviewState, sessionItem } from '@/db/schema';
import { createDictionaryRepository } from '@/features/dictionaries/repository';
import { createVocabularyRepository } from '@/features/vocabulary/repository';

import { createTrainingRepository, type TrainingSetup } from '../repository';
import { DAY, DEFAULT_LADDER, HOUR } from '../scheduler';

/** Dictionaries A (a0, a1, …) and B on in-memory SQLite, with a clock that only moves by hand. */
function setup(wordsInA = 1, wordsInB = 0) {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: 'src/db/migrations' });

  const clock = { now: 1_000 * DAY };
  let nextId = 1;
  const deps = { newId: () => `id-${nextId++}`, now: () => clock.now, random: () => 0 };
  const fill = (id: string, count: number) => {
    db.insert(dictionary).values({ id, name: id, createdAt: 0 }).run();
    const words = createVocabularyRepository(db, id, deps);
    words.importAll(
      Array.from({ length: count }, (_, i) => ({
        hebrew: `מילה ${i}`,
        english: `${id}${i}`,
        exampleHebrew: '',
        exampleEnglish: '',
      }))
    );
    return words;
  };
  const words = fill('A', wordsInA);
  fill('B', wordsInB);

  const training = createTrainingRepository(db, deps);
  const start = (options: Partial<TrainingSetup> = {}) => {
    const result = training.startSession({
      mode: 'FLASHCARD_HE_EN',
      dictionaryIds: ['A'],
      scope: 'due-new',
      size: null,
      maxNew: null,
      shuffle: false,
      prioritizeOverdue: false,
      ...options,
    });
    if (result.status !== 'started') throw new Error(result.status);
    return result.id;
  };
  const current = (id: string) => training.getSessionView(id)!.current!;
  /** Answers the card on screen. */
  const answer = (id: string, outcome: 'correct' | 'incorrect') => {
    const { item, entry } = current(id);
    expect(training.submit(item.id, item.attempts + 1, outcome)).toBe(true);
    return entry.english;
  };
  const stateOf = (mode = 'FLASHCARD_HE_EN') =>
    db
      .select()
      .from(reviewState)
      .all()
      .find((state) => state.mode === mode);
  return { db, clock, deps, words, training, start, current, answer, stateOf };
}

describe('scheduling', () => {
  it('schedules +1 hour, then +1 day, and keeps overdue words due', () => {
    const { clock, start, answer, stateOf, training } = setup();
    answer(start(), 'correct');
    expect(stateOf()).toMatchObject({ stage: 1, nextReviewAt: clock.now + HOUR });

    clock.now += 50 * DAY;
    answer(start({ scope: 'due' }), 'correct');
    expect(stateOf()).toMatchObject({ stage: 2, nextReviewAt: clock.now + DAY });
    expect(training.getActiveSessionId()).toBeNull();
  });

  it('keeps the two directions independent', () => {
    const { start, answer, stateOf } = setup();
    answer(start(), 'correct');
    expect(stateOf('FLASHCARD_EN_HE')).toBeUndefined();
    answer(start({ mode: 'FLASHCARD_EN_HE', scope: 'new' }), 'incorrect');
    expect(stateOf('FLASHCARD_HE_EN')?.stage).toBe(1);
  });

  it('counts wrong, wrong, correct as a failed first attempt, due in one day', () => {
    const { db, clock, start, answer, stateOf, training } = setup();
    const id = start();
    answer(id, 'incorrect');
    answer(id, 'incorrect');
    answer(id, 'correct');
    expect(stateOf()).toMatchObject({ stage: 2, nextReviewAt: clock.now + DAY });
    expect(training.getSessionView(id)).toMatchObject({
      session: { status: 'finished' },
      current: null,
      summary: { firstCorrect: 0, retryCorrect: 1, completed: 1, attempts: 3, successRate: 0 },
    });
    expect(db.select().from(reviewEvent).all()).toMatchObject([
      { kind: 'scheduled', result: 'retry-correct', oldStage: 0, newStage: 2 },
    ]);
  });

  it('does not let early practice change the schedule', () => {
    const { db, start, answer, current, stateOf } = setup();
    answer(start(), 'correct');
    const before = stateOf();
    const id = start({ scope: 'all' });
    expect(current(id).practice).toBe(true);
    answer(id, 'correct');
    expect(stateOf()).toEqual(before);
    expect(db.select().from(reviewEvent).all().map(({ kind }) => kind)).toEqual([
      'scheduled',
      'practice',
    ]);
  });
});

describe('skipping', () => {
  it('is possible after three wrong answers and leaves the word due', () => {
    const { clock, start, answer, current, training, stateOf } = setup();
    const id = start();
    for (let i = 0; i < 3; i++) {
      expect(current(id).canSkip).toBe(false);
      expect(training.skip(current(id).item.id)).toBe(false);
      answer(id, 'incorrect');
    }
    expect(current(id).canSkip).toBe(true);
    answer(id, 'incorrect');
    expect(training.skip(current(id).item.id)).toBe(true);
    expect(stateOf()).toMatchObject({ stage: 0, nextReviewAt: clock.now });
    expect(training.getSessionView(id)?.summary).toMatchObject({ skipped: 1, completed: 0 });
    expect(current(start({ scope: 'due' })).entry.english).toBe('A0');
  });
});

describe('sessions', () => {
  it('uses only the chosen dictionaries and scope', () => {
    const { start, training } = setup(2, 3);
    const planned = (id: string) => {
      const count = training.getSessionView(id)!.summary.planned;
      training.endSession(id);
      return count;
    };
    expect(planned(start())).toBe(2);
    expect(planned(start({ dictionaryIds: ['A', 'B'] }))).toBe(5);
    expect(() => start({ dictionaryIds: [] })).toThrow('empty');
    expect(() => start({ scope: 'due' })).toThrow('empty');
  });

  it('brings a wrong word back after two others', () => {
    const { start, answer } = setup(4);
    const id = start();
    answer(id, 'incorrect');
    expect(['correct', 'correct', 'correct', 'correct'].map((o) => answer(id, o as 'correct'))).toEqual(
      ['A1', 'A2', 'A0', 'A3']
    );
  });

  it('ignores a repeated tap', () => {
    const { db, start, current, training } = setup(2);
    const id = start();
    const { item } = current(id);
    expect(training.submit(item.id, 1, 'incorrect')).toBe(true);
    expect(training.submit(item.id, 1, 'incorrect')).toBe(false);
    expect(training.submit(item.id, 2, 'correct')).toBe(true);
    expect(training.submit(item.id, 3, 'correct')).toBe(false);
    expect(db.select().from(attempt).all()).toHaveLength(2);
    expect(db.select().from(reviewEvent).all()).toHaveLength(1);
  });

  it('resumes after a restart with its counts, and excludes the time away', () => {
    const { db, deps, clock, start, answer } = setup(3);
    const id = start();
    clock.now += 10_000;
    answer(id, 'incorrect');
    clock.now += 2 * DAY;

    const restarted = createTrainingRepository(db, deps);
    expect(restarted.getActiveSessionId()).toBe(id);
    restarted.resumeSession(id);
    clock.now += 5_000;
    while (restarted.getSessionView(id)!.current) answer(id, 'correct');
    expect(restarted.getSessionView(id)).toMatchObject({
      session: { status: 'finished', activeMs: 15_000 },
      summary: { planned: 3, firstCorrect: 2, retryCorrect: 1, attempts: 4 },
    });
  });

  it('allows one active session, and ends early without touching unfinished words', () => {
    const { db, start, answer, training } = setup(3);
    const id = start();
    expect(() => start()).toThrow('already-active');
    answer(id, 'incorrect');
    training.endSession(id);
    expect(training.getSessionView(id)).toMatchObject({
      session: { status: 'ended' },
      current: null,
      summary: { attempted: 1, unfinished: 3, successRate: 0 },
    });
    expect(db.select().from(reviewState).all()).toEqual([]);
  });
});

describe('deleting words', () => {
  it('removes their training data and closes a session left empty', () => {
    const { db, start, answer, training, words } = setup(2);
    const id = start();
    answer(id, 'correct');
    for (const word of words.search('')) words.remove(word.id);
    expect(training.getActiveSessionId()).toBeNull();
    expect(training.getSessionView(id)?.summary).toMatchObject({
      planned: 0,
      completionRate: null,
    });
    for (const table of [reviewState, reviewEvent, sessionItem, attempt]) {
      expect(db.select().from(table).all()).toEqual([]);
    }
  });

  it('works for a whole dictionary', () => {
    const { db, deps, start, answer } = setup(1, 1);
    answer(start({ dictionaryIds: ['A', 'B'] }), 'correct');
    expect(createDictionaryRepository(db, deps).remove('A')).toBe('removed');
    expect(db.select().from(reviewState).all()).toEqual([]);
    expect(db.select().from(sessionItem).all()).toHaveLength(1);
  });
});

describe('interval settings', () => {
  it('applies to future reviews only', () => {
    const { clock, start, answer, stateOf, training } = setup();
    answer(start(), 'correct');
    const dueAt = stateOf()!.nextReviewAt;
    const ladder = DEFAULT_LADDER.map((ms) => ms / 2);
    training.setLadder(ladder);
    expect(training.getLadder()).toEqual(ladder);
    expect(stateOf()!.nextReviewAt).toBe(dueAt);

    clock.now = dueAt;
    answer(start(), 'correct');
    expect(stateOf()!.nextReviewAt).toBe(clock.now + DAY / 2);
    expect(() => training.setLadder([1])).toThrow();
  });
});

describe('text recognition', () => {
  const RECOGNITION = { mode: 'TEXT_RECOGNITION' } as const;

  it('schedules on its own and leaves the flashcards alone', () => {
    const { db, clock, start, answer, stateOf } = setup(4);
    const flashcards = start();
    for (let i = 0; i < 4; i++) answer(flashcards, 'correct');
    const before = db.select().from(reviewState).all();

    const id = start({ ...RECOGNITION, scope: 'new', size: 1 });
    answer(id, 'incorrect');
    answer(id, 'correct');
    expect(stateOf('TEXT_RECOGNITION')).toMatchObject({ stage: 2, nextReviewAt: clock.now + DAY });
    expect(db.select().from(reviewState).all().filter(({ mode }) => mode !== RECOGNITION.mode)).toEqual(
      before
    );
  });

  it('shares the skip rule', () => {
    const { start, answer, current, training } = setup(2);
    const id = start({ ...RECOGNITION, size: 1 });
    for (let i = 0; i < 3; i++) {
      expect(current(id).canSkip).toBe(false);
      answer(id, 'incorrect');
    }
    expect(training.skip(current(id).item.id)).toBe(true);
    expect(training.getSessionView(id)?.summary).toMatchObject({ skipped: 1, firstCorrect: 0 });
  });

  it('keeps the choices of an attempt over a restart and renews them for the next one', () => {
    const { db, deps, start, answer, current } = setup(6);
    const id = start({ ...RECOGNITION, size: 1 });
    const { choices, entry } = current(id);
    expect(choices).toHaveLength(4);
    expect(choices.filter((choice) => choice.id === entry.id)).toEqual([
      { id: entry.id, label: entry.english },
    ]);
    const restarted = createTrainingRepository(db, { ...deps, random: () => 0.9 });
    expect(restarted.getSessionView(id)!.current!.choices).toEqual(choices);

    answer(id, 'incorrect');
    expect(restarted.getSessionView(id)!.current!.choices).not.toEqual(choices);
  });

  it('takes choices from the chosen dictionaries only', () => {
    const { start, current } = setup(2, 5);
    const labels = current(start(RECOGNITION)).choices.map(({ label }) => label);
    expect(labels.sort()).toEqual(['A0', 'A1']);
  });

  it('leaves out words without a fair wrong answer, and says how many', () => {
    const { training, start } = setup(1, 1);
    const options = {
      ...RECOGNITION,
      dictionaryIds: ['A', 'B'],
      scope: 'due-new',
      size: null,
      maxNew: null,
      shuffle: false,
      prioritizeOverdue: false,
    } as const;
    // Both dictionaries translate the same Hebrew word, so neither translation is wrong.
    expect(training.countWords({ ...options, dictionaryIds: ['A', 'B'] })).toMatchObject({
      count: 0,
      unavailable: 2,
    });
    expect(() => start(RECOGNITION)).toThrow('empty');
    expect(
      training.countWords({ ...options, dictionaryIds: ['A'], mode: 'FLASHCARD_HE_EN' })
    ).toMatchObject({ count: 1, unavailable: 0 });
  });

  it('drops a word that loses its last wrong answer during the session', () => {
    const { start, current, words, training } = setup(2);
    const id = start(RECOGNITION);
    const other = current(id).choices.find((choice) => choice.id !== current(id).entry.id)!;
    words.remove(other.id);
    expect(training.getSessionView(id)).toMatchObject({
      session: { status: 'finished' },
      current: null,
      summary: { planned: 0 },
    });
    expect(training.getActiveSessionId()).toBeNull();
  });
});
