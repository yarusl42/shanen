import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import {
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

import type { TrainingModeId } from './modes';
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
};

export type SessionView = {
  session: TrainingSession;
  /** Null once the session is over. */
  current: CurrentCard | null;
  summary: SessionSummary;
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
    countWords(setup: TrainingSetup): number {
      return selectWords(
        getCandidates(setup.dictionaryIds, setup.mode),
        { ...setup, shuffle: false },
        now(),
        random
      ).length;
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

        const words = selectWords(
          getCandidates(setup.dictionaryIds, setup.mode),
          setup,
          timestamp,
          random
        );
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
          })
          .run();
        const items = words.map((vocabularyId, position) => ({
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
      const session = getSession(db, id);
      if (!session) return null;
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
          };
        }
      }
      return { session, current, summary };
    },

    /**
     * Records an answer. `attemptNumber` is the number of the attempt being answered, so a repeated
     * tap finds it already taken. Returns false when nothing was recorded.
     */
    submit(itemId: string, attemptNumber: number, outcome: 'correct' | 'incorrect'): boolean {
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
            createdAt: timestamp,
          })
          .run();
        const changes: Partial<SessionItem> = { attempts: attemptNumber };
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
