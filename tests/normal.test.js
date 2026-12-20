import { describe, expect, it } from 'vitest';
import { normalBand, latestWhere, quantile, weeklyMeans, where } from '../src/calc/normal';
describe('your normal', () => {
    it('takes percentiles of sorted values', () => {
        expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
        expect(quantile([0, 10], 0.1)).toBeCloseTo(1);
    });
    it('uses only the window before each point, never the point itself', () => {
        const hist = Array.from({ length: 80 }, (_, i) => ({ x: i, y: i < 70 ? 50 : 90 }));
        const band = normalBand(hist, { window: 60, min: 20 }, [70]);
        expect(band).toEqual([{ x: 70, lo: 50, hi: 50 }]);
    });
    it('skips points without enough history', () => {
        const hist = Array.from({ length: 10 }, (_, i) => ({ x: i, y: i }));
        expect(normalBand(hist, { window: 60, min: 20 })).toEqual([]);
    });
    it('says whether the latest value is usual', () => {
        const hist = Array.from({ length: 40 }, (_, i) => ({ x: i, y: 40 + (i % 10) }));
        hist.push({ x: 40, y: 30 });
        expect(latestWhere(hist)?.where).toBe('low');
        expect(where(45, { lo: 41, hi: 48 })).toBe('usual');
    });
    it('averages Monday-start weeks with enough days', () => {
        // Serial 45992 is a Monday (2025-12-01).
        const pts = [0, 1, 2, 3, 7].map((d) => ({ x: 45992 + d, y: 10 + d }));
        expect(weeklyMeans(pts)).toEqual([{ x: 45992, y: 11.5 }]);
    });
});
