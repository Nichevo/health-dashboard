// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { monthGrid, shiftMonth } from '../src/ui/MonthPicker';
describe('month picker', () => {
    it('shifts months across years', () => {
        expect(shiftMonth('2026-01', -1)).toBe('2025-12');
        expect(shiftMonth('2026-12', 1)).toBe('2027-01');
        expect(shiftMonth('2026-05', -12)).toBe('2025-05');
    });
    it('covers the month in whole Monday-first weeks', () => {
        const g = monthGrid('2026-11'); // 1 Nov 2026 is a Sunday
        expect(g.length % 7).toBe(0);
        expect(g[0]).toBe('2026-10-26');
        expect(g).toContain('2026-11-30');
        expect(g[g.length - 1]).toBe('2026-12-06');
    });
});
