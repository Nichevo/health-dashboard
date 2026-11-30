// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { explainDay } from '../src/calc/explain';
import type { Finding } from '../src/calc/findings';

const f = (key: string, name: string, source: string, gap: number, group: Finding['group'] = 'confirmed', rule = 'marked', value = ''): Finding =>
  ({ key, kind: 'daily', habit: { name, source, rule, value }, outcome: 'hrv_night', group, gap, helps: gap > 0, better: 'higher' } as unknown as Finding);

describe('why was this day like this', () => {
  it('lists habits done the day before and what is left unexplained', () => {
    const byDate = new Map([['2030-01-01', { date: '2030-01-01', f: { 'drink.alcohol': 2, 'oura.walkMin': 5 }, ex: {}, supps: {} }]]) as never;
    const findings = [
      f('a', 'Alcohol', 'field:drink.alcohol', -8),
      f('b', 'Walk 30 min+', 'field:oura.walkMin', 4, 'confirmed', 'at_least', '30'),
      f('c', 'Building one', 'field:drink.alcohol', -20, 'building'),
    ];
    const rows = [{ label: 'Overnight HRV', value: 30, usual: { lo: 36, hi: 50 }, where: 'low' }];
    const [e] = explainDay(rows, findings, byDate, '2030-01-02');
    expect(e.off).toBe(-13);
    expect(e.reasons.find((r) => r.key === 'a')).toMatchObject({ done: true, gap: -8 });
    expect(e.reasons.find((r) => r.key === 'b')).toMatchObject({ done: false });
    expect(e.reasons.some((r) => r.key === 'c')).toBe(false);
    expect(e.explained).toBe(-8);
  });
  it('skips usual days', () => {
    expect(explainDay([{ label: 'Overnight HRV', value: 40, usual: { lo: 36, hi: 50 }, where: 'usual' }], [], new Map(), '2030-01-02')).toEqual([]);
  });
});
