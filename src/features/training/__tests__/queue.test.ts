import { requeuePosition, selectWords, type Candidate, type SessionOptions } from '../queue';
import { summarize } from '../summary';

const NOW = 1_000;
const word = (vocabularyId: string, nextReviewAt?: number): Candidate => ({
  vocabularyId,
  progress: nextReviewAt === undefined ? null : { stage: 1, nextReviewAt },
});
const WORDS = [word('new1'), word('due', 900), word('later', 1_001), word('oldest', 5), word('new2')];

const select = (options: Partial<SessionOptions>, random = () => 0.5) =>
  selectWords(
    WORDS,
    {
      scope: 'all',
      size: null,
      maxNew: null,
      shuffle: false,
      prioritizeOverdue: false,
      ...options,
    },
    NOW,
    random
  );

describe('selectWords', () => {
  it.each([
    ['due', ['due', 'oldest']],
    ['new', ['new1', 'new2']],
    ['due-new', ['new1', 'due', 'oldest', 'new2']],
    ['all', ['new1', 'due', 'later', 'oldest', 'new2']],
  ] as const)('scope %s', (scope, expected) => {
    expect(select({ scope })).toEqual(expected);
  });

  it('limits the size and the new words', () => {
    expect(select({ size: 2 })).toEqual(['new1', 'due']);
    expect(select({ maxNew: 1 })).toEqual(['new1', 'due', 'later', 'oldest']);
    expect(select({ maxNew: 0, scope: 'new' })).toEqual([]);
  });

  it('puts the longest overdue words first when asked', () => {
    expect(select({ prioritizeOverdue: true })).toEqual(['oldest', 'due', 'new1', 'new2', 'later']);
    expect(select({ prioritizeOverdue: true, shuffle: true, size: 1 })).toEqual(['oldest']);
  });

  it('shuffles without losing or repeating words', () => {
    const result = select({ shuffle: true }, () => 0);
    expect(result).not.toEqual(select({}));
    expect([...result].sort()).toEqual([...select({})].sort());
  });
});

describe('requeuePosition', () => {
  const others = [1, 2, 3, 4, 5, 6, 7];
  it('comes back after 2 to 5 other items', () => {
    expect(requeuePosition(others, 0, () => 0)).toBe(2.5);
    expect(requeuePosition(others, 0, () => 0.999)).toBe(5.5);
  });

  it('comes back at the end of a short queue', () => {
    expect(requeuePosition([1], 0, () => 0.999)).toBe(2);
    expect(requeuePosition([], 4, () => 0)).toBe(4);
  });
});

describe('summarize', () => {
  const items = (count: number, item: Parameters<typeof summarize>[0][number]) =>
    Array(count).fill(item);

  it('computes the example from the specification', () => {
    const summary = summarize([
      ...items(22, { status: 'completed', firstOutcome: 'correct', attempts: 1 }),
      ...items(6, { status: 'completed', firstOutcome: 'incorrect', attempts: 2 }),
      ...items(2, { status: 'skipped', firstOutcome: 'incorrect', attempts: 3 }),
    ]);
    expect(summary).toMatchObject({ planned: 30, attempted: 30, retryCorrect: 6, attempts: 40 });
    expect(summary.successRate).toBeCloseTo(0.7333, 4);
    expect(summary.completionRate).toBeCloseTo(28 / 30);
  });

  it('leaves unattempted items out of the success rate', () => {
    const waiting = { status: 'pending', firstOutcome: null, attempts: 0 } as const;
    expect(summarize(items(3, waiting))).toMatchObject({
      unfinished: 3,
      successRate: null,
      completionRate: 0,
    });
    expect(
      summarize([waiting, { status: 'completed', firstOutcome: 'correct', attempts: 1 }]).successRate
    ).toBe(1);
    expect(summarize([]).completionRate).toBeNull();
  });
});
