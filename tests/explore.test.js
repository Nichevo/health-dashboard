// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { pairs, relation } from '../src/calc/explore';
describe('explore', () => {
    const start = '2030-01-01';
    // Steps go up and down; next night's score follows them.
    const byDate = new Map(Array.from({ length: 60 }, (_, i) => {
        const d = addDays(start, i);
        const steps = 6000 + ((i * 37) % 9) * 500;
        const prevSteps = 6000 + ((((i - 1) * 37) % 9 + 9) % 9) * 500;
        return [d, { date: d, f: { 'oura.steps': steps, 'oura.sleepScore': 60 + prevSteps / 500 }, ex: {}, supps: {} }];
    }));
    it('pairs a day with the next day', () => {
        const ps = pairs(byDate, 'oura.steps', 'oura.sleepScore', 1, start, addDays(start, 58));
        expect(ps).toHaveLength(59);
        const r = relation(ps);
        expect(r.r).toBeGreaterThan(0.99);
        expect(r.p).toBeLessThan(0.001);
    });
    it('needs 10 days', () => {
        expect(relation(pairs(byDate, 'oura.steps', 'oura.sleepScore', 0, start, addDays(start, 5)))).toBeNull();
    });
});
