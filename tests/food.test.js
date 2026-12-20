// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { groupOf, parseDrinks, parseFoodDaily, parsePlan, parsePortionFeed, parseScoreFeed } from '../src/data/food';
import { clock, containerByDay, difference, drinksByDay, eveningMin, fastHours, planPerDay, usualPortions } from '../src/calc/food';
import { matches, sourceOptions } from '../src/calc/testEngine';
const day = (date, f) => ({ date, row: 0, f, ex: {}, supps: {} });
describe('Food tabs', () => {
    it('reads daily totals and works out net carbs when the column is missing', () => {
        const rows = [
            ['Date', 'Entries', 'kcal', 'Carbs (g)', 'Fibre (g)', 'Protein (g)'],
            ['2030-01-02', 5, 1500, 30, 10, 100],
            ['2030-01-01', 4, 1200, 20, '', 90],
            ['', 1, 1, 1, 1, 1],
        ];
        const days = parseFoodDaily(rows);
        expect(days.map((d) => d.date)).toEqual(['2030-01-01', '2030-01-02']);
        expect(days[1].netCarbs).toBe(20);
        expect(days[0].netCarbs).toBe(20);
    });
    it('finds the score feed header under a title row', () => {
        const rows = [['Food points by day'], ['Date', 'Group', 'Hist', 'FODMAP', 'Entries'], ['2030-01-01', 'Cheese', 3, 1, 2]];
        expect(parseScoreFeed(rows)).toEqual([{ date: '2030-01-01', group: 'Cheese', hist: 3, fodmap: 1, entries: 2 }]);
    });
    it('reads portions and their patterns, skipping a pattern JavaScript cannot read', () => {
        const rows = [
            ['Date', 'Food', 'Entries', 'kcal', '', '', 'Pattern', 'Group'],
            ['2030-01-01', 'Vanilla Ice Cream', 1, 300, '', '', 'ice cream', 'Ice cream & desserts'],
            ['2030-01-01', 'Cream (pouring)', 2, 100, '', '', '^cream', 'Cream coffee'],
            ['', '', '', '', '', '', '(?<bad', 'Broken'],
        ];
        const { days, patterns } = parsePortionFeed(rows);
        expect(days).toHaveLength(2);
        expect(patterns).toHaveLength(2);
        expect(groupOf('vanilla ice cream', patterns)).toBe('Ice cream & desserts');
        expect(groupOf('carrots', patterns)).toBe('Other');
        const c = containerByDay(days, patterns).get('2030-01-01');
        expect(c.kcal).toBe(300); // cream coffee kept apart
        expect(c.cream).toBe(100);
        expect(c.wentBack).toBe(false); // only the cream had two entries
    });
    it('only gives a food a usual portion once it has five days', () => {
        const patterns = [{ re: /nuts/i, group: 'Nuts & nut butters' }];
        const p = (i, kcal) => ({ date: `2030-01-0${i}`, food: 'mixed nuts', entries: 1, kcal });
        expect(usualPortions([p(1, 100), p(2, 200), p(3, 300), p(4, 400)], patterns).size).toBe(0);
        expect(usualPortions([p(1, 100), p(2, 200), p(3, 300), p(4, 400), p(5, 900)], patterns).get('mixed nuts')).toBe(300);
    });
    it('adds up drinks by kind, with late drinks and the last coffee', () => {
        const rows = [
            ['Date', 'Time', 'Drink', 'Volume (ml)'],
            ['2030-01-01', '07:30', 'Coffee', 250],
            ['2030-01-01', '14:10', 'Coffee', 200],
            ['2030-01-01', '20:30', 'Water', 300],
            ['2030-01-01', '12:00', 'Juice', 100],
        ];
        const d = drinksByDay(parseDrinks(rows)).get('2030-01-01');
        expect(d.total).toBe(850);
        expect(d.coffee).toBe(450);
        expect(d.other).toBe(100);
        expect(d.after20).toBe(300);
        expect(d.lastCoffee).toBe('14:10');
    });
    it('finds the plan table wherever its header sits and stops at the first blank row', () => {
        const rows = [
            [],
            ['', '', '', '', '', 'Frequency', 'Supplement', 'Frequency and Timing', 'Dose (mg)', 'Fat Source?', 'Pulsing/Cycle', 'Timing', 'Main Benefit'],
            ['', '', '', '', '', 'Daily', 'Alpha', '', '100', '', '', 'Bed', 'Sleep'],
            ['', '', '', '', '', 'Every 3', 'Beta', '', '', '', '', 'AM', ''],
            [],
            ['', '', '', '', '', 'Daily', 'Not part of the plan'],
        ];
        const plan = parsePlan(rows);
        expect(plan.map((p) => p.name)).toEqual(['Alpha', 'Beta']);
        expect(plan[0]).toMatchObject({ frequency: 'Daily', timing: 'Bed', dose: '100', benefit: 'Sleep' });
        expect(planPerDay('Every 3')).toBeCloseTo(1 / 3);
        expect(planPerDay('Occasional')).toBeNull();
    });
});
describe('Food helpers', () => {
    it('reads fast length stored as hours or as a fraction of a day', () => {
        expect(fastHours(day('2030-01-01', { fastHours: 0.75 }))).toBe(18);
        expect(fastHours(day('2030-01-01', { fastHours: 16 }))).toBe(16);
        expect(fastHours(day('2030-01-01', { fastHours: null }))).toBeNull();
    });
    it('sorts evening times past midnight after late evening', () => {
        expect(eveningMin('00:30')).toBeGreaterThan(eveningMin('23:00'));
        expect(clock(eveningMin('21:15') + 12 * 60)).toBe('21:15');
    });
    it('only calls a difference clear with enough days', () => {
        expect(difference([1, 2, 3], [4, 5, 6]).read).toBe('few');
        expect(difference([10, 11, 10, 11, 10, 11], [1, 2, 1, 2, 1, 2]).read).toBe('clear');
        expect(difference([1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6]).read).toBe('none');
    });
    it('offers food and drink values as test sources', () => {
        const ids = sourceOptions([]).map((o) => o.id);
        expect(ids).toContain('field:food.netCarbs');
        expect(ids).toContain('field:drink.lastCoffee');
        const d = day('2030-01-01', { 'drink.lastCoffee': '15:30', 'food.bigDay': 1 });
        expect(matches(d, 'field:drink.lastCoffee', 'after_time', '14:00')).toBe(true);
        expect(matches(d, 'field:food.bigDay', 'marked', '')).toBe(true);
        expect(matches(day('2030-01-02', {}), 'field:food.bigDay', 'marked', '')).toBeNull(); // part-logged day
        expect(matches(day('2030-01-03', { 'food.bigDay': 0 }), 'field:food.bigDay', 'marked', '')).toBe(false);
    });
});
