import { describe, expect, it } from 'vitest';
import { parseLabel, labelLines, countsAsFor, readExpiry } from '../src/calc/label';
import { parseBottles, bottleToRows, splitTake, BOTTLE_COLUMNS, bottlesFor, expiryState, bottleCost, forNames, countsForSeveral } from '../src/data/bottles';
import { buildSuppItems, todayView } from '../src/calc/supplements';
import { withPendingSupps, fillBottleDays, suppHabitNames, takesReplaced } from '../src/data/store';
// A made-up mixed label laid out the way real ones are (wrapped lines, forms
// of one mineral with "equiv." amounts, and a total line).
const LABEL = `ACTIVE INGREDIENTS:
• Total elemental zinc: 20 mg
• Zinc gluconate 70 mg
(equiv. zinc 10 mg)
• Zinc citrate 31 mg (equiv.
zinc 10 mg)
• Glycine 200 mg
• Chamomile (M. recutita) flower ext.
equiv. to 400 mg
• Lemon balm (M. officinalis) leaf ext equiv.
to 250 mg
Also contains encapsulating aids.
Not to be taken during pregnancy.
30 VEGE CAPSULES`;
describe('label reading', () => {
    it('joins wrapped lines', () => {
        const l = labelLines(LABEL);
        expect(l).toContain('Zinc gluconate 70 mg (equiv. zinc 10 mg)');
        expect(l).toContain('Chamomile (M. recutita) flower ext. equiv. to 400 mg');
    });
    it('reads ingredients, counts the total once and keeps the forms as parts', () => {
        const r = parseLabel(LABEL, ['Zinc', 'Glycine']);
        expect(r.size).toBe(30);
        expect(r.per).toBe('capsule');
        const counted = r.ings.filter((g) => !g.part).map((g) => [g.countsAs, g.amount, g.unit]);
        expect(counted).toEqual([
            ['Zinc', 20, 'mg'],
            ['Glycine', 200, 'mg'],
            ['Chamomile', 400, 'mg'],
            ['Lemon balm', 250, 'mg'],
        ]);
        expect(r.ings.filter((g) => g.part).map((g) => g.amount)).toEqual([10, 10]);
    });
    it('adds up forms when there is no total line', () => {
        const r = parseLabel('Zinc gluconate 70 mg (equiv. zinc 10 mg)\nZinc citrate 31 mg (equiv. zinc 10 mg)');
        expect(r.ings.filter((g) => !g.part).map((g) => g.amount)).toEqual([10, 10]);
    });
    it('names minerals simply', () => {
        expect(countsAsFor('Total elemental zinc')).toBe('Zinc');
        expect(countsAsFor('glycine', ['Glycine'])).toBe('Glycine');
    });
});
describe('bottles tab', () => {
    const header = [...BOTTLE_COLUMNS];
    const b = { name: 'Sleep blend', per: 'capsule', usual: 1, size: 30, opened: '2026-01-05', finished: null, expires: '2027-02-28', cost: 30, link: '', forName: 'Zinc', ings: [
            { ingredient: 'Elemental zinc', amount: 20, unit: 'mg', countsAs: 'Zinc' },
            { ingredient: 'Glycine', amount: 200, unit: 'mg', countsAs: 'Glycine' },
        ] };
    it('round-trips rows and groups them into one bottle', () => {
        const rows = [header, ...bottleToRows(b)];
        const [p] = parseBottles(rows);
        expect(p.name).toBe('Sleep blend');
        expect(p.ings).toHaveLength(2);
        expect(p.rows).toEqual([2, 3]);
        expect(p.forName).toBe('Zinc');
        expect(bottlesFor([p], 'zinc')).toHaveLength(1);
    });
    it('splits a take into each supplement, in that supplement’s unit', () => {
        const [p] = parseBottles([header, ...bottleToRows(b)]);
        expect(splitTake(p, 2, (n) => (n === 'Glycine' ? 'g' : 'mg'))).toEqual([
            { name: 'Zinc', amount: 40, unit: 'mg' },
            { name: 'Glycine', amount: 0.4, unit: 'g' },
        ]);
    });
});
describe('mixed bottles in the supplement model', () => {
    const header = [...BOTTLE_COLUMNS];
    const bottles = parseBottles([header,
        ['Sleep blend', 'Elemental zinc', 20, 'mg', 'Zinc', 'capsule', 1, 30, '2030-01-05', '', 'Zinc'],
        ['Sleep blend', 'Glycine', 200, 'mg', 'Glycine', 'capsule', 1, 30, '2030-01-05', '', 'Zinc'],
    ]);
    const col = { index: 1, letter: 'B', name: 'Zinc', group: 'Vits', plan: '' };
    const day = (date, supps) => ({ date, row: 1, f: {}, ex: {}, supps });
    const t = (name, amount, slot = 'Bed') => ({ date: '2030-01-06', time: '21:00', name, amount, unit: 'mg', pills: 1, slot, vsPlan: '', source: 'App', note: '', bottle: 'Sleep blend' });
    it('adds bottle-only ingredients as their own supplements, kept off the Today chips', () => {
        const items = buildSuppItems({ plan: [], columns: [col], list: [], log: [], days: [], today: '2030-01-06', bottles });
        const gly = items.find((i) => i.name === 'Glycine');
        expect(gly).toMatchObject({ viaBottle: 'Sleep blend', status: 'needed', unit: 'mg' });
        expect(items.find((i) => i.name === 'Zinc').viaBottle).toBeNull();
        const v = todayView(items, [], undefined, '2030-01-06');
        expect(v.needed.map((n) => n.item.name)).not.toContain('Glycine');
    });
    it('a bottle tick replaces the slot rows for every name it holds; an empty one unticks', () => {
        const old = [{ ...t('Zinc', 40), row: 2 }, { ...t('Glycine', 400), row: 3 }, { ...t('Zinc', 5, 'Morning'), row: 4 }];
        const ticked = withPendingSupps(old, [{ kind: 'takes', date: '2030-01-06', slot: 'Bed', clear: ['Zinc', 'Glycine'], takes: [t('Zinc', 20), t('Glycine', 200)] }]);
        expect(ticked.map((x) => [x.name, x.slot, x.amount])).toEqual([['Zinc', 'Morning', 5], ['Zinc', 'Bed', 20], ['Glycine', 'Bed', 200]]);
        const un = withPendingSupps(ticked, [{ kind: 'takes', date: '2030-01-06', slot: 'Bed', clear: ['Zinc', 'Glycine'], takes: [] }]);
        expect(un.map((x) => x.slot)).toEqual(['Morning']);
    });
    it('days since the bottle opened count as not taken for bottle-only ingredients, and they become habits', () => {
        const log = [{ ...t('Glycine', 200), row: 2 }];
        const days = [day('2030-01-04', { Zinc: false }), day('2030-01-05', { Zinc: false }), day('2030-01-06', { Zinc: true, Glycine: true })];
        const items = buildSuppItems({ plan: [], columns: [col], list: [], log, days, today: '2030-01-06', bottles });
        const supps = { list: [], log, bottles, items };
        fillBottleDays(days, supps, '2030-01-06');
        expect(days.map((d) => d.supps.Glycine)).toEqual([undefined, false, true]);
        expect(suppHabitNames({ cols: { supplements: [col] }, supps })).toEqual(['Zinc', 'Glycine']);
    });
});
describe('expiry and cost', () => {
    it('reads use-by dates in the usual label styles', () => {
        expect(readExpiry('EXP: 2029/02/17')).toBe('2029-02-17');
        expect(readExpiry('Best before 17/02/2029')).toBe('2029-02-17');
        expect(readExpiry('EXP 02/2029')).toBe('2029-02-28');
        expect(readExpiry('Expiry: FEB 2028')).toBe('2028-02-29');
        expect(readExpiry('No date here')).toBeNull();
    });
    it('flags expired and soon', () => {
        expect(expiryState('2030-01-01', '2030-01-02')).toBe('expired');
        expect(expiryState('2030-02-15', '2030-01-02')).toBe('soon');
        expect(expiryState('2031-01-01', '2030-01-02')).toBe('');
        expect(expiryState(null, '2030-01-02')).toBe('');
    });
    it('works out cost per capsule and per month', () => {
        const c = bottleCost({ cost: 30, size: 60, usual: 1 });
        expect(c.perUnit).toBe(0.5);
        expect(Math.round(c.perMonth * 100) / 100).toBe(15.2);
        expect(bottleCost({ cost: null, size: 60, usual: 1 })).toBeNull();
    });
    it('keeps expiry, cost and link through the tab', () => {
        const rows = [[...BOTTLE_COLUMNS], ['Blend', 'Zinc', 10, 'mg', 'Zinc', 'capsule', 1, 60, '2030-01-01', '', 'Zinc', '2031-03-31', 24.5, 'https://example.com/p']];
        expect(parseBottles(rows)[0]).toMatchObject({ expires: '2031-03-31', cost: 24.5, link: 'https://example.com/p' });
    });
});
describe('AI reading answers', () => {
    it('maps the answer onto the form, preferring your own names', async () => {
        const { aiToFill } = await import('../src/data/bottleAi');
        const f = aiToFill({
            name: 'Brand Zinc Complex', per: 'tablet', size: 90, expires: '2030-03-31', price: '$24.50',
            ingredients: [
                { ingredient: 'Total elemental zinc', amount: 20, unit: 'mg', counts_as: 'Zinc', part_of_total: false },
                { ingredient: 'Zinc gluconate', amount: 10, unit: 'mg', counts_as: 'Zinc', part_of_total: true },
                { ingredient: 'Ginger root', amount: 0, unit: 'mg', counts_as: 'Ginger', part_of_total: false },
                { ingredient: 'Vitamin C', amount: 100, unit: 'milligrams', counts_as: 'Vitamin C', part_of_total: false },
            ],
            unsure: ['Price is per pack', ' '],
        }, ['Zinc', 'Vit C']);
        expect(f.name).toBe('Brand Zinc Complex');
        expect(f.size).toBe(90);
        expect(f.cost).toBe(24.5);
        expect(f.expires).toBe('2030-03-31');
        expect(f.ings.map((g) => [g.countsAs, g.amount, g.unit, !!g.part])).toEqual([['Zinc', 20, 'mg', false], ['Zinc', 10, 'mg', true], ['Vitamin C', 100, 'mg', false]]);
        expect(f.unsure).toEqual(['Price is per pack']);
    });
    it('leaves unknown values empty', async () => {
        const { aiToFill } = await import('../src/data/bottleAi');
        const f = aiToFill({ name: '', per: 'capsule', size: 0, expires: 'Feb 2029', price: '', ingredients: [], unsure: [] });
        expect([f.size, f.cost, f.expires, f.ings.length]).toEqual([null, null, '', 0]);
    });
});
describe('bottles that count for several supplements', () => {
    const header = [...BOTTLE_COLUMNS];
    const [tri, single] = parseBottles([header,
        ['Tri tablet', 'Zinc', 10, 'mg', 'Zinc', 'tablet', 1, 90, '2030-01-01', '', 'Vitamin C; Zinc'],
        ['Tri tablet', 'Vitamin C', 250, 'mg', 'Vitamin C', 'tablet', 1, 90, '2030-01-01', '', 'Vitamin C; Zinc'],
        ['Tri tablet', 'Ginger', 50, 'mg', 'Ginger', 'tablet', 1, 90, '2030-01-01', '', 'Vitamin C; Zinc'],
        ['Zinc caps', 'Zinc', 25, 'mg', 'Zinc', 'capsule', 1, 60, '2029-12-01', '', 'Zinc'],
    ]);
    const t = (name, amount, bottle, slot = 'Morning') => ({ date: '2030-01-06', time: '08:00', name, amount, unit: 'mg', pills: 1, slot, vsPlan: '', source: 'App', note: '', bottle, row: 0 });
    it('reads and writes several "For" names, main one first', () => {
        expect(forNames(tri)).toEqual(['Vitamin C', 'Zinc']);
        expect(countsForSeveral(tri)).toBe(true);
        expect(bottleToRows(tri)[0][10]).toBe('Vitamin C; Zinc');
        expect(splitTake(tri, 1, () => '').map((p) => p.name)).toEqual(['Vitamin C', 'Zinc', 'Ginger']);
    });
    it('is offered under each supplement it counts for, its own bottle first', () => {
        expect(bottlesFor([tri, single], 'Zinc').map((b) => b.name)).toEqual(['Zinc caps', 'Tri tablet']);
        expect(bottlesFor([tri, single], 'Vitamin C').map((b) => b.name)).toEqual(['Tri tablet']);
        expect(bottlesFor([tri, single], 'Ginger')).toEqual([]);
    });
    it('ticking one bottle keeps the other bottle’s rows in that slot, and the amounts add up', () => {
        const log = [t('Zinc', 25, 'Zinc caps'), t('Vitamin C', 100, undefined)];
        const op = { kind: 'takes', date: '2030-01-06', slot: 'Morning', clear: ['Vitamin C'], bottles: ['Tri tablet'], takes: [t('Vitamin C', 250, 'Tri tablet'), t('Zinc', 10, 'Tri tablet'), t('Ginger', 50, 'Tri tablet')] };
        const after = withPendingSupps(log, [op]);
        expect(after.map((x) => [x.name, x.amount, x.bottle ?? ''])).toEqual([['Zinc', 25, 'Zinc caps'], ['Vitamin C', 250, 'Tri tablet'], ['Zinc', 10, 'Tri tablet'], ['Ginger', 50, 'Tri tablet']]);
        expect(after.filter(takesReplaced({ ...op, takes: [] })).map((x) => x.name)).toEqual(['Vitamin C', 'Zinc', 'Ginger']);
        const items = buildSuppItems({ plan: [], columns: [], list: [], log: after, days: [], today: '2030-01-06', bottles: [tri, single] })
            .map((i) => ({ ...i, status: 'taking', slots: ['am'], rule: { kind: 'daily' } }));
        const v = todayView(items, after, undefined, '2030-01-06');
        const zinc = v.slots.flatMap((s) => s.rows).find((r) => r.item.name === 'Zinc');
        expect([zinc.taken, zinc.amount, zinc.from]).toEqual([true, 35, ['Zinc caps', 'Tri tablet']]);
    });
});
describe('a bottle that counts as one combined supplement', () => {
    it('logs the units taken for the combined supplement, plus each ingredient', () => {
        const [b] = parseBottles([[...BOTTLE_COLUMNS],
            ['Salt tabs', 'Sodium from sodium chloride', 34.5, 'mg', 'Sodium', 'tablet', 1, 30, '2030-01-01', '', 'Electrolytes'],
            ['Salt tabs', 'Sodium from sodium bicarbonate', 103.5, 'mg', 'Sodium', 'tablet', 1, 30, '2030-01-01', '', 'Electrolytes'],
            ['Salt tabs', 'Potassium', 78, 'mg', 'Potassium', 'tablet', 1, 30, '2030-01-01', '', 'Electrolytes'],
        ]);
        expect(splitTake(b, 2, () => '')).toEqual([
            { name: 'Electrolytes', amount: 2, unit: 'tablet' },
            { name: 'Sodium', amount: 276, unit: 'mg' },
            { name: 'Potassium', amount: 156, unit: 'mg' },
        ]);
        expect(bottlesFor([b], 'Electrolytes')).toHaveLength(1);
    });
});
describe('Drive photo tags', () => {
    it('are short, stable and differ by side and bottle', async () => {
        const { photoTag } = await import('../src/google/drivePhotos');
        const a = await photoTag('zinc caps|2030-01-01', 'front');
        expect(a).toMatch(/^front\.[0-9a-f]{32}$/);
        expect(a.length + 'hdPhoto'.length).toBeLessThan(124);
        expect(await photoTag('zinc caps|2030-01-01', 'front')).toBe(a);
        expect(await photoTag('zinc caps|2030-01-01', 'label')).toBe(a.replace('front', 'label'));
        expect(await photoTag('zinc caps|2030-02-01', 'front')).not.toBe(a);
    });
});
