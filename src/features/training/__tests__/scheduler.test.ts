import { getMastery } from '../mastery';
import { TRAINING_MODES } from '../modes';
import {
  checkLadder,
  DAY,
  DEFAULT_LADDER,
  formatDue,
  formatInterval,
  HOUR,
  MAX_STAGE,
  parseInterval,
  review,
  type Progress,
} from '../scheduler';

const NOW = 1_000 * DAY;

describe('review', () => {
  it('climbs the whole ladder and stays at 180 days', () => {
    let progress: Progress | null = null;
    let now = NOW;
    const intervals: number[] = [];
    for (let i = 0; i < 11; i++) {
      progress = review(progress, 'first-correct', now, DEFAULT_LADDER).next!;
      intervals.push(progress.nextReviewAt - now);
      now = progress.nextReviewAt;
    }
    expect(intervals).toEqual([...DEFAULT_LADDER, 180 * DAY, 180 * DAY]);
    expect(progress!.stage).toBe(MAX_STAGE);
  });

  it('goes to stage 2 after a retry, up or down', () => {
    const next = { stage: 2, nextReviewAt: NOW + DAY };
    expect(review(null, 'retry-correct', NOW, DEFAULT_LADDER).next).toEqual(next);
    const high = { stage: 7, nextReviewAt: NOW };
    expect(review(high, 'retry-correct', NOW, DEFAULT_LADDER).next).toEqual(next);
  });

  it('goes to stage 0 and stays due after a skip', () => {
    const { next } = review({ stage: 5, nextReviewAt: 0 }, 'skipped', NOW, DEFAULT_LADDER);
    expect(next).toEqual({ stage: 0, nextReviewAt: NOW });
  });

  it('advances an overdue word by one stage only', () => {
    const overdue = { stage: 1, nextReviewAt: NOW - 300 * DAY };
    expect(review(overdue, 'first-correct', NOW, DEFAULT_LADDER).next?.stage).toBe(2);
  });

  it.each(['first-correct', 'retry-correct', 'skipped'] as const)(
    'leaves a word that is not due alone: %s',
    (result) => {
      const early = { stage: 3, nextReviewAt: NOW + 1 };
      expect(review(early, result, NOW, DEFAULT_LADDER)).toEqual({
        kind: 'practice',
        oldStage: 3,
        next: null,
      });
    }
  );
});

describe('intervals', () => {
  it('accepts the default and rejects unusable ladders', () => {
    const changed = (index: number, value: number) =>
      DEFAULT_LADDER.map((interval, i) => (i === index ? value : interval));
    expect(checkLadder(DEFAULT_LADDER)).toBeNull();
    expect(checkLadder(DEFAULT_LADDER.slice(1))).toMatch('all 9');
    expect(checkLadder(changed(0, 0))).toMatch('Stage 1');
    expect(checkLadder(changed(3, NaN))).toMatch('Stage 4');
    expect(checkLadder(changed(1, HOUR))).toMatch('longer than stage 1');
    expect(checkLadder(changed(8, 181 * DAY))).toMatch('180d');
  });

  it('reads and writes times', () => {
    expect(['30m', '1h', ' 3D '].map(parseInterval)).toEqual([HOUR / 2, HOUR, 3 * DAY]);
    expect(['', '3', '-1d', '1.5h', '2w'].map(parseInterval)).toEqual(Array(5).fill(NaN));
    expect(DEFAULT_LADDER.map((ms) => parseInterval(formatInterval(ms)))).toEqual(DEFAULT_LADDER);
  });

  it('describes when a word is due', () => {
    const due = (ms: number) => formatDue(NOW + ms, NOW);
    expect([-1, 0, 1, HOUR - 1, HOUR, 5 * HOUR, DAY - 1, DAY, 3 * DAY].map(due)).toEqual([
      'due now',
      'due now',
      'in 1 minute',
      'in 1 hour',
      'in 1 hour',
      'in 5 hours',
      'in 1 day',
      'in 1 day',
      'in 3 days',
    ]);
  });
});

describe('getMastery', () => {
  it('averages over all modes, counting missing ones as 0', () => {
    expect(getMastery([])).toBe(0);
    expect(getMastery([{ mode: 'FLASHCARD_HE_EN', stage: 9 }])).toBeCloseTo(1 / TRAINING_MODES.length);
  });
});
