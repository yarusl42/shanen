import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { attempt, audioAsset, dictionary, reviewEvent, reviewState } from '@/db/schema';
import { setSetting } from '@/db/settings';
import { createReminderService, type Notifier } from '@/features/reminders/service';
import { getAudioKey, VOICES } from '@/features/speech/assets';
import { createVocabularyRepository } from '@/features/vocabulary/repository';

import { TRAINING_MODES, type TrainingModeId } from '../modes';
import { createTrainingRepository, type TrainingSetup } from '../repository';
import { DAY } from '../scheduler';
import { canAccept, isRightAnswer, isRightTranslation } from '../writing';

const AUDIO_MODES = ['LISTENING_TRANSLATION', 'AUDIO_DICTATION', 'LISTENING_RECOGNITION'] as const;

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
  const record = (text: string, voice = VOICES[0]) =>
    db
      .insert(audioAsset)
      .values({ key: getAudioKey(text, voice), text, voice, fileName: `${nextId++}.mp3`, createdAt: 0 })
      .onConflictDoNothing()
      .run();
  const add = (hebrew: string, english: string, recorded = true) => {
    const result = words.create(draft(hebrew, english), { allowPartialDuplicate: true });
    if (result.status !== 'saved') throw new Error(result.status);
    if (recorded) record(hebrew);
    return result.entry.id;
  };
  const options = (mode: TrainingModeId, scope: TrainingSetup['scope'] = 'all'): TrainingSetup => ({
    mode,
    dictionaryIds: ['A'],
    scope,
    size: null,
    maxNew: null,
    shuffle: false,
    prioritizeOverdue: false,
  });
  const start = (mode: TrainingModeId) => {
    const result = training.startSession(options(mode));
    if (result.status !== 'started') throw new Error(result.status);
    return result.id;
  };
  const current = (id: string) => training.getSessionView(id)!.current!;
  const write = (id: string, answer: string) => {
    const { item, writing } = current(id);
    const { language, target, accepted } = writing!;
    const outcome = isRightAnswer(language, answer, target, accepted) ? 'correct' : 'incorrect';
    expect(training.submit(item.id, item.attempts + 1, outcome, answer)).toBe(true);
    return { outcome, itemId: item.id, number: item.attempts + 1 };
  };
  return { db, clock, words, training, draft, add, record, options, start, current, write };
}

it('has exactly the seven modes, with their permanent ids', () => {
  expect(TRAINING_MODES.map(({ id }) => id)).toEqual([
    'FLASHCARD_HE_EN',
    'FLASHCARD_EN_HE',
    'TEXT_RECOGNITION',
    'PHONETIC_WRITING',
    ...AUDIO_MODES,
  ]);
});

describe('isRightTranslation', () => {
  it.each([
    ['dog', 'dog'],
    [' DOG! ', 'dog'],
    ['run', '(to) run; a jog'],
    ['a jog', '(to) run; a jog'],
    ['to run, jog', '(to) run; a jog'],
    ['ice cream', 'ice-cream'],
    ['dont', 'don’t'],
    ['don  t'.replace('  ', "'"), 'don’t'],
  ])('accepts %j for %j', (answer, target) => {
    expect(isRightTranslation(answer, target, [])).toBe(true);
  });

  it.each([
    ['hound', 'dog'],
    ['dogs', 'dog'],
    ['do', 'dog'],
    ['dog, cat', 'dog'],
    ['cream', 'ice-cream'],
    ['', 'dog'],
    ['?!', '?!'],
  ])('does not accept %j for %j', (answer, target) => {
    expect(isRightTranslation(answer, target, [])).toBe(false);
  });

  it('accepts saved equivalents', () => {
    expect(isRightTranslation('hound', 'dog', ['hound'])).toBe(true);
    expect(canAccept('hound', 'english')).toBe(true);
    expect(canAccept('כלב', 'english')).toBe(false);
    expect(canAccept('...', 'english')).toBe(false);
    expect(canAccept('hound', 'hebrew')).toBe(false);
  });
});

it.each(AUDIO_MODES)('%s leaves out words without a recording, which stay due', (mode) => {
  const { db, training, add, options, start, record } = setup();
  add('כלב', 'dog');
  add('חתול', 'cat');
  const silent = add('בית', 'house', false);
  const due = { stage: 2, nextReviewAt: 0, lastReviewedAt: 0 };
  db.insert(reviewState).values({ vocabularyId: silent, mode, ...due }).run();
  expect(training.countWords(options(mode))).toEqual({
    count: 2,
    unavailable: 0,
    withoutAudio: ['בית'],
  });
  expect(training.startSession(options(mode, 'due'))).toEqual({ status: 'empty' });
  const id = start(mode);
  expect(training.getSessionView(id)!.summary.planned).toBe(2);
  training.endSession(id);
  expect(training.getWordProgress(silent)).toMatchObject([due]);
  record('בית');
  expect(training.countWords(options(mode))).toMatchObject({ count: 3, withoutAudio: [] });
});

it('needs a recording in the current voice and of the current text', () => {
  const { db, training, words, draft, add, options } = setup();
  const id = add('כלב', 'dog');
  const count = () => training.countWords(options('AUDIO_DICTATION'));
  setSetting(db, 'speechVoice', VOICES[1]);
  expect(count()).toMatchObject({ count: 0, withoutAudio: ['כלב'] });
  setSetting(db, 'speechVoice', VOICES[0]);
  expect(count().count).toBe(1);
  words.update(id, draft('כלבה', 'dog'));
  expect(count()).toMatchObject({ count: 0, withoutAudio: ['כלבה'] });
});

it('asks for one recording for words written the same', () => {
  const { training, add, options } = setup();
  add('ספר', 'book', false);
  add('ספר', 'barber', false);
  expect(training.countWords(options('LISTENING_TRANSLATION')).withoutAudio).toEqual(['ספר']);
});

it.each(AUDIO_MODES)('%s gives nothing away with the task, and advances only itself', (mode) => {
  const { db, training, add, start, current } = setup();
  const dog = add('כלב', 'dog');
  add('חתול', 'cat');
  const id = start(mode);
  const { item, audio, writing } = current(id);
  expect(audio).toEqual({ key: getAudioKey('כלב', VOICES[0]), text: 'כלב' });
  // What the screen shows before an answer besides the play button.
  if (writing) expect(writing).toMatchObject({ prompt: null, hint: null });
  expect(db.select().from(reviewState).all()).toEqual([]);
  training.submit(item.id, 1, 'correct');
  expect(training.getWordProgress(dog)).toMatchObject([{ mode, stage: 1 }]);
});

it('keeps the recording and the answer of a running session', () => {
  const { db, words, draft, add, start, current, write } = setup();
  const id = add('כלב', 'dog');
  const session = start('AUDIO_DICTATION');
  words.update(id, draft('חתול', 'cat'));
  setSetting(db, 'speechVoice', VOICES[1]);
  expect(current(session).audio!.key).toBe(getAudioKey('כלב', VOICES[0]));
  expect(write(session, 'כלב').outcome).toBe('correct');
});

it('accepts translations saved for a word that sounds the same, but no others', () => {
  const { add, start, write, current } = setup();
  add('ספר', 'book');
  add('ספר', 'barber');
  add('סֵפֶר', 'volume');
  const session = start('LISTENING_TRANSLATION');
  expect(current(session).writing!.accepted).toEqual(['barber']);
  expect(write(session, 'volume').outcome).toBe('incorrect');
});

it('lets the user accept a translation, once and with a record of it', () => {
  const { db, training, add, start, write } = setup();
  const dog = add('כלב', 'dog');
  const first = start('LISTENING_TRANSLATION');
  const { outcome, itemId, number } = write(first, 'Hound');
  expect(outcome).toBe('incorrect');
  expect(training.acceptAnswer(itemId, number)).toBe(true);
  expect(training.acceptAnswer(itemId, number)).toBe(false);
  expect(db.select().from(attempt).all()).toMatchObject([
    { outcome: 'incorrect', answer: 'Hound', correctedAt: expect.any(Number) },
  ]);
  expect(db.select().from(reviewEvent).all()).toMatchObject([{ result: 'first-correct' }]);
  expect(training.getAcceptedSpellings(dog, 'dog')).toEqual(['Hound']);
  expect(training.getAcceptedSpellings(dog, 'כלב')).toEqual([]);
  expect(write(start('LISTENING_TRANSLATION'), 'hound').outcome).toBe('correct');
  training.removeAcceptedSpelling(dog, 'dog', 'hound');
  expect(training.getAcceptedSpellings(dog, 'dog')).toEqual([]);
});

it('compares dictation like the other writing mode', () => {
  const { add, start, write } = setup();
  add('כֶּלֶב', 'dog');
  expect(write(start('AUDIO_DICTATION'), ' כלב ').outcome).toBe('correct');
  expect(write(start('AUDIO_DICTATION'), 'קלב').outcome).toBe('incorrect');
});

it('offers only fair choices, and none in a dictionary that is too small', () => {
  const { training, add, options, start, current } = setup();
  add('כלב', 'dog');
  const only = training.countWords(options('LISTENING_RECOGNITION'));
  expect(only).toEqual({ count: 0, unavailable: 1, withoutAudio: [] });
  add('כלב', 'hound');
  expect(training.countWords(options('LISTENING_RECOGNITION')).count).toBe(0);
  add('חתול', 'cat', false); // Needs no recording to be a wrong answer.
  const { choices } = current(start('LISTENING_RECOGNITION'));
  expect(choices.map(({ label }) => label).sort()).toEqual(['cat', 'dog']);
});

it('leaves out a word whose recording cannot be played, without a review', () => {
  const { db, training, add, start, current } = setup();
  const dog = add('כלב', 'dog');
  add('חתול', 'cat');
  const session = start('AUDIO_DICTATION');
  training.leaveOut(current(session).item.id);
  expect(training.getSessionView(session)!.summary).toMatchObject({ planned: 1, skipped: 0 });
  expect(training.getWordProgress(dog)).toEqual([]);
  expect(db.select().from(reviewEvent).all()).toEqual([]);
  training.leaveOut(current(session).item.id);
  expect(training.getSessionView(session)).toMatchObject({
    current: null,
    session: { status: 'finished' },
  });
});

it('reminds only of words that can be played', async () => {
  const { db, clock, add, record } = setup();
  const mode = 'AUDIO_DICTATION';
  const silent = add('בית', 'house', false);
  db.insert(reviewState)
    .values({ vocabularyId: silent, mode, stage: 1, nextReviewAt: clock.now - DAY, lastReviewedAt: 0 })
    .run();
  setSetting(
    db,
    'reminders',
    JSON.stringify({ modes: { [mode]: true }, hour: 9, minute: 0 })
  );
  const scheduled: string[] = [];
  const notifier: Notifier = {
    getPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    getScheduled: async () => [],
    schedule: async ({ id }) => void scheduled.push(id),
    cancel: async () => {},
  };
  const reminders = createReminderService({ db, notifier, now: () => clock.now });
  await reminders.sync();
  expect(scheduled).toEqual([]);
  record('בית');
  await reminders.sync();
  expect(scheduled.length).toBeGreaterThan(0);
});
