// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays, isoToSerial, weekStart } from '../src/data/dates';
import { sleepDebt, sleepNeed } from '../src/calc/sleepDebt';
import type { OuraDay } from '../src/data/oura';

const today = '2030-06-30';
const day = (date: string, h: number, readiness: number) => ({ date, sleepMin: h * 60, readiness, sleepScore: null } as unknown as OuraDay);

describe('sleep debt', () => {
  // 150 nights: well-rested nights (8 h) score 85, others (6.5 h) score 70, alternating by week.
  const days = Array.from({ length: 150 }, (_, i) => {
    const d = addDays(today, -149 + i);
    const good = Math.floor(isoToSerial(weekStart(d)) / 7) % 2 === 0;
    return day(d, good ? 8 : 6.5, good ? 85 : 70);
  });
  it('takes need from the best-rested weeks', () => {
    const n = sleepNeed(days, today);
    expect(n.from).toBe('readiness');
    expect(n.hours).toBe(8);
  });
  it('adds short nights and pays back long ones, never below zero', () => {
    const recent = days.map((d, i) => (i >= 136 ? { ...d, readiness: 60, sleepMin: (i < 143 ? 6 : 9) * 60 } : d));
    const r = sleepDebt(recent, today);
    // 7 nights 2 h short = 14, then 7 nights 1 h over = 7 back.
    expect(r.debt).toBeCloseTo(7, 5);
    const rested = sleepDebt(days.map((d) => ({ ...d, sleepMin: 9 * 60 })), today);
    expect(rested.debt).toBe(0);
  });
});
