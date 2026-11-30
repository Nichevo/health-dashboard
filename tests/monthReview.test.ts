// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { monthEnd, monthReview, nextMonth, prevMonth } from '../src/calc/monthReview';

describe('month in review', () => {
  it('steps months', () => {
    expect(prevMonth('2030-01')).toBe('2029-12');
    expect(nextMonth('2030-12')).toBe('2031-01');
    expect(monthEnd('2030-02')).toBe('2030-02-28');
  });
  it('compares with the month before', () => {
    const days = Array.from({ length: 61 }, (_, i) => {
      const date = addDays('2030-03-01', i);
      const april = date >= '2030-04-01';
      return { date, f: { weight: 90 - i * 0.05, 'oura.sleepHours': april ? 7.5 : 6.8, 'oura.hrv': 40, 'oura.sleepScore': 75 + (i % 7) }, ex: {}, supps: {} };
    });
    const model = { days, byDate: new Map(days.map((d) => [d.date, d])), findings: [], settings: {} } as never;
    const r = monthReview(model, '2030-04', '2030-05-10');
    expect(r.title).toBe('April 2030');
    expect(r.lines.find((l) => l.key === 'oura.sleepHours')).toMatchObject({ tone: 'good' });
    expect(r.lines.find((l) => l.key === 'oura.sleepHours')!.text).toContain('rose to 7.5 h');
    expect(r.lines.find((l) => l.key === 'oura.hrv')!.text).toContain('steady');
    expect(r.lines.find((l) => l.key === 'weight')!.text).toMatch(/Weight trend down/);
  });
});
