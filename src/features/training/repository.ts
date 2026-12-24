import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import {
  acceptedSpelling,
  attempt,
  reviewEvent,
  reviewState,
  sessionItem,
  trainingSession,
  vocabulary,
  type ReviewState,
  type SessionItem,
  type TrainingSession,
  type VocabularyEntry,
} from '@/db/schema';
import { getSetting, setSetting } from '@/db/settings';
import type { AppDatabase } from '@/db/types';
import { normalizeSpelling } from '@/features/vocabulary/spelling';

import { createChoicePool, type AnswerChoice, type ChoicePool } from './choices';
import { getMode, type TrainingModeId } from './modes';
import {
  requeuePosition,
  selectWords,
  SKIP_AFTER,
  type Candidate,
  type Random,
  type SessionOptions,
} from './queue';
import {
  checkLadder,
  DEFAULT_LADDER,
  isDue,
  review,
  type Ladder,
  type ReviewResult,
} from './scheduler';
import { summarize, type SessionSummary } from './summary';
import { canAccept, getWritingHint, getWritingPrompt } from './writing';

export type TrainingSetup = SessionOptions & {
  mode: TrainingModeId;
  dictionaryIds: string[];
};

export type CurrentCard = {
  item: SessionItem;
  entry: VocabularyEntry;
  canSkip: boolean;
  /** The word is not due, so the answer will not change its schedule. */
  practice: boolean;
  /** In the order to show them; the correct one has the id of `entry`. Empty for flashcards. */
  choices: AnswerChoice[];
  /** Only in modes where the answer is typed. */
  writing: WritingTask | null;
};

export type WritingTask = {
  prompt: string;
  /** The meaning, or null when it would give the answer away. */
  hint: string | null;
  target: string;
  /** Other spellings the user accepted for this word. */
  accepted: string[];
};

export type SessionView = {
  session: TrainingSession;
  /** Null once the session is over. */
  current: CurrentCard | null;
  summary: SessionSummary;
};

export type WordCount = {
  /** Words that a session would have. */
  count: number;
  /** Words in the chosen scope that this mode cannot ask. */
  unavailable: number;
};

/** Longer pauses between two answers do not count as training time. */
const MAX_PAUSE = 5 * 60_000;

const INSERT_BATCH = 50;

export type TrainingRepository = ReturnType<typeof createTrainingRepository>;

export function createTrainingRepository(
  db: AppDatabase,
  {
    newId,
    now = Date.now,
    random = Math.random,
  }: { newId: () => string; now?: () => number; random?: Random }
) {
  function getLadder(): Ladder {
    const stored = getSetting(db, 'reviewIntervals');
    if (stored === null) return DEFAULT_LADDER;
    try {
      const ladder: unknown = JSON.parse(stored);
      if (Array.isArray(ladder) && checkLadder(ladder) === null) return ladder;
    } catch {
      // Handled below, like any other unusable value.
    }
    return DEFAULT_LADDER;
  }

  function getCandidates(dictionaryIds: string[], mode: TrainingModeId): Candidate[] {
    if (dictionaryIds.length === 0) return [];
    return db
      .select({ vocabularyId: vocabulary.id, progress: reviewState })
      .from(vocabulary)
      .leftJoin(
        reviewState,
        and(eq(reviewState.vocabularyId, vocabulary.id), eq(reviewState.mode, mode))
      )
      .where(inArray(vocabulary.dictionaryId, dictionaryIds))
      .orderBy(asc(vocabulary.createdAt), asc(sql`${vocabulary}.rowid`))
      .all();
  }

  /** Reads every dictionary, to know all accepted translations; choices come from the given ones. */
  function loadChoicePool(tx: AppDatabase, dictionaryIds: string[]): ChoicePool {
    const entries = tx
      .select({
        id: vocabulary.id,
        dictionaryId: vocabulary.dictionaryId,
        hebrewNormalized: vocabulary.hebrewNormalized,
        english: vocabulary.english,
      })
      .from(vocabulary)
      .all();
    return createChoicePool(entries, dictionaryIds);
  }

  function hasPrompt(): (vocabularyId: string) => boolean {
    const entries = db.select().from(vocabulary).all();
    const ids = new Set(entries.filter((entry) => getWritingPrompt(entry)).map(({ id }) => id));
    return (id) => ids.has(id);
  }

  function getAccepted(vocabularyId: string, target: string): string[] {
    return db
      .select({ spelling: acceptedSpelling.spelling })
      .from(acceptedSpelling)
      .where(
        and(
          eq(acceptedSpelling.vocabularyId, vocabularyId),
          eq(acceptedSpelling.targetKey, normalizeSpelling(target))
        )
      )
      .orderBy(asc(acceptedSpelling.createdAt))
      .all()
      .map(({ spelling }) => spelling);
  }

  /** The prompt and target of every item, fixed for the whole session. */
  function getSnapshots(tx: AppDatabase, { mode, dictionaryIds }: TrainingSetup) {
    if (getMode(mode).exercise !== 'writing') return null;
    const entries = tx
      .select()
      .from(vocabulary)
      .where(inArray(vocabulary.dictionaryId, dictionaryIds))
      .all();
    return new Map(
      entries.map((entry) => [entry.id, { prompt: getWritingPrompt(entry), target: entry.hebrew }])
    );
  }

  /** Splits the words of a setup by whether its mode can ask them. */
  function getAskable({ dictionaryIds, mode }: TrainingSetup) {
    const candidates = getCandidates(dictionaryIds, mode);
    const { exercise } = getMode(mode);
    if (exercise === 'flashcard') return { askable: candidates, unavailable: [] };
    const canAsk = exercise === 'recognition' ? loadChoicePool(db, dictionaryIds).canAsk : hasPrompt();
    const askable: Candidate[] = [];
    const unavailable: Candidate[] = [];
    for (const candidate of candidates) {
      (canAsk(candidate.vocabularyId) ? askable : unavailable).push(candidate);
    }
    return { askable, unavailable };
  }

  function getPendingItem(tx: AppDatabase, itemId: string): SessionItem | null {
    const [row] = tx
      .select({ item: sessionItem })
      .from(sessionItem)
      .innerJoin(trainingSession, eq(trainingSession.id, sessionItem.sessionId))
      .where(
        and(
          eq(sessionItem.id, itemId),
          eq(sessionItem.status, 'pending'),
          eq(trainingSession.status, 'active')
        )
      )
      .all();
    return row?.item ?? null;
  }

  function getPending(tx: AppDatabase, sessionId: string): SessionItem[] {
    return tx
      .select()
      .from(sessionItem)
      .where(and(eq(sessionItem.sessionId, sessionId), eq(sessionItem.status, 'pending')))
      .orderBy(asc(sessionItem.position))
      .all();
  }

  function getSession(tx: AppDatabase, id: string): TrainingSession | null {
    const [session] = tx.select().from(trainingSession).where(eq(trainingSession.id, id)).all();
    return session ?? null;
  }

  function trackTime(tx: AppDatabase, sessionId: string, timestamp: number) {
    const session = getSession(tx, sessionId);
    if (!session) return;
    const pause = Math.max(0, timestamp - session.lastActivityAt);
    tx.update(trainingSession)
      .set({
        activeMs: session.activeMs + Math.min(pause, MAX_PAUSE),
        lastActivityAt: timestamp,
      })
      .where(eq(trainingSession.id, sessionId))
      .run();
  }

  function close(tx: AppDatabase, sessionId: string, status: 'finished' | 'ended', at: number) {
    tx.update(trainingSession)
      .set({ status, finishedAt: at })
      .where(and(eq(trainingSession.id, sessionId), eq(trainingSession.status, 'active')))
      .run();
  }

  /**
   * Makes sure that the first pending item has usable answer choices, and returns them. A word that
   * lost its last fair wrong answer, because other words were edited or deleted during the session,
   * leaves the session in the same way as a deleted word.
   */
  function prepareChoices(tx: AppDatabase, session: TrainingSession): AnswerChoice[] {
    const pool = loadChoicePool(tx, session.dictionaryIds ?? []);
    for (const item of getPending(tx, session.id)) {
      const shown = item.choiceIds && pool.restore(item.vocabularyId, item.choiceIds);
      if (shown) return shown;
      const choices = pool.pick(item.vocabularyId, random);
      if (choices) {
        tx.update(sessionItem)
          .set({ choiceIds: choices.map(({ id }) => id) })
          .where(eq(sessionItem.id, item.id))
          .run();
        return choices;
      }
      tx.delete(sessionItem).where(eq(sessionItem.id, item.id)).run();
    }
    close(tx, session.id, 'finished', now());
    return [];
  }

  /** Completes an item once: new progress, its event, and the end of the session if it was last. */
  function finalize(tx: AppDatabase, item: SessionItem, result: ReviewResult, timestamp: number) {
    const [progress] = tx
      .select()
      .from(reviewState)
      .where(
        and(eq(reviewState.vocabularyId, item.vocabularyId), eq(reviewState.mode, item.mode))
      )
      .all();
    const { kind, oldStage, next } = review(progress ?? null, result, timestamp, getLadder());
    if (next) {
      const values = { ...next, lastReviewedAt: timestamp };
      tx.insert(reviewState)
        .values({ vocabularyId: item.vocabularyId, mode: item.mode, ...values })
        .onConflictDoUpdate({ target: [reviewState.vocabularyId, reviewState.mode], set: values })
        .run();
    }
    tx.insert(reviewEvent)
      .values({
        id: newId(),
        vocabularyId: item.vocabularyId,
        mode: item.mode,
        sessionId: item.sessionId,
        kind,
        result,
        oldStage,
        newStage: next?.stage ?? oldStage,
        createdAt: timestamp,
      })
      .run();
    tx.update(sessionItem)
      .set({ status: result === 'skipped' ? 'skipped' : 'completed' })
      .where(eq(sessionItem.id, item.id))
      .run();
    if (getPending(tx, item.sessionId).length === 0) {
      close(tx, item.sessionId, 'finished', timestamp);
    }
  }

  return {
    getLadder,

    /** Applies to future reviews. Due dates that are already set stay as they are. */
    setLadder(ladder: Ladder) {
      const problem = checkLadder(ladder);
      if (problem !== null) throw new Error(problem);
      setSetting(db, 'reviewIntervals', JSON.stringify(ladder));
    },

    /** How many words a session with this setup would have right now. */
    countWords(setup: TrainingSetup): WordCount {
      const { askable, unavailable } = getAskable(setup);
      const options = { ...setup, shuffle: false };
      const unlimited = { ...options, size: null, maxNew: null };
      return {
        count: selectWords(askable, options, now(), random).length,
        unavailable: selectWords(unavailable, unlimited, now(), random).length,
      };
    },

    /** Takes a snapshot of the matching words. Only one session can be active at a time. */
    startSession(
      setup: TrainingSetup
    ): { status: 'started'; id: string } | { status: 'empty' | 'already-active' } {
      const timestamp = now();
      return db.transaction((tx) => {
        const active = tx
          .select()
          .from(trainingSession)
          .where(eq(trainingSession.status, 'active'))
          .all();
        if (active.length > 0) return { status: 'already-active' };

        const words = selectWords(getAskable(setup).askable, setup, timestamp, random);
        if (words.length === 0) return { status: 'empty' };

        const id = newId();
        tx.insert(trainingSession)
          .values({
            id,
            mode: setup.mode,
            status: 'active',
            startedAt: timestamp,
            activeMs: 0,
            lastActivityAt: timestamp,
            dictionaryIds: setup.dictionaryIds,
          })
          .run();
        const snapshots = getSnapshots(tx, setup);
        const items = words.map((vocabularyId, position) => ({
          prompt: null,
          target: null,
          ...snapshots?.get(vocabularyId),
          id: newId(),
          sessionId: id,
          vocabularyId,
          mode: setup.mode,
          position,
          status: 'pending' as const,
          attempts: 0,
        }));
        for (let start = 0; start < items.length; start += INSERT_BATCH) {
          tx.insert(sessionItem).values(items.slice(start, start + INSERT_BATCH)).run();
        }
        return { status: 'started', id };
      });
    },

    /** The session to resume, if any. Closes one whose remaining words were all deleted. */
    getActiveSessionId(): string | null {
      return db.transaction((tx) => {
        const [active] = tx
          .select()
          .from(trainingSession)
          .where(eq(trainingSession.status, 'active'))
          .all();
        if (!active) return null;
        if (getPending(tx, active.id).length > 0) return active.id;
        close(tx, active.id, 'finished', now());
        return null;
      });
    },

    /** Call when the session comes on screen, so that the time away is not counted. */
    resumeSession(id: string) {
      db.update(trainingSession)
        .set({ lastActivityAt: now() })
        .where(and(eq(trainingSession.id, id), eq(trainingSession.status, 'active')))
        .run();
    },

    getSessionView(id: string): SessionView | null {
      const stored = getSession(db, id);
      if (!stored) return null;
      const choices =
        stored.status === 'active' && getMode(stored.mode).exercise === 'recognition'
          ? db.transaction((tx) => prepareChoices(tx, stored))
          : [];
      // Preparing the choices can finish the session.
      const session = getSession(db, id) ?? stored;
      const items = db.select().from(sessionItem).where(eq(sessionItem.sessionId, id)).all();
      const summary = summarize(items);

      let current: CurrentCard | null = null;
      if (session.status === 'active') {
        const [row] = db
          .select({ item: sessionItem, entry: vocabulary, progress: reviewState })
          .from(sessionItem)
          .innerJoin(vocabulary, eq(vocabulary.id, sessionItem.vocabularyId))
          .leftJoin(
            reviewState,
            and(
              eq(reviewState.vocabularyId, sessionItem.vocabularyId),
              eq(reviewState.mode, sessionItem.mode)
            )
          )
          .where(and(eq(sessionItem.sessionId, id), eq(sessionItem.status, 'pending')))
          .orderBy(asc(sessionItem.position))
          .limit(1)
          .all();
        if (row) {
          current = {
            item: row.item,
            entry: row.entry,
            // A pending item has only wrong answers.
            canSkip: row.item.attempts >= SKIP_AFTER,
            practice: !isDue(row.progress, now()),
            choices,
            writing:
              row.item.prompt !== null && row.item.target !== null
                ? {
                    prompt: row.item.prompt,
                    hint: getWritingHint(row.entry),
                    target: row.item.target,
                    accepted: getAccepted(row.entry.id, row.item.target),
                  }
                : null,
          };
        }
      }
      return { session, current, summary };
    },

    /**
     * Records an answer. `attemptNumber` is the number of the attempt being answered, so a repeated
     * tap finds it already taken. `answer` is what was typed, if anything. Returns false when
     * nothing was recorded.
     */
    submit(
      itemId: string,
      attemptNumber: number,
      outcome: 'correct' | 'incorrect',
      answer: string | null = null
    ): boolean {
      const timestamp = now();
      return db.transaction((tx) => {
        const item = getPendingItem(tx, itemId);
        if (!item || item.attempts + 1 !== attemptNumber) return false;

        tx.insert(attempt)
          .values({
            id: newId(),
            sessionItemId: itemId,
            number: attemptNumber,
            outcome,
            answer,
            createdAt: timestamp,
          })
          .run();
        const changes: Partial<SessionItem> = { attempts: attemptNumber, choiceIds: null };
        if (item.firstOutcome === null) changes.firstOutcome = outcome;
        if (outcome === 'incorrect') {
          const others = getPending(tx, item.sessionId).filter((other) => other.id !== itemId);
          changes.position = requeuePosition(
            others.map(({ position }) => position),
            item.position,
            random
          );
        }
        tx.update(sessionItem).set(changes).where(eq(sessionItem.id, itemId)).run();
        trackTime(tx, item.sessionId, timestamp);
        if (outcome === 'correct') {
          const result = attemptNumber === 1 ? 'first-correct' : 'retry-correct';
          finalize(tx, item, result, timestamp);
        }
        return true;
      });
    },

    /**
     * The user decides that the wrong answer just given is another right spelling of the word. It
     * is accepted from now on, and the item is completed as if it had been graded so at once. The
     * attempt keeps its original outcome. Returns false when there is nothing to correct.
     */
    acceptAnswer(itemId: string, attemptNumber: number): boolean {
      const timestamp = now();
      return db.transaction((tx) => {
        const item = getPendingItem(tx, itemId);
        if (!item || item.target === null || item.attempts !== attemptNumber) return false;
        const [last] = tx
          .select()
          .from(attempt)
          .where(and(eq(attempt.sessionItemId, itemId), eq(attempt.number, attemptNumber)))
          .all();
        if (!last || last.answer === null || !canAccept(last.answer)) return false;

        tx.insert(acceptedSpelling)
          .values({
            vocabularyId: item.vocabularyId,
            targetKey: normalizeSpelling(item.target),
            spellingKey: normalizeSpelling(last.answer),
            spelling: last.answer.trim(),
            createdAt: timestamp,
          })
          .onConflictDoNothing()
          .run();
        tx.update(attempt).set({ correctedAt: timestamp }).where(eq(attempt.id, last.id)).run();
        if (attemptNumber === 1) {
          tx.update(sessionItem)
            .set({ firstOutcome: 'correct' })
            .where(eq(sessionItem.id, itemId))
            .run();
        }
        trackTime(tx, item.sessionId, timestamp);
        const result = attemptNumber === 1 ? 'first-correct' : 'retry-correct';
        finalize(tx, item, result, timestamp);
        return true;
      });
    },

    /** Spellings accepted for the word as it is written in `hebrew`. */
    getAcceptedSpellings: getAccepted,

    removeAcceptedSpelling(vocabularyId: string, hebrew: string, spelling: string) {
      db.delete(acceptedSpelling)
        .where(
          and(
            eq(acceptedSpelling.vocabularyId, vocabularyId),
            eq(acceptedSpelling.targetKey, normalizeSpelling(hebrew)),
            eq(acceptedSpelling.spellingKey, normalizeSpelling(spelling))
          )
        )
        .run();
    },

    /** Gives up on an item for this session. Returns false before enough wrong answers. */
    skip(itemId: string): boolean {
      const timestamp = now();
      return db.transaction((tx) => {
        const item = getPendingItem(tx, itemId);
        if (!item || item.attempts < SKIP_AFTER) return false;
        trackTime(tx, item.sessionId, timestamp);
        finalize(tx, item, 'skipped', timestamp);
        return true;
      });
    },

    /** Stops early. Items that were not finished keep the schedule they had. */
    endSession(id: string) {
      const timestamp = now();
      db.transaction((tx) => {
        if (getSession(tx, id)?.status !== 'active') return;
        trackTime(tx, id, timestamp);
        close(tx, id, 'ended', timestamp);
      });
    },

    /** Progress in every reviewed mode, by vocabulary id. */
    getProgress(dictionaryId: string): Map<string, ReviewState[]> {
      const rows = db
        .select({ state: reviewState })
        .from(reviewState)
        .innerJoin(vocabulary, eq(vocabulary.id, reviewState.vocabularyId))
        .where(eq(vocabulary.dictionaryId, dictionaryId))
        .all();
      const progress = new Map<string, ReviewState[]>();
      for (const { state } of rows) {
        const states = progress.get(state.vocabularyId);
        if (states) states.push(state);
        else progress.set(state.vocabularyId, [state]);
      }
      return progress;
    },

    getWordProgress(vocabularyId: string): ReviewState[] {
      return db.select().from(reviewState).where(eq(reviewState.vocabularyId, vocabularyId)).all();
    },
  };
}
