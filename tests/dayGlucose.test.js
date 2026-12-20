// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { dayCurve } from '../src/pages/DayGlucose';
describe('day glucose curve', () => {
    it('turns 5-minute slots into hours for the chosen day only', () => {
        const values = Array(288).fill(null);
        values[0] = 5.1;
        values[12] = 5.4;
        values[144] = 7.2;
        const other = Array(288).fill(6);
        const pts = dayCurve([{ date: '2026-01-02', sensor: 'A', values }, { date: '2026-01-03', sensor: 'A', values: other }], '2026-01-02');
        expect(pts).toEqual([{ h: 0, v: 5.1 }, { h: 1, v: 5.4 }, { h: 12, v: 7.2 }]);
    });
});
