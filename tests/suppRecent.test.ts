import { describe, expect, it } from 'vitest';
import { recentTakes } from '../src/calc/suppRecent';
import { uniqueOps, withPendingSupps, sameRow, type SuppOp } from '../src/data/store';
import type { SuppTake } from '../src/data/supplements';

const r = (date: string, time: string, name: string, slot: string, amount: number | null, bottle = '', row = 2): SuppTake =>
  ({ date, time, name, amount, unit: 'mg', pills: bottle ? 1 : null, slot, vsPlan: '', source: 'App', note: '', bottle, row });
const strip = ({ row: _r, ...t }: SuppTake) => t;

describe('last 2 days list', () => {
  const log = [
    r('2026-01-01', '15:44', 'Omega-3', 'Lunch', 1000),
    r('2026-01-01', '15:44', 'Omega-3', 'Lunch', 1000),
    r('2026-01-02', '21:46', 'Magnesium', 'Bed', 64, 'Sleep caps'),
    r('2026-01-02', '21:46', '5-HTP', 'Bed', 100, 'Sleep caps'),
    r('2026-01-02', '13:31', 'Magnesium', 'Bed', 500),
    r('2026-01-02', '09:00', 'Creatine', 'Morning', 5),
    r('2025-12-30', '09:00', 'Creatine', 'Morning', 5),
  ];
  const g = recentTakes(log, ['2026-01-01', '2026-01-02']);
  it('groups a bottle tick into one line, newest first, and leaves older days out', () => {
    expect(g.map((x) => `${x.date} ${x.time} ${x.title}`)).toEqual([
      '2026-01-02 21:46 Sleep caps', '2026-01-02 13:31 Magnesium', '2026-01-02 09:00 Creatine', '2026-01-01 15:44 Omega-3', '2026-01-01 15:44 Omega-3',
    ]);
    expect(g[0].rows.map((x) => x.name)).toEqual(['Magnesium', '5-HTP']);
  });
  it('flags takes saved twice and plain takes a bottle also covered', () => {
    expect(g.filter((x) => x.twice).length).toBe(2);
    expect(g[1].alsoBottle).toBe(true);
    expect(g[2].alsoBottle).toBe(false);
  });
  it('a doubled bottle tick becomes two lines', () => {
    const two = recentTakes([...log.slice(2, 4), ...log.slice(2, 4)], ['2026-01-02']);
    expect(two.length).toBe(2);
    expect(two.every((x) => x.twice && x.rows.length === 2)).toBe(true);
  });
});

describe('fixing a take', () => {
  const log = [r('2026-01-01', '15:44', 'Omega-3', 'Lunch', 1000, '', 2), r('2026-01-01', '15:44', 'Omega-3', 'Lunch', 1000, '', 3)];
  it('deleting one of two identical rows leaves the other', () => {
    const op: SuppOp = { kind: 'edit', id: 'a', date: '2026-01-01', old: [strip(log[0])], takes: [] };
    expect(withPendingSupps(log, [op]).length).toBe(1);
  });
  it('a change applied twice (queued and on screen) shows once', () => {
    const moved = { ...strip(log[0]), time: '12:00' };
    const op: SuppOp = { kind: 'edit', id: 'a', date: '2026-01-01', old: [strip(log[0])], takes: [moved] };
    const out = withPendingSupps(log, uniqueOps([op, JSON.parse(JSON.stringify(op)) as SuppOp]));
    expect(out.filter((t) => t.time === '12:00').length).toBe(1);
    expect(out.length).toBe(2);
  });
  it('rows match by content, bottle included', () => {
    expect(sameRow(strip(log[0]), { ...strip(log[0]), bottle: 'X' })).toBe(false);
    expect(sameRow(strip(log[0]), { ...strip(log[0]), name: 'omega-3 ' })).toBe(true);
  });
});
