import { getSlot, leaveQuietHours, MAX_REMINDERS, planReminders, type ScheduledReview } from '../planner';
import {
  DEFAULT_REMINDERS,
  INTERVALS,
  isModeOn,
  parseReminderSettings,
  setMode,
} from '../settings';

/** Local time on 10 March 2026, or a later day of that month. */
const at = (hour: number, minute = 0, day = 10) => new Date(2026, 2, day, hour, minute).getTime();
const review = (
  nextReviewAt: number,
  mode: ScheduledReview['mode'] = 'FLASHCARD_HE_EN',
  dictionaryId = 'A'
): ScheduledReview => ({ mode, dictionaryId, nextReviewAt });

const plan = (reviews: ScheduledReview[], now = at(12, 5), options = {}) =>
  planReminders(reviews, { ...DEFAULT_REMINDERS, ...options }, now);

describe('getSlot', () => {
  it('rounds up to the interval, counted from midnight', () => {
    expect(getSlot(at(13, 20), 60)).toBe(at(14));
    expect(getSlot(at(14), 60)).toBe(at(14));
    expect(getSlot(at(14) + 1, 15)).toBe(at(14, 15));
    expect(getSlot(at(13), 360)).toBe(at(18));
    expect(getSlot(at(23, 30), 60)).toBe(at(0, 0, 11));
  });

  it('is never in the past, all year and with every interval', () => {
    for (let time = at(0); time < at(0) + 366 * 86_400_000; time += 47 * 60_000) {
      for (const interval of INTERVALS) {
        const wait = getSlot(time, interval) - time;
        expect(wait >= 0 && wait <= (interval + 60) * 60_000).toBe(true);
      }
    }
  });
});

describe('leaveQuietHours', () => {
  const night = { enabled: true, start: 22, end: 8 };
  it('waits for the end, over midnight or on the same day', () => {
    expect(leaveQuietHours(at(21, 59), night)).toBe(at(21, 59));
    expect(leaveQuietHours(at(22), night)).toBe(at(8, 0, 11));
    expect(leaveQuietHours(at(3), night)).toBe(at(8));
    expect(leaveQuietHours(at(8), night)).toBe(at(8));
    expect(leaveQuietHours(at(13), { enabled: true, start: 12, end: 15 })).toBe(at(15));
  });

  it('does nothing when off or empty', () => {
    expect(leaveQuietHours(at(3), { ...night, enabled: false })).toBe(at(3));
    expect(leaveQuietHours(at(3), { enabled: true, start: 3, end: 3 })).toBe(at(3));
  });
});

describe('planReminders', () => {
  it('groups by time and counts everything due by then', () => {
    const reminders = plan([
      review(at(13, 10)),
      review(at(13, 50), 'TEXT_RECOGNITION', 'B'),
      review(at(13, 55), 'TEXT_RECOGNITION', 'B'),
      review(at(16, 30)),
    ]);
    expect(reminders).toEqual([
      {
        id: `review-${at(14)}`,
        at: at(14),
        title: '3 reviews are due',
        body: 'Hebrew → choose English: 2\nHebrew → English: 1',
        modes: ['TEXT_RECOGNITION', 'FLASHCARD_HE_EN'],
        dictionaryIds: ['A', 'B'],
      },
      expect.objectContaining({ at: at(17), title: '4 reviews are due' }),
    ]);
  });

  it('joins what is already due into one later reminder', () => {
    const reminders = plan([review(at(1)), review(at(12, 5)), review(at(12, 4))]);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({ at: at(14), title: '3 reviews are due' });
  });

  it('moves a night of reviews to one reminder in the morning', () => {
    const night = [23, 24, 26, 30].map((hour) => review(at(hour, 10)));
    expect(plan(night)).toMatchObject([{ at: at(8, 0, 11), title: '4 reviews are due' }]);
  });

  it('is limited, and empty without reviews', () => {
    const many = Array.from({ length: 40 }, (_, i) => review(at(12, 10, 11 + i)));
    expect(plan(many)).toHaveLength(MAX_REMINDERS);
    expect(plan([])).toEqual([]);
  });

  it('reaches reviews that are months away', () => {
    expect(plan([review(at(9, 30, 10 + 180))])).toHaveLength(1);
  });
});

describe('settings', () => {
  it('are off by default, and repaired when unusable', () => {
    for (const stored of [null, '{', 'null', '{"quiet":{"start":99},"intervalMinutes":7}']) {
      expect(parseReminderSettings(stored)).toMatchObject({
        allModes: false,
        intervalMinutes: DEFAULT_REMINDERS.intervalMinutes,
        quiet: DEFAULT_REMINDERS.quiet,
      });
    }
    expect(isModeOn(parseReminderSettings('{"modes":{}}'), 'TEXT_RECOGNITION')).toBe(false);
  });

  it('keeps the other modes on when one is turned off', () => {
    const changed = setMode({ ...DEFAULT_REMINDERS, allModes: true }, 'TEXT_RECOGNITION', false);
    expect(changed.allModes).toBe(false);
    expect(isModeOn(changed, 'TEXT_RECOGNITION')).toBe(false);
    expect(isModeOn(changed, 'FLASHCARD_EN_HE')).toBe(true);
    expect(parseReminderSettings(JSON.stringify(changed))).toEqual(changed);
  });
});
