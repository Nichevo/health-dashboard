import { describe, expect, it } from 'vitest';
import { CUTOFF_OUTCOMES, bandsFor, bestCutoff, cutoffReads, gapNights, usualBed } from '../src/calc/cutoffSleep';
import { addDays, isoToSerial } from '../src/data/dates';
import type { OuraDay } from '../src/data/oura';
import type { Night } from '../src/calc/day';
import type { DayRow } from '../src/data/tracking';
import type { Fast } from '../src/data/fasts';

const oura = (date: string, deep: number): OuraDay => ({ date, deepMin: deep, sleepScore: 80, lowestHr: 55, sleepMin: 420, nightOk: true } as unknown as OuraDay);

describe('eating cut-off vs sleep', () => {
  it('finds the gap from fasts or the Last meal time, and a best cut-off', () => {
    const nights: Night[] = [];
    const byOura = new Map<string, OuraDay>();
    const days = new Map<string, DayRow>();
    const fasts: Fast[] = [];
    for (let i = 0; i < 80; i++) {
      const wake = addDays('2026-01-01', i);
      const bed = isoToSerial(wake) - 1 + 22.5 / 24; // 22:30 the evening before
      const gapH = [1, 1.5, 2.25, 3.5, 4.5][i % 5];
      nights.push({ wake, bed, up: bed + 0.33, from: 'Oura', sleepMin: 420, latencyMin: 10 });
      byOura.set(wake, oura(wake, gapH >= 3 ? 95 + (i % 3) : 75 + (i % 3)));
      if (i % 2) fasts.push({ start: bed - gapH / 24, end: null, target: null, brokeWith: '', note: '', source: '', check: '', leaveOut: false, row: 0 });
      else {
        const t = 22.5 - gapH;
        days.set(wake, { date: wake, row: 0, f: { fastStart: `${String(Math.floor(t)).padStart(2, '0')}:${String(Math.round((t % 1) * 60)).padStart(2, '0')}` }, ex: {}, supps: {} } as unknown as DayRow);
      }
    }
    const ns = gapNights(nights, byOura, fasts, days, '2026-01-01');
    expect(ns.length).toBe(80);
    expect(ns[0].gap).toBeCloseTo(1, 5);
    expect(ns[1].gap).toBeCloseTo(1.5, 5);
    const deep = CUTOFF_OUTCOMES[0];
    const bands = bandsFor(ns, deep);
    expect(bands[0].nights).toBe(32);
    const reads = cutoffReads(ns, deep);
    const best = bestCutoff(reads);
    expect(best?.hours).toBe(2.5); // the shortest gap that gets the full benefit
    expect(best!.diff).toBeCloseTo(20, 0);
    expect(usualBed(ns)).toBeCloseTo(630, 0);
  });
});
