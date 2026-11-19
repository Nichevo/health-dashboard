// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { buildModel } from '../src/data/store';
import { doneCount, headsUp, todayTodo } from '../src/calc/today';
import { HEADER_ROWS, dataRow } from './fixtures';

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
    const missing = todayTodo(m, addDays(START, 5), 8).find((i) => i.key === 'weight')!;
    expect(missing.done).toBe(false);
    expect(missing.detail).toBe('Last 3 days ago');
  });

  it('shows each thing once: no weigh-in row from the Status list as well', () => {
    const keys = todayTodo(model(), addDays(START, 5), 8).map((i) => i.key);
    expect(keys.filter((k) => k === 'weight' || k === 'status-weight')).toEqual(['weight']);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys[0]).toBe('checkin');
  });

  it('adds Going to bed in the evening without counting it', () => {
    const m = model();
    const day = todayTodo(m, addDays(START, 9), 8);
    const eve = todayTodo(m, addDays(START, 9), 20);
    expect(day.some((i) => i.key === 'bed')).toBe(false);
    expect(eve.find((i) => i.key === 'bed')?.uncounted).toBe(true);
    expect(doneCount(eve).total).toBe(doneCount(day).total);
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
