import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { audioAsset, dictionary, sessionItem, setting, trainingSession } from '@/db/schema';
import { createVocabularyRepository } from '@/features/vocabulary/repository';

import { getAudioKey, getTextOfKey, VOICES } from '../assets';
import { SynthesisError, type SynthesisProblem, type SynthesisRequest } from '../google';
import { createSpeechService } from '../service';

const SECRET = 'test-key-that-must-not-leak';

function setup() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: 'src/db/migrations' });
  db.insert(dictionary).values({ id: 'A', name: 'A', createdAt: 0 }).run();
  const files = new Map<string, string>();
  const fake = {
    online: true,
    apiKey: SECRET as string | null,
    problem: null as SynthesisProblem | null,
    damaged: false,
    now: new Date(2026, 11, 25).getTime(),
    requests: [] as SynthesisRequest[],
  };
  let nextId = 1;
  const newId = () => `id-${nextId++}`;
  const create = () =>
    createSpeechService({
      db,
      newId,
      now: () => fake.now,
      isOnline: async () => fake.online,
      keyStore: {
        get: async () => fake.apiKey,
        set: async (value) => void (fake.apiKey = value),
        remove: async () => void (fake.apiKey = null),
      },
      storage: {
        async save(name, audio) {
          if (fake.damaged) throw new Error('cannot open');
          files.set(name, audio);
        },
        getUri: (name) => `file:///speech/${name}`,
        exists: (name) => files.has(name),
        list: () => [...files.keys()],
        remove: (name) => void files.delete(name),
      },
      async synthesize(request) {
        fake.requests.push(request);
        await Promise.resolve();
        if (fake.problem) throw new SynthesisError(fake.problem);
        return `audio of ${request.text} by ${request.voice}`;
      },
    });
  const words = createVocabularyRepository(db, 'A', { newId, now: () => 0 });
  const add = (hebrew: string, exampleHebrew = '') => {
    const result = words.create(
      { hebrew, english: hebrew, exampleHebrew, exampleEnglish: '' },
      { allowPartialDuplicate: true }
    );
    if (result.status !== 'saved') throw new Error(result.status);
    return result.entry.id;
  };
  return { db, files, fake, create, speech: create(), words, add };
}

it('makes a recording once and then plays it offline, also after a restart', async () => {
  const { speech, fake, create } = setup();
  expect(speech.getStatus('שלום')).toEqual({ state: 'none' });
  expect(speech.getUriOfText('שלום')).toBeNull();
  expect(await speech.request('שלום')).toEqual({ state: 'ready' });
  expect(fake.requests).toEqual([{ apiKey: SECRET, text: 'שלום', voice: 'he-IL-Wavenet-A' }]);

  fake.online = false;
  const restarted = create();
  expect(restarted.getStatus(' שלום ')).toEqual({ state: 'ready' });
  expect(restarted.getUriOfText('שלום')).toMatch(/^file:.*\.mp3$/);
  expect(await restarted.request('שלום')).toEqual({ state: 'ready' });
  expect(fake.requests).toHaveLength(1);
  expect(restarted.getUsage()).toMatchObject({ requests: 1, characters: 4 });
});

it('gives the screens a new snapshot for every change', async () => {
  const { speech } = setup();
  const seen = new Set([speech.getSnapshot()]);
  const states: string[] = [];
  speech.subscribe(() => {
    seen.add(speech.getSnapshot());
    states.push(speech.getSnapshot().getStatus('כלב').state);
  });
  expect(speech.getSnapshot()).toBe(speech.getSnapshot());
  await speech.request('כלב');
  expect(states).toEqual(['generating', 'ready']);
  await speech.saveKey('another');
  speech.setVoice(VOICES[1]);
  expect(seen.size).toBe(5);
});

it('sends one request for rapid taps', async () => {
  const { speech, fake } = setup();
  const taps = [speech.request('כלב'), speech.request('כלב '), speech.request('כלב')];
  expect(speech.getStatus('כלב')).toEqual({ state: 'generating' });
  await Promise.all(taps);
  expect(fake.requests).toHaveLength(1);
  expect(speech.getUsage().characters).toBe(3);
});

it('keeps an offline request pending and makes it once when online', async () => {
  const { speech, fake } = setup();
  fake.online = false;
  expect(await speech.request('כלב')).toEqual({ state: 'pending', problem: 'offline' });
  expect(speech.getUriOfText('כלב')).toBeNull();
  await speech.retryPending();
  expect(fake.requests).toHaveLength(0);
  expect(speech.getUsage().requests).toBe(0);

  fake.online = true;
  await Promise.all([speech.retryPending(), speech.retryPending()]);
  await speech.retryPending();
  expect(speech.getStatus('כלב')).toEqual({ state: 'ready' });
  expect(fake.requests).toHaveLength(1);
});

it('queues all texts when offline, and stops a batch at a lasting problem', async () => {
  const { speech, fake } = setup();
  fake.online = false;
  await speech.requestAll(['כלב', 'חתול', 'בית']);
  expect(speech.getStatus('בית')).toEqual({ state: 'pending', problem: 'offline' });
  fake.online = true;
  fake.problem = 'server';
  await speech.retryPending();
  expect(fake.requests).toHaveLength(1);
  fake.problem = 'invalid-key';
  expect(await speech.requestAll(['אחת', 'שתיים'])).toEqual({
    state: 'failed',
    problem: 'invalid-key',
  });
  expect(fake.requests).toHaveLength(2);
  expect(speech.getStatus('שתיים')).toEqual({ state: 'none' });
});

it.each([
  ['network', 'pending', 3],
  ['server', 'pending', 0],
  ['invalid-key', 'failed', 0],
  ['denied', 'failed', 0],
  ['quota', 'failed', 0],
  ['rejected', 'failed', 0],
] as const)('reports %s and counts only what may be charged', async (problem, state, characters) => {
  const { speech, fake } = setup();
  fake.problem = problem;
  expect(await speech.request('כלב')).toEqual({ state, problem });
  expect(speech.getUsage()).toMatchObject({ requests: 1, characters });
  fake.problem = null;
  expect(await speech.request('כלב')).toEqual({ state: 'ready' });
});

it('stops before the monthly limit and starts over next month', async () => {
  const { speech, fake } = setup();
  speech.setMonthlyLimit(5);
  expect(await speech.request('כלב')).toEqual({ state: 'ready' });
  expect(await speech.request('חתול')).toEqual({ state: 'failed', problem: 'limit' });
  expect(fake.requests).toHaveLength(1);
  speech.setMonthlyLimit(5);
  expect(speech.getStatus('חתול')).toEqual({ state: 'none' });
  fake.now = new Date(2027, 0, 1).getTime();
  expect(await speech.request('חתול')).toEqual({ state: 'ready' });
  expect(speech.getUsage()).toEqual({ requests: 1, characters: 4, limit: 5 });
});

it('checks the limit for requests made at the same time', async () => {
  const { speech, fake } = setup();
  speech.setMonthlyLimit(4);
  await Promise.all(['כלב', 'בית', 'ילד'].map((text) => speech.request(text)));
  expect(fake.requests).toHaveLength(1);
});

it('does not mark a damaged file as ready, and leaves other recordings alone', async () => {
  const { speech, fake, files } = setup();
  await speech.request('כלב');
  fake.damaged = true;
  expect(await speech.request('חתול')).toEqual({ state: 'failed', problem: 'unusable' });
  expect(speech.getUriOfText('חתול')).toBeNull();
  expect(speech.getStatus('כלב')).toEqual({ state: 'ready' });
  expect(files.size).toBe(1);
});

it('needs a new recording for another text or voice, and keeps the old one', async () => {
  const { speech, files } = setup();
  await speech.request('ספר');
  expect(speech.getStatus('סֵפֶר')).toEqual({ state: 'none' }); // Niqqud changes the sound.
  speech.setVoice(VOICES[1]);
  expect(speech.getStatus('ספר')).toEqual({ state: 'none' });
  expect(files.size).toBe(1);
  speech.setVoice(VOICES[0]);
  expect(speech.getStatus('ספר')).toEqual({ state: 'ready' });
  expect(getTextOfKey(getAudioKey('א | ב', VOICES[0]))).toBe('א | ב');
});

it('deletes only recordings that nothing needs', async () => {
  const { speech, db, files, add, words } = setup();
  add('כלב', 'הכלב ישן');
  const shared = add('בית');
  await speech.requestAll(['כלב', 'הכלב ישן', 'בית', 'נמחק', 'בשימוש']);
  files.set('leftover.mp3.part', '');
  db.insert(trainingSession)
    .values({ id: 'S', mode: 'AUDIO_DICTATION', status: 'active', startedAt: 0, activeMs: 0, lastActivityAt: 0 })
    .run();
  db.insert(sessionItem)
    .values({
      id: 'I',
      sessionId: 'S',
      vocabularyId: shared,
      mode: 'AUDIO_DICTATION',
      position: 0,
      status: 'pending',
      attempts: 0,
      prompt: getAudioKey('בשימוש', VOICES[0]),
    })
    .run();
  speech.cleanUp();
  const texts = () => db.select().from(audioAsset).all().map(({ text }) => text).sort();
  expect(texts()).toEqual(['כלב', 'הכלב ישן', 'בית', 'בשימוש'].sort());
  expect(files.size).toBe(4);

  // In another voice, the old recording goes only once there is a new one.
  speech.setVoice(VOICES[1]);
  await speech.request('כלב');
  speech.cleanUp();
  expect(texts().filter((text) => text === 'כלב')).toHaveLength(1);
  expect(texts()).toContain('בית');

  words.remove(shared); // Also ends the use by the session.
  speech.cleanUp();
  expect(texts()).toEqual(['כלב', 'הכלב ישן'].sort());
});

it('forgets a recording whose file is gone', async () => {
  const { speech, files, add } = setup();
  add('כלב');
  await speech.request('כלב');
  files.clear();
  expect(speech.getUriOfText('כלב')).toBeNull();
  speech.cleanUp();
  expect(speech.getStatus('כלב')).toEqual({ state: 'none' });
});

it('keeps the key out of the database, the statuses and the logs', async () => {
  const { speech, db, fake } = setup();
  const logs = (['log', 'warn', 'error'] as const).map((name) =>
    jest.spyOn(console, name).mockImplementation(() => {})
  );
  await speech.saveKey(` ${SECRET} `);
  expect(fake.apiKey).toBe(SECRET);
  fake.problem = 'denied';
  await speech.request('כלב');
  await speech.refreshKey();
  expect(speech.hasKey()).toBe(true);
  const stored = JSON.stringify([
    db.select().from(setting).all(),
    db.$client.serialize().toString('latin1'),
    speech.getStatus('כלב'),
    String(new SynthesisError('denied').stack),
  ]);
  expect(stored).not.toContain(SECRET);
  logs.forEach((log) => {
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET);
    log.mockRestore();
  });
  await speech.removeKey();
  expect(speech.hasKey()).toBe(false);
  expect(await speech.request('כלב')).toEqual({ state: 'failed', problem: 'no-key' });
  await speech.saveKey(SECRET);
  expect(speech.getStatus('כלב')).toEqual({ state: 'none' });
});
