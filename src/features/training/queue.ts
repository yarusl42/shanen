import { isDue, type Progress } from './scheduler';

/** Returns a number from 0 (inclusive) to 1 (exclusive), like Math.random. */
export type Random = () => number;

export type Scope = 'due' | 'new' | 'due-new' | 'all';

export type SessionOptions = {
  scope: Scope;
  /** Null for no limit. */
  size: number | null;
  maxNew: number | null;
  shuffle: boolean;
  prioritizeOverdue: boolean;
};

export type Candidate = { vocabularyId: string; progress: Progress | null };

/** Skipping becomes possible after this many wrong answers. */
export const SKIP_AFTER = 3;

export function shuffled<T>(items: T[], random: Random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** Chooses and orders the words of a new session. `candidates` are in the order they were added. */
export function selectWords(
  candidates: Candidate[],
  { scope, size, maxNew, shuffle, prioritizeOverdue }: SessionOptions,
  now: number,
  random: Random
): string[] {
  const mix = (items: Candidate[]) => (shuffle ? shuffled(items, random) : items);

  const fresh = mix(candidates.filter(({ progress }) => progress === null)).slice(
    0,
    maxNew ?? undefined
  );
  const reviewed = candidates.filter(({ progress }) => progress !== null);
  const due = reviewed.filter(({ progress }) => isDue(progress, now));
  const later = reviewed.filter(({ progress }) => !isDue(progress, now));

  const chosen = new Set<Candidate>([
    ...(scope === 'new' ? [] : due),
    ...(scope === 'due' ? [] : fresh),
    ...(scope === 'all' ? later : []),
  ]);
  const limit = size ?? undefined;

  if (!prioritizeOverdue) {
    return mix(candidates.filter((candidate) => chosen.has(candidate)))
      .slice(0, limit)
      .map(({ vocabularyId }) => vocabularyId);
  }
  // The longest overdue words get the places in a limited session, and come first in it.
  const dueAt = ({ progress }: Candidate) => progress?.nextReviewAt ?? 0;
  const overdue = due
    .filter((candidate) => chosen.has(candidate))
    .sort((a, b) => dueAt(a) - dueAt(b))
    .slice(0, limit);
  const rest = [...fresh, ...mix(later)].filter((candidate) => chosen.has(candidate));
  return [...mix(overdue), ...rest].slice(0, limit).map(({ vocabularyId }) => vocabularyId);
}

/**
 * Where to put a wrongly answered item: after 2 to 5 of the other waiting items, or at the end when
 * there are fewer. `others` are their positions in ascending order.
 */
export function requeuePosition(others: number[], current: number, random: Random): number {
  if (others.length === 0) return current;
  const gap = Math.min(2 + Math.floor(random() * 4), others.length);
  const before = others[gap - 1];
  return gap < others.length ? (before + others[gap]) / 2 : before + 1;
}
