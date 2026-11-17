import { describe, expect, it } from 'vitest';
import { fastToRow, fromSerial, parseFasts, runningFast, serialFrom, sheetDateTime, toDateTime, toSerial, trackingCells, type Fast } from '../src/data/fasts';
import { dailyFastHours, fastMarkers, fastStreak, hm, usualEndAfter, usualFast } from '../src/calc/fasts';
import { withPendingFasts } from '../src/data/store';
import { fastHours } from '../src/calc/food';
import { addDays, type IsoDate } from '../src/data/dates';

// All values here are made up.
const at = (d: string, t: string) => serialFrom(d, t)!;
const fast = (s: [string, string], e: [string, string] | null, extra: Partial<Fast> = {}): Fast => ({
  start: at(...s), end: e ? at(...e) : null, target: null, brokeWith: '', note: '', source: 'Tracking', check: '', leaveOut: false, row: 2, ...extra,
});

describe('fast times', () => {
  it('round-trips local dates through sheet serials', () => {
    const d = new Date(2026, 10, 17, 7, 50, 0);
    expect(fromSerial(toSerial(d)).getTime()).toBe(d.getTime());
    expect(sheetDateTime(toSerial(d))).toBe('2026-11-17 07:50');
  });

  it('reads serials and both text forms', () => {
    const s = at('2026-01-25', '19:06');
    expect(toDateTime(s)).toBe(s);
    expect(toDateTime('25/01/2026 19:06')).toBeCloseTo(s, 8);
    expect(toDateTime('2026-01-25 19:06')).toBeCloseTo(s, 8);
    expect(toDateTime('19:06')).toBeNull();
  });
});

describe('parseFasts', () => {
  it('finds columns by header and keeps a running fast open', () => {
    const rows = [
      ['Started', 'Ended', 'Hours', 'Target (h)', 'Broke with', 'Note', 'Source', 'Check', 'Leave out'],
      [at('2026-11-15', '20:00'), at('2026-11-16', '14:00'), 18, '', 'Food', '', 'Tracking', '', ''],
      ['16/11/2026 19:30', '', '', 20, '', '', 'App', '', ''],
      ['', '', '', '', '', '', '', '', ''],
    ];
    const f = parseFasts(rows);
    expect(f).toHaveLength(2);
    expect(f[0].row).toBe(2);
    expect(f[1]).toMatchObject({ end: null, target: 20, row: 3 });
    expect(runningFast(f)?.row).toBe(3);
  });

  it('writes rows the parser reads back', () => {
    const f = fast(['2026-11-15', '20:00'], ['2026-11-16', '14:30'], { brokeWith: 'Food', note: '=bad' });
    const row = fastToRow(f);
    expect(row.slice(0, 3)).toEqual(['2026-11-15 20:00', '2026-11-16 14:30', 18.5]);
    expect(row[5]).toBe("'=bad");
  });
});

describe('dailyFastHours', () => {
  it('puts a normal fast on the day it ended', () => {
    const m = dailyFastHours([fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00'])]);
    expect([...m]).toEqual([['2026-11-16', 18]]);
  });

  it('splits a long fast back from its end, up to 24 h a day', () => {
    const m = dailyFastHours([fast(['2026-11-11', '19:00'], ['2026-11-13', '12:00'])]);
    expect(m.get('2026-11-13')).toBe(24);
    expect(m.get('2026-11-12')).toBe(17);
    expect(m.has('2026-11-11')).toBe(false);
  });

  it('skips fasts left out and running fasts', () => {
    const m = dailyFastHours([
      fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00'], { leaveOut: true }),
      fast(['2026-11-16', '20:00'], null),
    ]);
    expect(m.size).toBe(0);
  });
});

describe('fastStreak', () => {
  const days = (from: IsoDate, hours: number[]) => new Map(hours.map((h, i) => [addDays(from, i), h]));
  // 2026-11-02 is a Monday.
  it('counts days at target and excuses one miss a week', () => {
    const m = days('2026-11-02', [18, 19, 12, 18, 20, 18, 18, 18, 18]);
    expect(fastStreak(m, 18, '2026-11-10', 1)).toMatchObject({ current: 9, best: 9 });
    expect(fastStreak(m, 18, '2026-11-10', 0).current).toBe(6);
  });

  it('breaks on a second miss in the same week', () => {
    const m = days('2026-11-02', [18, 12, 18, 12, 18]);
    expect(fastStreak(m, 18, '2026-11-06', 1)).toMatchObject({ current: 1, best: 3 });
  });

  it("doesn't break for today before today's fast has ended", () => {
    const m = days('2026-11-02', [18, 18, 18]);
    expect(fastStreak(m, 18, '2026-11-05', 1).current).toBe(3);
  });
});

describe('Tracking cells for a finished fast', () => {
  it('uses plain times for an overnight fast', () => {
    expect(trackingCells(fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00']))).toEqual({ date: '2026-11-16', fastStart: '20:00', fastEnd: '14:00' });
  });
  it('keeps the start date for a fast over 24 h, as the sheet does', () => {
    expect(trackingCells(fast(['2026-11-11', '19:00'], ['2026-11-13', '12:00']))).toEqual({ date: '2026-11-13', fastStart: '11/11/2026 19:00', fastEnd: '12:00' });
  });
});

describe('queued fasts and helpers', () => {
  it('shows starts and ends made offline', () => {
    const base = [fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00'])];
    const s = at('2026-11-16', '19:30');
    const started = withPendingFasts(base, [{ kind: 'start', start: s, target: 20 }]);
    expect(runningFast(started)?.target).toBe(20);
    const ended = withPendingFasts(base, [{ kind: 'start', start: s, target: null }, { kind: 'end', start: s, end: at('2026-11-17', '13:30'), brokeWith: 'Food', note: '', target: null }]);
    expect(runningFast(ended)).toBeNull();
    expect(ended).toHaveLength(2);
  });

  it('works out the usual length and break-fast time', () => {
    const fs = [fast(['2026-11-14', '20:00'], ['2026-11-15', '13:00']), fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00']), fast(['2026-11-16', '19:00'], ['2026-11-17', '13:00'])];
    const u = usualFast(fs);
    expect(u.hours).toBe(18);
    expect(u.endMin).toBe(13 * 60);
    expect(usualEndAfter(at('2026-11-17', '19:00'), u.endMin)).toBeCloseTo(at('2026-11-18', '13:00'), 8);
  });

  it('lists markers once, in order', () => {
    expect(fastMarkers(16).map((m) => m.h)).toEqual([12, 16, 24]);
    expect(fastMarkers(36).map((m) => m.h)).toEqual([12, 16, 24, 36, 48]);
    expect(hm(18.42)).toBe('18 h 25 m');
  });

  it('prefers Fasts tab hours over the Tracking column, and honours left-out days', () => {
    const row = (f: Record<string, unknown>) => ({ date: '2026-11-16', row: 5, f, ex: {}, supps: {} }) as never;
    expect(fastHours(row({ fastHours: 15.2 }))).toBe(15.2);
    expect(fastHours(row({ fastHours: 15.2, 'fast.hours': 24 }))).toBe(24);
    expect(fastHours(row({ fastHours: 15.2, 'fast.hours': null }))).toBeNull();
  });
});
