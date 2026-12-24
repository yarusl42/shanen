const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const MAX_STAGE = 9;
export const MAX_INTERVAL = 180 * DAY;

/** The interval after reaching each of the stages 1 to 9, in milliseconds. */
export type Ladder = readonly number[];

export const DEFAULT_LADDER: Ladder = [
  HOUR,
  DAY,
  3 * DAY,
  7 * DAY,
  14 * DAY,
  30 * DAY,
  60 * DAY,
  90 * DAY,
  180 * DAY,
];

/** The stage of a word that was only remembered after a wrong first answer: 1 day by default. */
export const RETRY_STAGE = 2;

export type Progress = { stage: number; nextReviewAt: number };

export type ReviewResult = 'first-correct' | 'retry-correct' | 'skipped';

export type Review = {
  /** `practice` reviews happen before the word is due and leave its progress as it was. */
  kind: 'scheduled' | 'practice';
  oldStage: number;
  /** Null for practice. */
  next: Progress | null;
};

export function isDue(progress: Progress | null, now: number): boolean {
  return progress === null || progress.nextReviewAt <= now;
}

/** Decides the effect of a finished item. `progress` is null for a word that was never reviewed. */
export function review(
  progress: Progress | null,
  result: ReviewResult,
  now: number,
  ladder: Ladder
): Review {
  const oldStage = progress?.stage ?? 0;
  if (!isDue(progress, now)) return { kind: 'practice', oldStage, next: null };

  if (result === 'skipped') {
    return { kind: 'scheduled', oldStage, next: { stage: 0, nextReviewAt: now } };
  }
  const stage = result === 'first-correct' ? Math.min(oldStage + 1, MAX_STAGE) : RETRY_STAGE;
  return {
    kind: 'scheduled',
    oldStage,
    next: { stage, nextReviewAt: now + Math.min(ladder[stage - 1], MAX_INTERVAL) },
  };
}

/** Returns what is wrong with a ladder, or null when it can be used. */
export function checkLadder(ladder: Ladder): string | null {
  if (ladder.length !== MAX_STAGE) return `Enter all ${MAX_STAGE} intervals.`;
  for (let i = 0; i < ladder.length; i++) {
    if (!Number.isInteger(ladder[i]) || ladder[i] <= 0) {
      return `Stage ${i + 1}: enter a time such as 1h or 3d.`;
    }
    if (ladder[i] > MAX_INTERVAL) return `Stage ${i + 1}: the longest interval is 180d.`;
    if (i > 0 && ladder[i] <= ladder[i - 1]) {
      return `Stage ${i + 1} must be longer than stage ${i}.`;
    }
  }
  return null;
}

const UNITS = { m: MINUTE, h: HOUR, d: DAY } as const;

/** Reads "30m", "1h" or "3d". Returns NaN for anything else. */
export function parseInterval(text: string): number {
  const match = /^(\d{1,6})\s*([mhd])$/i.exec(text.trim());
  return match ? Number(match[1]) * UNITS[match[2].toLowerCase() as keyof typeof UNITS] : NaN;
}

export function formatInterval(ms: number): string {
  if (ms % DAY === 0) return `${ms / DAY}d`;
  if (ms % HOUR === 0) return `${ms / HOUR}h`;
  return `${Math.round(ms / MINUTE)}m`;
}

/** For example "due now" or "in 3 days". */
export function formatDue(nextReviewAt: number, now: number): string {
  const ms = nextReviewAt - now;
  if (ms <= 0) return 'due now';
  const [value, unit] =
    ms <= 59 * MINUTE
      ? [Math.ceil(ms / MINUTE), 'minute']
      : ms < 23.5 * HOUR
        ? [Math.round(ms / HOUR), 'hour']
        : [Math.round(ms / DAY), 'day'];
  return `in ${value} ${unit}${value === 1 ? '' : 's'}`;
}
