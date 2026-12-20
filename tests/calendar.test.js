// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { classify } from '../src/ui/Calendar';
const START = '2020-01-01';
describe('calendar colours', () => {
    it('marks target days as hit, part or miss, and gaps as no data', () => {
        const v = new Map([[START, 50], [addDays(START, 1), 30], [addDays(START, 2), 10]]);
        const dates = [0, 1, 2, 3].map((i) => addDays(START, i));
        const c = classify(v, dates, { kind: 'target', target: 45 }, addDays(START, 3));
        expect([...c.values()]).toEqual(['hit', 'part', 'miss', 'none']);
    });
    it('colours body signals against the days before, the right way round', () => {
        const v = new Map();
        for (let i = 0; i < 40; i++)
            v.set(addDays(START, i), 50 + (i % 5));
        const low = addDays(START, 40);
        const high = addDays(START, 41);
        v.set(low, 30);
        v.set(high, 70);
        const c = classify(v, [START, low, high], { kind: 'normal', better: 'low' }, high);
        expect(c.get(START)).toBe('early');
        expect(c.get(low)).toBe('better');
        expect(c.get(high)).toBe('worse');
    });
    it('leaves future days out', () => {
        const c = classify(new Map(), [addDays(START, 5)], { kind: 'target', target: 1 }, START);
        expect(c.get(addDays(START, 5))).toBe('future');
    });
});
