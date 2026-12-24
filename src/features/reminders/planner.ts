import { TRAINING_MODES, type TrainingModeId } from '@/features/training/modes';

import type { QuietHours, ReminderSettings } from './settings';

/** One word that was reviewed before in one mode. */
export type ScheduledReview = {
  mode: TrainingModeId;
  dictionaryId: string;
  nextReviewAt: number;
};

export type Reminder = {
  /** Made from the time, so planning the same reminder again gives the same id. */
  id: string;
  at: number;
  title: string;
  body: string;
  /** The mode with the most due reviews first. */
  modes: TrainingModeId[];
  dictionaryIds: string[];
};

export const ID_PREFIX = 'review-';

/** Enough while the app stays closed. Opening the app always plans the next ones. */
export const MAX_REMINDERS = 5;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The first multiple of the interval, counted from local midnight, that is not before `time`. */
export function getSlot(time: number, intervalMinutes: number): number {
  const date = new Date(time);
  const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const minutes =
    date.getHours() * 60 +
    date.getMinutes() +
    (date.getSeconds() + date.getMilliseconds() / 1000) / 60;
  midnight.setMinutes(Math.ceil(minutes / intervalMinutes) * intervalMinutes);
  let slot = midnight.getTime();
  // When clocks go back, the same local time exists twice and the earlier one may have passed.
  while (slot < time) slot += HOUR;
  return slot;
}

/** Moves a time inside the quiet hours to their end. */
export function leaveQuietHours(time: number, { enabled, start, end }: QuietHours): number {
  if (!enabled || start === end) return time;
  const date = new Date(time);
  const hour = date.getHours();
  const overnight = start > end;
  const quiet = overnight ? hour >= start || hour < end : hour >= start && hour < end;
  if (!quiet) return time;
  const day = date.getDate() + (overnight && hour >= start ? 1 : 0);
  return new Date(date.getFullYear(), date.getMonth(), day, end).getTime();
}

/**
 * Plans the next reminders. Each one counts everything that is due at its time, but only a review
 * that newly becomes due causes a reminder. Reviews that are already due, such as skipped words,
 * wait at least one interval and then share a single reminder.
 */
export function planReminders(
  reviews: ScheduledReview[],
  settings: Pick<ReminderSettings, 'intervalMinutes' | 'quiet'>,
  now: number
): Reminder[] {
  const { intervalMinutes, quiet } = settings;
  const times = new Set<number>();
  for (const { nextReviewAt } of reviews) {
    const from = nextReviewAt > now ? nextReviewAt : now + intervalMinutes * MINUTE;
    times.add(leaveQuietHours(getSlot(from, intervalMinutes), quiet));
  }

  return [...times]
    .sort((a, b) => a - b)
    .slice(0, MAX_REMINDERS)
    .map((at) => {
      const due = reviews.filter(({ nextReviewAt }) => nextReviewAt <= at);
      const counts = TRAINING_MODES.map(({ id, label }) => ({
        id,
        label,
        count: due.filter(({ mode }) => mode === id).length,
      }))
        .filter(({ count }) => count > 0)
        .sort((a, b) => b.count - a.count);
      return {
        id: `${ID_PREFIX}${at}`,
        at,
        title: due.length === 1 ? '1 review is due' : `${due.length} reviews are due`,
        // Counts only: words must not show up on the lock screen.
        body: counts.map(({ label, count }) => `${label}: ${count}`).join('\n'),
        modes: counts.map(({ id }) => id),
        dictionaryIds: [...new Set(due.map(({ dictionaryId }) => dictionaryId))].sort(),
      };
    });
}
