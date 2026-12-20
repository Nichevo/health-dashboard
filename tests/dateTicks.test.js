import { describe, expect, it } from 'vitest';
import { dateTicks } from '../src/ui/dateTicks';
import { isoToSerial } from '../src/data/dates';
const s = isoToSerial;
describe('dateTicks', () => {
    it('uses days and months for a month view', () => {
        const t = dateTicks(s('2026-01-01'), s('2026-01-31'), 330);
        expect(t.length).toBeGreaterThan(2);
        expect(t.length).toBeLessThanOrEqual(5);
        expect(t[0].label).toMatch(/^\d+ Jan$/);
    });
    it('adds the year on long views', () => {
        const t = dateTicks(s('2020-03-01'), s('2021-09-30'), 330);
        expect(t.length).toBeGreaterThanOrEqual(3);
        expect(t.length).toBeLessThanOrEqual(5);
        for (const x of t)
            expect(x.label).toMatch(/^([A-Z][a-z]{2} )?20\d\d$/);
    });
    it('never crowds a narrow chart', () => {
        for (const [a, b] of [['2019-04-01', '2026-11-16'], ['2026-08-01', '2026-11-16'], ['2026-11-01', '2026-11-16']])
            expect(dateTicks(s(a), s(b), 300).length).toBeLessThanOrEqual(4);
    });
    it('puts month ticks on the first of the month', () => {
        const t = dateTicks(s('2026-02-10'), s('2026-08-20'), 600);
        expect(t.every((x) => /^[A-Z][a-z]{2}$/.test(x.label))).toBe(true);
        expect(t[0].x).toBe(s('2026-03-01'));
    });
});
