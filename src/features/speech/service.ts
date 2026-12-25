import { and, eq, inArray } from 'drizzle-orm';

import {
  audioAsset,
  audioRequest,
  sessionItem,
  speechUsage,
  trainingSession,
  vocabulary,
} from '@/db/schema';
import { getSetting, setSetting } from '@/db/settings';
import type { AppDatabase } from '@/db/types';

import { getAudioKey, getVoice, toSpeechText, VOICES } from './assets';
import { SynthesisError, type SynthesisProblem, type SynthesisRequest } from './google';

export type SpeechProblem =
  | SynthesisProblem
  | 'offline'
  | 'no-key'
  /** The app's own monthly limit. */
  | 'limit'
  /** The recording could not be saved or opened. */
  | 'unusable';

export type SpeechStatus =
  | { state: 'none' | 'ready' | 'generating' }
  /** `pending` is tried again by itself when the phone is online, `failed` only on request. */
  | { state: 'pending' | 'failed'; problem: SpeechProblem };

/** The recordings on the device. Replaced by a fake in tests. */
export type AudioStorage = {
  /** Saves completely or not at all, and only a recording that can be opened. */
  save(fileName: string, base64: string): Promise<void>;
  getUri(fileName: string): string;
  exists(fileName: string): boolean;
  list(): string[];
  remove(fileName: string): void;
};

/** Encrypted by the system. The value is only ever read to send a request. */
export type KeyStore = {
  get(): Promise<string | null>;
  set(apiKey: string): Promise<void>;
  remove(): Promise<void>;
};

export type SpeechUsage = { requests: number; characters: number; limit: number };

export const DEFAULT_MONTHLY_LIMIT = 50_000;

/** Longer texts are not vocabulary. Google's own limit is 5,000 bytes. */
const MAX_CHARACTERS = 1_000;

/** Solved by waiting. Everything else needs the user. */
const TEMPORARY: SpeechProblem[] = ['offline', 'network', 'server'];

export type SpeechService = ReturnType<typeof createSpeechService>;
export type SpeechSnapshot = ReturnType<SpeechService['getSnapshot']>;

const countCharacters = (text: string) => Array.from(text).length;

const getMonth = (timestamp: number) => {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/** Hebrew speech: made once with Google Cloud on request, then played from the device. */
export function createSpeechService({
  db,
  storage,
  keyStore,
  synthesize,
  isOnline,
  newId,
  now = Date.now,
}: {
  db: AppDatabase;
  storage: AudioStorage;
  keyStore: KeyStore;
  synthesize: (request: SynthesisRequest) => Promise<string>;
  isOnline: () => Promise<boolean>;
  newId: () => string;
  now?: () => number;
}) {
  const listeners = new Set<() => void>();
  /** Null until it is known. The key itself is never given out. */
  let hasKey: boolean | null = null;
  const running = new Map<string, Promise<SpeechStatus>>();
  // Requests go out one after the other, so that the limit is checked against the latest count.
  let last: Promise<unknown> = Promise.resolve();

  /**
   * What the screens show. A new object after every change, because the React Compiler keeps the
   * result of a call for as long as the object it is called on stays the same.
   */
  const reader = { getStatus, hasKey: () => hasKey, getVoice: () => getVoice(db), getUsage };
  let snapshot = { ...reader };

  function changed() {
    snapshot = { ...reader };
    listeners.forEach((listener) => listener());
  }

  const getAsset = (key: string) =>
    db.select().from(audioAsset).where(eq(audioAsset.key, key)).all().at(0) ?? null;

  function getUsage(): SpeechUsage {
    const [row] = db
      .select()
      .from(speechUsage)
      .where(eq(speechUsage.month, getMonth(now())))
      .all();
    const stored = Number(getSetting(db, 'speechMonthlyLimit') ?? DEFAULT_MONTHLY_LIMIT);
    return {
      requests: row?.requests ?? 0,
      characters: row?.characters ?? 0,
      limit: Number.isInteger(stored) && stored >= 0 ? stored : DEFAULT_MONTHLY_LIMIT,
    };
  }

  function getStatus(text: string): SpeechStatus {
    const key = getAudioKey(text, getVoice(db));
    if (running.has(key)) return { state: 'generating' };
    if (getAsset(key)) return { state: 'ready' };
    const [waiting] = db.select().from(audioRequest).where(eq(audioRequest.key, key)).all();
    if (!waiting) return { state: 'none' };
    return { state: waiting.status, problem: waiting.problem as SpeechProblem };
  }

  function count(month: string, requests: number, characters: number) {
    db.transaction((tx) => {
      const [row] = tx.select().from(speechUsage).where(eq(speechUsage.month, month)).all();
      const values = {
        requests: Math.max(0, (row?.requests ?? 0) + requests),
        characters: Math.max(0, (row?.characters ?? 0) + characters),
      };
      tx.insert(speechUsage)
        .values({ month, ...values })
        .onConflictDoUpdate({ target: speechUsage.month, set: values })
        .run();
    });
  }

  function postpone(text: string, voice: string, problem: SpeechProblem): SpeechStatus {
    const key = getAudioKey(text, voice);
    const status = TEMPORARY.includes(problem) ? 'pending' : 'failed';
    db.insert(audioRequest)
      .values({ key, text, voice, status, problem, createdAt: now() })
      .onConflictDoUpdate({ target: audioRequest.key, set: { status, problem } })
      .run();
    return { state: status, problem };
  }

  async function generate(text: string, voice: string): Promise<SpeechStatus> {
    const key = getAudioKey(text, voice);
    if (getAsset(key)) return { state: 'ready' };
    const characters = countCharacters(text);
    if (characters > MAX_CHARACTERS) return postpone(text, voice, 'rejected');
    let apiKey: string | null = null;
    try {
      apiKey = await keyStore.get();
    } catch {
      // Treated like a missing key: it has to be entered again.
    }
    if (!apiKey) return postpone(text, voice, 'no-key');
    if (!(await isOnline())) return postpone(text, voice, 'offline');
    const { characters: used, limit } = getUsage();
    if (used + characters > limit) return postpone(text, voice, 'limit');

    // Counted before sending: when no answer arrives, Google may have charged for it anyway.
    const month = getMonth(now());
    count(month, 1, characters);
    let audio: string;
    try {
      audio = await synthesize({ apiKey, text, voice });
    } catch (error) {
      const problem = error instanceof SynthesisError ? error.problem : 'network';
      if (problem !== 'network') count(month, 0, -characters); // Refused, so not charged.
      return postpone(text, voice, problem);
    }

    const fileName = `${newId()}.mp3`;
    try {
      await storage.save(fileName, audio);
    } catch {
      return postpone(text, voice, 'unusable');
    }
    db.transaction((tx) => {
      tx.insert(audioAsset).values({ key, text, voice, fileName, createdAt: now() }).run();
      tx.delete(audioRequest).where(eq(audioRequest.key, key)).run();
    });
    return { state: 'ready' };
  }

  function request(text: string, voice = getVoice(db)): Promise<SpeechStatus> {
    const speechText = toSpeechText(text);
    const key = getAudioKey(speechText, voice);
    const current = running.get(key);
    if (current) return current; // However often it is tapped, it is sent once.
    const job = last
      .then(() => generate(speechText, voice))
      .finally(() => {
        running.delete(key);
        changed();
      });
    last = job.catch(() => {});
    running.set(key, job);
    changed();
    return job;
  }

  /** Requests one after the other until a problem that would also stop the next ones. */
  async function requestAll(texts: string[]): Promise<SpeechStatus | null> {
    for (const [index, text] of texts.entries()) {
      const status = await request(text);
      if ('problem' in status && status.problem !== 'unusable' && status.problem !== 'rejected') {
        if (status.problem === 'offline') {
          const voice = getVoice(db);
          for (const rest of texts.slice(index + 1)) postpone(toSpeechText(rest), voice, 'offline');
          changed();
        }
        return status;
      }
    }
    return null;
  }

  /** Forgets failures that a new key or limit may have solved. */
  function clearFailures(problems: SpeechProblem[]) {
    db.delete(audioRequest).where(inArray(audioRequest.problem, problems)).run();
  }

  let flushing = false;

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    ...reader,

    /** The file to play, or null. Never uses the network. */
    getUri(key: string): string | null {
      const asset = getAsset(key);
      return asset && storage.exists(asset.fileName) ? storage.getUri(asset.fileName) : null;
    },

    getUriOfText(text: string): string | null {
      return this.getUri(getAudioKey(text, getVoice(db)));
    },

    /** Makes a recording, unless there is one. This and requestAll() are what costs money. */
    request: (text: string) => request(text),
    requestAll,

    /**
     * Tries waiting requests again, once each, and stops at the first connection problem. Resolves
     * to whether anything was tried.
     */
    async retryPending(): Promise<boolean> {
      if (flushing) return false;
      flushing = true;
      try {
        const waiting = db
          .select()
          .from(audioRequest)
          .where(eq(audioRequest.status, 'pending'))
          .orderBy(audioRequest.createdAt)
          .all();
        if (waiting.length === 0 || !(await isOnline())) return false;
        for (const { text, voice } of waiting) {
          const status = await request(text, voice);
          if ('problem' in status && status.problem !== 'unusable') break;
        }
        return true;
      } finally {
        flushing = false;
      }
    },

    /** For a recording that turns out to be missing or damaged: it can then be made again. */
    discard(key: string) {
      const asset = getAsset(key);
      if (!asset) return;
      db.delete(audioAsset).where(eq(audioAsset.key, key)).run();
      storage.remove(asset.fileName);
      changed();
    },

    /**
     * Deletes recordings of texts that are no longer saved, and those in another voice once the
     * current voice has the same text. A recording in use by a running session is always kept.
     * Call it only when nothing is being generated for an unsaved word, such as at launch.
     */
    cleanUp() {
      if (running.size > 0) return;
      const texts = new Set(
        db
          .select({ hebrew: vocabulary.hebrew, example: vocabulary.exampleHebrew })
          .from(vocabulary)
          .all()
          .flatMap(({ hebrew, example }) => [toSpeechText(hebrew), toSpeechText(example ?? '')])
      );
      const inUse = new Set(
        db
          .select({ key: sessionItem.prompt })
          .from(sessionItem)
          .innerJoin(trainingSession, eq(trainingSession.id, sessionItem.sessionId))
          .where(and(eq(sessionItem.status, 'pending'), eq(trainingSession.status, 'active')))
          .all()
          .map(({ key }) => key)
      );
      const voice = getVoice(db);
      const assets = db.select().from(audioAsset).all();
      const keys = new Set(assets.map(({ key }) => key));
      const unneeded = assets.filter(
        (asset) =>
          !storage.exists(asset.fileName) ||
          (!inUse.has(asset.key) &&
            (!texts.has(asset.text) ||
              (asset.voice !== voice && keys.has(getAudioKey(asset.text, voice)))))
      );
      for (const { key } of unneeded) db.delete(audioAsset).where(eq(audioAsset.key, key)).run();

      const kept = new Set(db.select().from(audioAsset).all().map(({ fileName }) => fileName));
      for (const fileName of storage.list()) if (!kept.has(fileName)) storage.remove(fileName);

      const abandoned = db
        .select()
        .from(audioRequest)
        .all()
        .filter((waiting) => !texts.has(waiting.text) || waiting.voice !== voice)
        .map(({ key }) => key);
      if (abandoned.length > 0) {
        db.delete(audioRequest).where(inArray(audioRequest.key, abandoned)).run();
      }
      changed();
    },

    async refreshKey() {
      try {
        hasKey = Boolean(await keyStore.get());
      } catch {
        hasKey = false;
      }
      changed();
    },

    async saveKey(apiKey: string) {
      await keyStore.set(apiKey.trim());
      hasKey = true;
      clearFailures(['no-key', 'invalid-key', 'denied']);
      changed();
    },

    async removeKey() {
      await keyStore.remove();
      hasKey = false;
      changed();
    },

    setVoice(voice: string) {
      if (!VOICES.includes(voice)) throw new Error('Unknown voice');
      setSetting(db, 'speechVoice', voice);
      changed();
    },

    setMonthlyLimit(limit: number) {
      setSetting(db, 'speechMonthlyLimit', String(limit));
      clearFailures(['limit']);
      changed();
    },
  };
}
