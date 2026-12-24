import { eq, inArray } from 'drizzle-orm';

import { reviewState, vocabulary } from '@/db/schema';
import type { AppDatabase } from '@/db/types';
import { TRAINING_MODES, type TrainingModeId } from '@/features/training/modes';

import { planReminders, type Reminder } from './planner';
import { getReminderSettings, isModeOn } from './settings';

/** `askable`: the system can still show its permission question. */
export type ReminderPermission = 'granted' | 'askable' | 'blocked';

/** The notification system of the device. */
export type Notifier = {
  getPermission: () => Promise<ReminderPermission>;
  requestPermission: () => Promise<ReminderPermission>;
  /** The reminders that are waiting to be shown. */
  getScheduled: () => Promise<{ id: string; reminder: Reminder | null }[]>;
  /** Replaces a waiting reminder with the same id. */
  schedule: (reminder: Reminder) => Promise<void>;
  cancel: (id: string) => Promise<void>;
};

export type ReminderService = ReturnType<typeof createReminderService>;

export function createReminderService({
  db,
  notifier,
  now = Date.now,
}: {
  db: AppDatabase;
  notifier: Notifier;
  now?: () => number;
}) {
  function plan(): Reminder[] {
    const settings = getReminderSettings(db);
    const modes = TRAINING_MODES.map(({ id }) => id).filter((id) => isModeOn(settings, id));
    if (modes.length === 0) return [];
    const reviews = db
      .select({
        mode: reviewState.mode,
        dictionaryId: vocabulary.dictionaryId,
        nextReviewAt: reviewState.nextReviewAt,
      })
      .from(reviewState)
      .innerJoin(vocabulary, eq(vocabulary.id, reviewState.vocabularyId))
      .where(inArray(reviewState.mode, modes))
      .all()
      .map((row) => ({ ...row, mode: row.mode as TrainingModeId }));
    return planReminders(reviews, settings, now());
  }

  async function reconcile(): Promise<Reminder | null> {
    const allowed = (await notifier.getPermission()) === 'granted';
    const scheduled = await notifier.getScheduled();
    // Read after waiting for the system, so that the plan uses the latest reviews.
    const planned = allowed ? plan() : [];

    const waiting = new Map(scheduled.map(({ id, reminder }) => [id, JSON.stringify(reminder)]));
    const wanted = new Set(planned.map(({ id }) => id));
    for (const id of waiting.keys()) {
      if (!wanted.has(id)) await notifier.cancel(id);
    }
    for (const reminder of planned) {
      if (waiting.get(reminder.id) !== JSON.stringify(reminder)) await notifier.schedule(reminder);
    }
    return planned[0] ?? null;
  }

  let last: Promise<unknown> = Promise.resolve();

  return {
    /**
     * Makes the waiting reminders match the current reviews and settings, and returns the next one.
     * Runs one at a time. Never changes a review.
     */
    sync(): Promise<Reminder | null> {
      const run = last.then(reconcile);
      last = run.catch(() => {});
      return run;
    },
  };
}
