import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { attempt, dictionary, reviewEvent, reviewState } from '@/db/schema';
import { setSetting } from '@/db/settings';
import { createReminderService, type Notifier } from '@/features/reminders/service';
import { createVocabularyRepository } from '@/features/vocabulary/repository';
import type { WordForm } from '@/features/vocabulary/word-forms';

import type { TrainingModeId } from '../modes';
import { createTrainingRepository, type TrainingSetup } from '../repository';
import { DAY, HOUR } from '../scheduler';
import { getWritingHint, getWritingPrompt, isRightSpelling } from '../writing';

const phonetic = (value: string, source: string, origin: WordForm['origin'] = 'generated') => ({
  niqqud: null,
  phonetic: { value, origin, source, version: null },
});

function setup() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: 'src/db/migrations' });
  db.insert(dictionary).values({ id: 'A', name: 'A', createdAt: 0 }).run();
  const clock = { now: 1_000 * DAY };
  let nextId = 1;
  const deps = { newId: () => `id-${nextId++}`, now: () => clock.now, random: () => 0 };
  const words = createVocabularyRepository(db, 'A', deps);
  const training = createTrainingRepository(db, deps);
  const draft = (hebrew: string, english: string) => ({
    hebrew,
    english,
    exampleHebrew: '',
    exampleEnglish: '',
  });
  const add = (hebrew: string, english: string, latin?: string) => {
    const forms = latin === undefined ? undefined : phonetic(latin, hebrew);
    const result = words.create(draft(hebrew, english), { forms, allowPartialDuplicate: true });
    if (result.status !== 'saved') throw new Error(result.status);
    return result.entry.id;
  };
  const options = (mode: TrainingModeId = 'PHONETIC_WRITING'): TrainingSetup => ({
    mode,
    dictionaryIds: ['A'],
    scope: 'all',
    size: null,
    maxNew: null,
    shuffle: false,
    prioritizeOverdue: false,
  });
  const start = (mode?: TrainingModeId) => {
    const result = training.startSession(options(mode));
    if (result.status !== 'started') throw new Error(result.status);
    return result.id;
  };
  const current = (id: string) => training.getSessionView(id)!.current!;
  /** Types an answer, graded as on the screen. */
  const write = (id: string, answer: string) => {
    const { item, writing } = current(id);
    const { target, accepted } = writing!;
    const outcome = isRightSpelling(answer, target, accepted) ? 'correct' : 'incorrect';
    expect(training.submit(item.id, item.attempts + 1, outcome, answer)).toBe(true);
    return { outcome, itemId: item.id, number: item.attempts + 1 };
  };
  return { db, clock, words, training, draft, add, options, start, current, write };
}

it('leaves out words without a usable pronunciation, and says how many', () => {
  const { add, words, draft, training, options, start, current } = setup();
  add('כלב', 'dog', 'kélev');
  add('חתול', 'cat');
  add('בית', 'house', 'баит');
  add('ספר', 'book', 'ספר');
  add('שלום', 'peace', '...');
  const changed = add('ילד', 'boy', 'yéled');
  words.update(changed, draft('ילדה', 'girl'));
  expect(training.countWords(options())).toMatchObject({ count: 1, unavailable: 5 });
  const id = start();
  expect(training.getSessionView(id)!.summary.planned).toBe(1);
  expect(current(id).writing).toEqual({
    language: 'hebrew',
    prompt: 'kélev',
    hint: 'dog',
    target: 'כלב',
    accepted: [],
  });
});

it('never uses a manual pronunciation of an earlier spelling', () => {
  const { add, words } = setup();
  const entry = words.get(add('כלב', 'dog', 'kélev'))!;
  expect(getWritingPrompt(entry)).toBe('kélev');
  expect(getWritingPrompt({ ...entry, phoneticOrigin: 'manual', hebrew: 'חתול' })).toBeNull();
});

it('does not give the answer away in the hint', () => {
  expect(getWritingHint({ english: 'dog' })).toBe('dog');
  expect(getWritingHint({ english: 'dog (כלב)' })).toBeNull();
});

it('schedules on its own and leaves the other modes alone', () => {
  const { add, db, clock, start, write, current, training } = setup();
  add('כֶּלֶב', 'dog', 'kélev');
  add('חתול', 'cat', 'khatúl');
  for (const mode of ['FLASHCARD_HE_EN', 'FLASHCARD_EN_HE', 'TEXT_RECOGNITION'] as const) {
    const id = start(mode);
    training.submit(current(id).item.id, 1, 'correct');
    training.endSession(id);
  }
  const others = () =>
    db.select().from(reviewState).all().filter(({ mode }) => mode !== 'PHONETIC_WRITING');
  const before = others();
  expect(before).toHaveLength(3);

  clock.now += 5 * DAY;
  const id = start();
  expect(write(id, 'כלב').outcome).toBe('correct');
  expect(write(id, 'חתל').outcome).toBe('incorrect');
  expect(write(id, 'חתול').outcome).toBe('correct');
  expect(training.getSessionView(id)!.summary).toMatchObject({ firstCorrect: 1, retryCorrect: 1 });
  expect(others()).toEqual(before);
  const own = db.select().from(reviewState).all().filter(({ mode }) => mode === 'PHONETIC_WRITING');
  expect(own).toHaveLength(2);
  expect(own[0]).toMatchObject({ stage: 1, nextReviewAt: clock.now + HOUR });
});

it('shares the skip rule', () => {
  const { add, start, write, current, training } = setup();
  add('כלב', 'dog', 'kélev');
  const id = start();
  for (let i = 0; i < 3; i++) {
    expect(current(id).canSkip).toBe(false);
    write(id, 'קלב');
  }
  expect(training.skip(current(id).item.id)).toBe(true);
  expect(training.getSessionView(id)!.summary.skipped).toBe(1);
});

it('keeps the question of a running session when the word is edited', () => {
  const { add, words, draft, start, current, write, training } = setup();
  const word = add('כלב', 'dog', 'kélev');
  const id = start();
  words.update(word, draft('כלבה', 'dog'), { forms: phonetic('kalbá', 'כלבה') });
  expect(current(id).writing).toMatchObject({ prompt: 'kélev', target: 'כלב' });
  expect(write(id, 'כלב').outcome).toBe('correct');
  expect(training.getSessionView(id)!.session.status).toBe('finished');
  expect(current(start()).writing).toMatchObject({ prompt: 'kalbá', target: 'כלבה' });
});

describe('accepting another spelling', () => {
  it('corrects a first answer, keeps its original outcome, and counts from then on', () => {
    const { add, db, clock, start, write, training } = setup();
    const word = add('שולחן', 'table', 'shulkhán');
    const id = start();
    const { itemId, number, outcome } = write(id, 'שֻׁלחן');
    expect(outcome).toBe('incorrect');
    clock.now += 5000;
    expect(training.acceptAnswer(itemId, number)).toBe(true);
    expect(training.acceptAnswer(itemId, number)).toBe(false);

    const { session, summary } = training.getSessionView(id)!;
    expect(session.status).toBe('finished');
    expect(summary).toMatchObject({ firstCorrect: 1, retryCorrect: 0, attempts: 1 });
    expect(db.select().from(attempt).all()).toMatchObject([
      { outcome: 'incorrect', answer: 'שֻׁלחן', correctedAt: clock.now },
    ]);
    expect(db.select().from(reviewEvent).all()).toMatchObject([{ result: 'first-correct' }]);
    expect(training.getAcceptedSpellings(word, 'שולחן')).toEqual(['שֻׁלחן']);
    expect(write(start(), 'שלחן').outcome).toBe('correct');
  });

  it('counts as a retry after an earlier wrong answer', () => {
    const { add, start, write, training } = setup();
    add('שולחן', 'table', 'shulkhán');
    const id = start();
    write(id, 'כלב');
    const { itemId, number } = write(id, 'שלחן');
    expect(training.acceptAnswer(itemId, number)).toBe(true);
    expect(training.getSessionView(id)!.summary).toMatchObject({ firstCorrect: 0, retryCorrect: 1 });
  });

  it('is not possible without a Hebrew answer or after the next attempt', () => {
    const { add, start, current, write, training } = setup();
    add('שולחן', 'table', 'shulkhán');
    const id = start();
    const { itemId } = write(id, 'table');
    expect(training.acceptAnswer(itemId, 1)).toBe(false);
    training.submit(current(id).item.id, 2, 'incorrect');
    expect(training.acceptAnswer(itemId, 2)).toBe(false);
    write(id, 'שלחן');
    write(id, 'שלחנ');
    expect(training.acceptAnswer(itemId, 3)).toBe(false);
  });

  it('is for one word and one spelling of it, and can be taken back', () => {
    const { add, start, write, training } = setup();
    const word = add('עם', 'with', 'im');
    const other = add('אם', 'if', 'im');
    const id = start();
    const { itemId } = write(id, 'אם');
    training.acceptAnswer(itemId, 1);
    expect(training.getAcceptedSpellings(other, 'אם')).toEqual([]);
    expect(training.getAcceptedSpellings(word, 'עמה')).toEqual([]);
    expect(training.getAcceptedSpellings(word, 'עִם')).toEqual(['אם']);
    training.removeAcceptedSpelling(word, 'עם', 'אם');
    expect(training.getAcceptedSpellings(word, 'עם')).toEqual([]);
  });

  it('is deleted with the word', () => {
    const { add, words, start, write, training } = setup();
    const word = add('שולחן', 'table', 'shulkhán');
    training.acceptAnswer(write(start(), 'שלחן').itemId, 1);
    words.remove(word);
    expect(training.getAcceptedSpellings(word, 'שולחן')).toEqual([]);
  });
});

it('reminds only of words that can still be asked', async () => {
  const { add, db, clock, words, draft, start, write } = setup();
  const word = add('כלב', 'dog', 'kélev');
  write(start(), 'כלב');
  setSetting(db, 'reminders', JSON.stringify({ modes: { PHONETIC_WRITING: true } }));
  const notifier: Notifier = {
    getPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    getScheduled: async () => [],
    schedule: async () => {},
    cancel: async () => {},
  };
  const service = createReminderService({ db, notifier, now: () => clock.now });
  expect((await service.sync())?.modes).toEqual(['PHONETIC_WRITING']);
  words.update(word, draft('כלבה', 'dog'));
  expect(await service.sync()).toBeNull();
});
