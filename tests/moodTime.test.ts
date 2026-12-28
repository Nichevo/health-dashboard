import { describe, expect, it } from 'vitest';
import { averages, besideMood, besideTime, halves, minutesIn } from '../src/calc/moodTime';
import { addDays } from '../src/data/dates';
import type { TimeDay } from '../src/data/timeSpent';
import type { DayRow } from '../src/data/tracking';
import { hoursMin } from '../src/ui/format';

// Made-up numbers only.

const TODAY = '2033-06-20';
const days = (n: number, f: (i: number) => Record<string, number | undefined>) => new Map(Array.from({ length: n }, (_, i) => {
  const date = addDays(TODAY, i - n + 1);
  return [date, { date, row: 0, ex: {}, supps: {}, f: f(i) } as unknown as DayRow];
}));

describe('splitting days in two', () => {
  it('leaves out the middle, and needs three on each side', () => {
    expect(halves([1, 2, 3, 4, 5, 6, 7].map((by) => ({ by, v: by * 10 })))).toEqual({ high: 60, low: 20, highDays: 3, lowDays: 3 });
    expect(halves([1, 2, 3, 4, 5].map((by) => ({ by, v: by })))).toBeNull();
    expect(halves([0, 0, 0, 0, 60, 60, 60].map((by) => ({ by, v: by })))).toEqual({ high: 60, low: 0, highDays: 3, lowDays: 4 });
    expect(halves([3, 3, 3, 3, 3, 3, 4].map((by) => ({ by, v: by })))).toBeNull();
  });
});

describe('better and lower mood days', () => {
  it('puts sleep, stress and time side by side, without today', () => {
    // Today, the last one, would spoil the averages.
    const by = days(9, (i) => (i === 8 ? { 'lifehelper.mood': 5, 'oura.stressMin': 900, 'time.Work': 900 } : { 'lifehelper.mood': i % 2 ? 4 : 2, 'oura.stressMin': i % 2 ? 30 : 90, 'oura.sleepHours': 7, 'time.Work': i % 2 ? 0 : 480 }));
    const rows = besideMood(by, TODAY, ['Work']);
    expect(rows.map((r) => r.label)).toEqual(['Sleep the night before', 'High stress that day', 'Time: Work']);
    expect(rows[0].split).toMatchObject({ high: 420, low: 420 });
    expect(rows[1].split).toEqual({ high: 30, low: 90, highDays: 4, lowDays: 4 });
    expect(rows[2].split).toMatchObject({ high: 0, low: 480 });
  });
});

describe('days with more and less time', () => {
  it('reads sleep from the night after', () => {
    // Long work days are the odd ones; the short nights end on the even ones.
    const by = days(10, (i) => ({ 'time.Work': i % 2 ? 600 : 100, 'oura.sleepHours': i % 2 ? 8 : 6 }));
    const [r] = besideTime(by, TODAY, ['Work', 'Gym']);
    expect(r).toMatchObject({ group: 'Work', mood: null, stress: null });
    expect(r.sleep).toMatchObject({ high: 360, low: 480 });
    expect(besideTime(by, TODAY, ['Gym'])).toEqual([]);
  });
});

describe('an average day', () => {
  // A Friday and a Saturday.
  const two: TimeDay[] = [{ date: '2033-06-03', version: '', minutes: { Work: 480, Home: 900, Private: 60 } }, { date: '2033-06-04', version: '', minutes: { Home: 1200, Gym: 60 } }];
  it('keeps private places and small groups together as everything else', () => {
    expect(minutesIn(two[0], ['Home'])).toEqual({ groups: [900], rest: 540 });
    expect(averages(two, ['Home', 'Work'])).toEqual([
      { group: 'Home', all: 1050, weekday: 900, weekend: 1200 },
      { group: 'Work', all: 240, weekday: 480, weekend: 0 },
      { group: 'Everything else', all: 60, weekday: 60, weekend: 60 },
    ]);
  });
  it('has no weekend before there was one', () => {
    expect(averages([two[0]], ['Home'])[0].weekend).toBeNull();
    expect(averages([], ['Home'])).toEqual([]);
  });
});

it('writes minutes as hours', () => {
  expect([0, 40, 59.6, 425].map(hoursMin)).toEqual(['0 min', '40 min', '1 h 00', '7 h 05']);
});
