// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { buildModel } from '../src/data/store';
import { doneCount, headsUp, todayTodo } from '../src/calc/today';
import { HEADER_ROWS, dataRow } from './fixtures';
import { buildStatus } from '../src/calc/status';
import type { TestDef } from '../src/data/tests';

const START = '2030-01-01'; // a Tuesday

function model() {
  const rows = [];
  for (let i = 0; i < 10; i++) {
    const d = addDays(START, i);
    rows.push(dataRow(d, { kg: i >= 3 && i <= 5 ? undefined : 100 - i * 0.1 }));
  }
  return buildModel({
    loadedAt: 0, header: HEADER_ROWS, tracking: [...HEADER_ROWS, ...rows], trackingFirstRow: 1,
    settingsRows: [], testsRows: [], tabs: ['Tracking', 'Settings', 'Tests'],
  });
}

describe('Today: one To do list', () => {
  it('ticks the weigh-in when today has one, and says how long since the last when not', () => {
    const m = model();
    const done = todayTodo(m, addDays(START, 9), 8).find((i) => i.key === 'weight')!;
    expect(done.done).toBe(true);
    expect(done.detail).toBe('99.1 kg');
    // The sheet has the scale's other numbers too, so it opens where all of them are typed.
    expect(done.href).toBe(`#/data/${addDays(START, 9)}`);
    const missing = todayTodo(m, addDays(START, 5), 8).find((i) => i.key === 'weight')!;
    expect(missing.done).toBe(false);
    expect(missing.detail).toBe('Last 3 days ago');
  });

  it('shows each thing once: no weigh-in row from the Status list as well', () => {
    const keys = todayTodo(model(), addDays(START, 5), 8).map((i) => i.key);
    expect(keys.filter((k) => k === 'weight' || k === 'status-weight')).toEqual(['weight']);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys[0]).toBe('checkin-morning');
  });

  it('keeps tests and retests off the To do list (daily data collection only)', () => {
    const m = model();
    const today = addDays(START, 9);
    const base: TestDef = { id: 'T1', name: 'Sample test', category: 'Fitness', kind: 'compare', status: 'Running', round: 1, testSource: 'x', testRule: '', testValue: '', compare: '', outcome: 'y', readWhen: '', better: '', daysEachSide: 7, notes: '', retestAfterDays: 0, row: 2 };
    m.tests.push(
      { ...base, start: addDays(START, 0), end: addDays(START, 7) },
      { ...base, id: 'T2', name: 'Old test', status: 'Done', start: '2029-10-01', end: '2029-11-01', retestAfterDays: 30 },
    );
    const status = buildStatus(m, today).updates.map((u) => u.key);
    expect(status).toContain('test-T1');
    expect(status).toContain('retest-T2');
    const keys = todayTodo(m, today, 8).map((i) => i.key);
    expect(keys.some((k) => /^status-(re)?test-/.test(k))).toBe(false);
  });

  it('adds Going to bed in the evening without counting it', () => {
    const m = model();
    const day = todayTodo(m, addDays(START, 9), 8);
    const eve = todayTodo(m, addDays(START, 9), 20);
    expect(day.some((i) => i.key === 'bed')).toBe(false);
    expect(eve.find((i) => i.key === 'bed')?.uncounted).toBe(true);
    expect(doneCount(eve).total).toBe(doneCount(day).total);
  });

  it('has a check-in row for each part of the day, later ones greyed until their time', () => {
    const m = model();
    const morning = todayTodo(m, addDays(START, 9), 8).filter((i) => i.action === 'checkin');
    expect(morning.map((i) => i.key)).toEqual(['checkin-morning', 'checkin-mid_morning', 'checkin-midday', 'checkin-evening']);
    expect(morning.map((i) => i.label)).toEqual(['Wake up check-in', 'Mid-morning check-in', 'Midday check-in', 'Evening check-in']);
    expect(morning.map((i) => i.later)).toEqual([undefined, 'from 09:00', 'from 11:00', 'from 17:00']);
    expect(morning.map((i) => i.when)).toEqual(['morning', 'morning', 'day', 'evening']);
    const evening = todayTodo(m, addDays(START, 9), 19).filter((i) => i.action === 'checkin');
    expect(evening.every((i) => !i.later)).toBe(true);
  });

  it('adds the Sunday review row on Sunday and Monday only', () => {
    const m = model();
    expect(todayTodo(m, '2030-01-06', 9).some((i) => i.key === 'review')).toBe(true); // Sunday
    expect(todayTodo(m, '2030-01-07', 9).some((i) => i.key === 'review')).toBe(true); // Monday
    expect(todayTodo(m, '2030-01-08', 9).some((i) => i.key === 'review')).toBe(false);
  });

  it('heads-up only lists things that need a look (here: the sample sheet is missing columns)', () => {
    const h = headsUp(model(), addDays(START, 9));
    expect(h.map((x) => x.key)).toEqual(['columns']);
    expect(h[0].text).toMatch(/couldn't be matched/);
  });
});
