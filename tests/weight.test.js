import { describe, expect, it } from 'vitest';
import { bmiHeadline, bmiWeekly, rolling7, weightHeadline, weighIns } from '../src/calc/weight';
import { addDays } from '../src/data/dates';
// Made-up series: 100 kg falling 0.1 kg a day for 30 days.
const start = '2026-01-05';
const series = Array.from({ length: 30 }, (_, i) => ({ date: addDays(start, i), kg: 100 - i * 0.1 }));
describe('weight', () => {
    it('drops impossible values', () => {
        const days = [{ date: start, f: { weight: 300 } }, { date: addDays(start, 1), f: { weight: 99 } }];
        expect(weighIns(days)).toEqual([{ date: addDays(start, 1), kg: 99 }]);
    });
    it('computes the 7-day rolling average and gap breaks', () => {
        const r = rolling7([...series.slice(0, 7), { date: addDays(start, 12), kg: 98 }]);
        expect(r[6].avg).toBeCloseTo(99.7, 5);
        expect(r[7].breakBefore).toBe(true);
    });
    it('builds the headline', () => {
        const h = weightHeadline(series, { goalKg: 90, paceKgPerWeek: 0.5, journeyStart: start });
        expect(h.latest?.kg).toBeCloseTo(97.1);
        expect(h.avg7).toBeCloseTo(97.4);
        expect(h.avg7Change).toBeCloseTo(-0.7);
        expect(h.lostSinceStart).toBeCloseTo(2.9);
        expect(h.toGo).toBeCloseTo(7.1);
        expect(h.goalDate).toBe(addDays(addDays(start, 29), 100)); // 7.1 / 0.5 = 14.2 weeks -> 100 days
        expect(weightHeadline(series, { goalKg: 98, paceKgPerWeek: 0.5 }).goalDate).toBe('reached');
    });
    it('computes weekly BMI and bands', () => {
        const weeks = bmiWeekly(series, 2);
        expect(weeks[0].week).toBe('2026-01-05');
        expect(weeks[0].count).toBe(7);
        expect(weeks[0].bmi).toBeCloseTo(99.7 / 4, 5);
        const h = bmiHeadline(bmiWeekly(series, 1.85), 1.85, 97.1);
        expect(h.band).toBe('Overweight');
        expect(h.toNextBand?.band).toBe('Healthy');
        expect(h.toNextBand?.kg).toBeCloseTo(97.1 - 25 * 1.85 ** 2 + 0.1, 5);
        expect(h.toHealthy).toBeCloseTo(97.1 - 25 * 1.85 ** 2 + 0.1, 5);
    });
});
