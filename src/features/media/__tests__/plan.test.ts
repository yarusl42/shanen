import { cleanSegments, findMissed, formatTime, joinSpeech, planWindows, segmentAt } from '../plan';

const WINDOW = { start: 10_000, end: 38_000 };

it('joins speech with short pauses, and keeps longer ones', () => {
  expect(joinSpeech([{ start: 0, end: 60_000 }, { start: 60_100, end: 62_000 }, { start: 63_000, end: 64_000 }])).toEqual([
    { start: 0, end: 62_000 },
    { start: 63_000, end: 64_000 },
  ]);
});

describe('windows', () => {
  it('cuts in pauses', () => {
    expect(planWindows([{ start: 1000, end: 20_000 }, { start: 21_000, end: 27_000 }, { start: 30_000, end: 40_000 }], 60_000)).toEqual([
      { start: 800, end: 27_200 },
      { start: 29_800, end: 40_200 },
    ]);
  });

  it('never exceeds what the model hears at once, nor overlaps, nor loses speech', () => {
    const speech = [{ start: 50, end: 70_000 }, { start: 70_350, end: 71_000 }, { start: 99_000, end: 100_000 }];
    const windows = planWindows(speech, 100_000);
    windows.forEach((window, index) => {
      expect(window.end - window.start).toBeLessThanOrEqual(28_000);
      expect(window.end).toBeGreaterThan(window.start);
      if (index > 0) expect(window.start).toBeGreaterThanOrEqual(windows[index - 1].end);
    });
    for (const { start, end } of speech) {
      for (let at = start; at < end; at += 100) {
        expect(windows.some((window) => window.start <= at && at < window.end)).toBe(true);
      }
    }
    expect(windows.at(-1)!.end).toBe(100_000);
  });

  it('has none for silence', () => expect(planWindows([], 60_000)).toEqual([]));
});

describe('segments', () => {
  const speech = [{ start: 12_000, end: 20_000 }];

  it('uses the time in the file', () => {
    expect(cleanSegments([{ start: 2000, end: 5000, text: '  שלום\u200f  לך ' }], WINDOW, speech)).toEqual([
      { start: 12_000, end: 15_000, text: 'שלום לך' },
    ]);
  });

  it('leaves out what nobody said', () => {
    const heard = [
      { start: 2000, end: 3000, text: '[מוזיקה]' },
      { start: 3000, end: 4000, text: '♪♪' },
      { start: 4000, end: 5000, text: '...' },
      { start: 15_000, end: 17_000, text: 'תודה רבה' },
    ];
    expect(cleanSegments(heard, WINDOW, speech)).toEqual([]);
  });

  it('stops endless repetition, and gives every segment its own start', () => {
    const heard = Array.from({ length: 6 }, () => ({ start: 2000, end: 4000, text: 'כן' }));
    const segments = cleanSegments(heard, WINDOW, speech);
    expect(segments).toHaveLength(2);
    expect(new Set(segments.map(({ start }) => start)).size).toBe(2);
  });

  it('finds skipped speech, at the start, between and at the end', () => {
    const text = 'x';
    const segments = [{ start: 14_000, end: 15_000, text }, { start: 17_000, end: 18_000, text }];
    expect(findMissed(segments, WINDOW, speech)).toEqual([
      { start: 12_000, end: 14_000 },
      { start: 15_000, end: 17_000 },
      { start: 18_000, end: 20_000 },
    ]);
    expect(findMissed([{ start: 12_500, end: 19_000, text }], WINDOW, speech)).toEqual([]);
  });
});

it('formats times', () => {
  expect([0, 65_000, 3_723_999, -5].map(formatTime)).toEqual(['0:00', '1:05', '1:02:03', '0:00']);
});

it('finds the segment at a time', () => {
  const segments = [{ startMs: 1000, endMs: 2000 }, { startMs: 2000, endMs: 3000 }, { startMs: 9000, endMs: 9500 }];
  expect([0, 1000, 1999, 2000, 3400, 3500, 9100, 99_000].map((ms) => segmentAt(segments, ms))).toEqual([-1, 0, 0, 1, 1, -1, 2, -1]);
  expect(segmentAt([], 5)).toBe(-1);
});
