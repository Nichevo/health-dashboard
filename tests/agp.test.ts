// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { isoToSerial } from '../src/data/dates';
import { parseReadings, SLOTS } from '../src/data/glucoseReadings';
import { afterFastBreaks, agp, timeInRange, variability } from '../src/calc/agp';
import type { Fast } from '../src/data/fasts';

const head = ['Date', 'Sensor', ...Array.from({ length: SLOTS }, (_, i) => `${String(Math.floor(i / 12)).padStart(2, '0')}:${String((i % 12) * 5).padStart(2, '0')}`)];
const row = (date: string, f: (slot: number) => number | '') => [date, '1', ...Array.from({ length: SLOTS }, (_, i) => f(i))];

describe('glucose readings', () => {
  const rows = [head, row('2030-03-01', () => 5), row('2030-03-02', (i) => (i >= 144 && i < 168 ? 8.5 : 5)), row('2030-03-03', () => '')];
  const days = parseReadings(rows);

  it('reads one row per day by time header and skips empty days', () => {
    expect(days.map((d) => d.date)).toEqual(['2030-03-01', '2030-03-02']);
    expect(days[1].values[150]).toBe(8.5);
  });

  it('works out time in range, CV and GMI', () => {
    const t = timeInRange(days);
    expect(t.n).toBe(SLOTS * 2);
    expect(t.high).toBeCloseTo((24 / (SLOTS * 2)) * 100);
    const v = variability(days);
    expect(v.mean).toBeGreaterThan(5);
    expect(v.gmi).toBeGreaterThan(5);
    expect(v.cv).toBeGreaterThan(0);
  });

  it('folds days onto one 24-hour profile', () => {
    const pts = agp(days);
    expect(pts.length).toBe(96);
    expect(pts.find((p) => p.h > 12.5 && p.h < 13)!.p95).toBeGreaterThan(8);
    expect(pts[0].p50).toBe(5);
  });

  it('follows the rise after breaking a fast', () => {
    const end = isoToSerial('2030-03-02') + 0.5; // noon
    const fasts = [{ start: end - 0.7, end, target: null, leaveOut: false } as Fast];
    const [b] = afterFastBreaks(days, fasts);
    expect(b.at).toBe('12:00');
    expect(b.start).toBe(8.5);
    expect(b.rise).toBe(0);
  });
});
