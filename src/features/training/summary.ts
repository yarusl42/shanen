import type { SessionItem } from '@/db/schema';

export type SessionSummary = {
  planned: number;
  attempted: number;
  firstCorrect: number;
  /** Remembered only after at least one wrong answer. */
  retryCorrect: number;
  completed: number;
  skipped: number;
  unfinished: number;
  attempts: number;
  /** First-attempt correct out of attempted. Null when nothing was attempted. */
  successRate: number | null;
  /** Completed out of planned. Null when nothing was planned. */
  completionRate: number | null;
};

type Item = Pick<SessionItem, 'status' | 'firstOutcome' | 'attempts'>;

export function summarize(items: Item[]): SessionSummary {
  const count = (test: (item: Item) => boolean) => items.filter(test).length;
  const planned = items.length;
  const attempted = count((item) => item.firstOutcome !== null);
  const firstCorrect = count((item) => item.firstOutcome === 'correct');
  const completed = count((item) => item.status === 'completed');
  return {
    planned,
    attempted,
    firstCorrect,
    retryCorrect: completed - firstCorrect,
    completed,
    skipped: count((item) => item.status === 'skipped'),
    unfinished: count((item) => item.status === 'pending'),
    attempts: items.reduce((total, item) => total + item.attempts, 0),
    successRate: attempted === 0 ? null : firstCorrect / attempted,
    completionRate: planned === 0 ? null : completed / planned,
  };
}
