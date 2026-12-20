// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { energyUse, goalCone, realPace, trendLine } from '../src/calc/weightTrend';
const start = '2030-01-01';
// Losing 0.5 kg a week from 100 kg, with a ±0.4 kg wobble.
const w = Array.from({ length: 56 }, (_, i) => ({ date: addDays(start, i), kg: 100 - (0.5 / 7) * i + (i % 2 ? 0.4 : -0.4) }));
describe('weight trend', () => {
    it('smooths the wobble', () => {
        const t = trendLine(w);
        const last = t[t.length - 1];
        expect(Math.abs(last.trend - (100 - (0.5 / 7) * 55))).toBeLessThan(1);
        expect(Math.abs(t[30].trend - t[29].trend)).toBeLessThan(0.2);
    });
    it('finds the real pace and a goal date with a range', () => {
        const t = trendLine(w);
        const p = realPace(t);
        expect(p.perWeek).toBeCloseTo(-0.5, 1);
        const c = goalCone(t, p, 90);
        expect(c.mid).not.toBeNull();
        expect(c.early <= c.mid).toBe(true);
        expect(c.late == null || c.late >= c.mid).toBe(true);
        expect(c.path[0].lo).toBeCloseTo(c.path[0].hi, 5);
        expect(c.path[c.path.length - 1].hi - c.path[c.path.length - 1].lo).toBeGreaterThan(0);
    });
    it('works out energy use from calories and the trend', () => {
        const t = trendLine(w);
        const kcal = new Map(w.map((x) => [x.date, 2000]));
        const e = energyUse(t, kcal);
        // 0.5 kg a week = about 550 kcal a day on top of 2000 eaten.
        expect(e.kcal).toBeGreaterThan(2350);
        expect(e.kcal).toBeLessThan(2750);
    });
    it('needs enough weigh-ins', () => {
        expect(realPace(trendLine(w.slice(0, 5)))).toBeNull();
    });
});
