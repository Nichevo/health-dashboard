// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { buildModel, drinkBackfill, withPendingDrinks } from '../src/data/store';
import { balanceOf, caffeineLeft, caffeineOf, drinkRow, drinkRules, paceShare, parseAmounts, parseButtons, stdDrinksOf, sizesFor, suggestDrinks, groupOfDrink } from '../src/data/drinks';
import { parseDrinks } from '../src/data/food';
import { mergeDrinks, parseWaterExport } from '../src/data/drinkImport';
import { todayTodo } from '../src/calc/today';
import { drinkTrend } from '../src/calc/drinks';
import { drinksByDay } from '../src/calc/food';
import { habits, withDrinks } from '../src/calc/journeys';
import { HEADER_ROWS, dataRow } from './fixtures';
const START = '2020-01-01';
const rules = drinkRules({});
function model(drinkRows, settings = []) {
    const rows = [];
    for (let i = 0; i < 5; i++)
        rows.push(dataRow(addDays(START, i), { kg: 90 }));
    return buildModel({
        loadedAt: 0, header: HEADER_ROWS, tracking: [...HEADER_ROWS, ...rows], trackingFirstRow: 1,
        settingsRows: settings, testsRows: [], tabs: ['Tracking', 'Settings', 'Tests', 'My Water'], drinkRows,
    });
}
const OLD_HEAD = ['Date', 'Time', 'Drink', 'Volume (ml)', 'Water balance (ml)'];
describe('drink settings', () => {
    it('reads quick buttons, calling a big water a bottle', () => {
        expect(parseButtons('Water 300, Coffee 500, Water 750')).toEqual([
            { name: 'Water', ml: 300, label: 'Water' },
            { name: 'Coffee', ml: 500, label: 'Coffee' },
            { name: 'Water', ml: 750, label: 'Bottle' },
        ]);
        expect(parseButtons('').length).toBe(4);
    });
    it('reads per-drink amounts and lets Settings override the starting numbers', () => {
        expect(parseAmounts('Coffee 40, Decaf coffee 1.5')).toEqual(new Map([['coffee', 40], ['decaf coffee', 1.5]]));
        const r = drinkRules({ drink_caffeine: 'Coffee 25', drink_goal_l: '2.5', coffee_cutoff: '14:00' });
        expect(caffeineOf('Coffee', 500, r)).toBe(125);
        expect(caffeineOf('Tea', 300, r)).toBe(51); // default kept
        expect(r.goalMl).toBe(2500);
        expect(r.cutoff).toBe('14:00');
    });
});
describe('drink figures', () => {
    it('works out caffeine, standard drinks and water balance', () => {
        expect(caffeineOf('Coffee', 500, rules)).toBe(200);
        expect(caffeineOf('Water', 300, rules)).toBe(0);
        expect(stdDrinksOf('Wine', 150, rules)).toBe(1.5);
        expect(stdDrinksOf('Strong alcohol', 30, rules)).toBe(0.9);
        expect(stdDrinksOf('Coffee', 500, rules)).toBe(0);
        expect(balanceOf('Coffee', 500)).toBe(400);
        expect(balanceOf('Wine', 300)).toBe(-480);
        expect(drinkRow({ date: START, time: '08:00', name: 'Coffee', ml: 500 }, rules)).toEqual([START, '08:00', 'Coffee', 500, 400, 200, 0, 'App']);
    });
    it('halves caffeine every 5 hours', () => {
        expect(caffeineLeft([{ time: '08:00', caffeine: 200 }], 13 * 60)).toBe(100);
        expect(caffeineLeft([{ time: '08:00', caffeine: 200 }, { time: '23:00', caffeine: 100 }], 13 * 60)).toBe(100);
    });
    it('paces the goal evenly from 07:00 to 21:00', () => {
        expect(paceShare(7 * 60)).toBe(0);
        expect(paceShare(14 * 60)).toBe(0.5);
        expect(paceShare(23 * 60)).toBe(1);
    });
});
describe('the drinks tab', () => {
    const rows = [OLD_HEAD, [START, '08:00', 'Coffee', '500', '400'], [START, '09:00', 'Water', '300', '300'], [START, '20:00', 'Wine', '150', '-240']];
    it('fills caffeine and alcohol for imported rows from Settings', () => {
        const m = model(rows);
        const d = m.food.drinks;
        expect(d.map((x) => [x.name, x.caffeine, x.alcohol, x.row])).toEqual([['Coffee', 200, 0, 2], ['Water', 0, 0, 3], ['Wine', 0, 1.5, 4]]);
        const day = m.byDate.get(START);
        expect(day.f['drink.caffeineMg']).toBe(200);
        expect(day.f['drink.alcohol']).toBe(1.5);
        expect(day.f['drink.alcoholDay']).toBe(1);
        expect(day.f['drink.goal']).toBe(0);
    });
    it('writes the missing caffeine and alcohol once, with headers', () => {
        const w = drinkBackfill(model(rows));
        expect(w).toEqual([{ range: "'My Water'!F1:G4", values: [['Caffeine (mg)', 'Alcohol (std drinks)'], [200, 0], [0, 0], [0, 1.5]] }]);
        const full = [[...OLD_HEAD, 'Caffeine (mg)', 'Alcohol (std drinks)', 'Source'], [START, '08:00', 'Coffee', '500', '400', '180', '0', '']];
        expect(drinkBackfill(model(full))).toEqual([]);
        // A value typed in the sheet is kept, not worked out again.
        expect(parseDrinks(full)[0].caffeine).toBe(180);
    });
    it('shows queued drinks at once, and takes off just one matching row', () => {
        const m = model(rows);
        const add = { date: START, time: '10:00', name: 'Water', ml: 300 };
        let d = withPendingDrinks(m.food.drinks, [{ kind: 'add', drink: add }, { kind: 'add', drink: add }], rules);
        expect(d.filter((x) => x.time === '10:00').length).toBe(2);
        d = withPendingDrinks(m.food.drinks, [{ kind: 'add', drink: add }, { kind: 'add', drink: add }, { kind: 'remove', drink: add }], rules);
        expect(d.filter((x) => x.time === '10:00').length).toBe(1);
        d = withPendingDrinks(m.food.drinks, [{ kind: 'edit', old: { date: START, time: '08:00', name: 'Coffee', ml: 500 }, drink: { date: START, time: '08:30', name: 'Coffee', ml: 300 } }], rules);
        expect(d.filter((x) => x.name === 'Coffee').map((x) => [x.time, x.ml, x.caffeine])).toEqual([['08:30', 300, 120]]);
    });
    it('adds a Drinks row to To do, ticked once the goal is reached', () => {
        const today = addDays(START, 2);
        const m = model([OLD_HEAD, [today, '08:00', 'Water', '2000', '2000'], [today, '09:00', 'Coffee', '500', '400']], [['drink_goal_l', '2.5']]);
        const row = todayTodo(m, today, 10, 600).find((i) => i.key === 'drinks');
        expect(row.label).toBe('Drinks 2.5 L of 2.5 L');
        expect(row.done).toBe(true);
        expect(row.detail).toContain('caffeine 200 mg');
    });
});
describe('importing a water-app export', () => {
    const csv = '﻿"Drink","Volume (ml)","Water Balance Volume (ml)","Day","Time"\n'
        + '"Water","300","300","2020-01-02","09:00"\n'
        + '"Coffee","500","400","2020-01-01","08:00"\n'
        + '"Water","300","300","2020-01-02","09:00"\n'
        + '"Wine","150","-240","2019-12-31","20:00"\n';
    it('reads the export, and refuses other files', () => {
        const d = parseWaterExport(csv);
        expect(d.length).toBe(4);
        expect(d[1]).toEqual({ date: '2020-01-01', time: '08:00', name: 'Coffee', ml: 500, balance: 400 });
        expect(() => parseWaterExport('a,b\n1,2')).toThrow();
    });
    it('adds only drinks not there yet, keeps doubles the export has, and sorts by date', () => {
        const sheet = [OLD_HEAD, ['2020-01-01', '08:00', 'Coffee', '500', '400'], ['', '', '', '', ''], ['2020-01-02', '09:00', 'Water', '300', '300']];
        const m = mergeDrinks(sheet, parseWaterExport(csv), rules);
        expect(m.already).toBe(2);
        expect(m.added.map((x) => x.name)).toEqual(['Water', 'Wine']);
        expect(m.rows.map((r) => [r[0], r[1], r[2], r[5], r[6]])).toEqual([
            ['2019-12-31', '20:00', 'Wine', 0, 1.5],
            ['2020-01-01', '08:00', 'Coffee', '', ''],
            ['2020-01-02', '09:00', 'Water', '', ''],
            ['2020-01-02', '09:00', 'Water', 0, 0],
        ]);
        // Running it again adds nothing.
        expect(mergeDrinks([OLD_HEAD, ...m.rows], parseWaterExport(csv), rules).added).toEqual([]);
    });
});
describe('caffeine and alcohol over time', () => {
    const rows = [OLD_HEAD,
        [START, '08:00', 'Coffee', '500', '400'], [START, '20:00', 'Wine', '150', '-240'],
        [addDays(START, 1), '17:30', 'Coffee', '250', '200'],
        [addDays(START, 7), '08:00', 'Water', '300', '300']];
    it('works out caffeine still active at bedtime for each day', () => {
        const m = model(rows, [['caffeine_bedtime', '22:30']]);
        // 200 mg at 08:00 is 14.5 h before 22:30: about 27 mg left.
        expect(m.byDate.get(START).f['drink.caffeineBed']).toBe(27);
        expect(m.byDate.get(addDays(START, 1)).f['drink.caffeineBed']).toBe(50);
    });
    it('groups by day or week, counting only logged days', () => {
        const m = model(rows);
        const days = drinksByDay(m.food.drinks);
        const daily = drinkTrend(days, m.byDate, '', false);
        expect(daily.map((p) => [p.date, p.caffeine, p.alcohol, p.alcoholDays])).toEqual([[START, 200, 1.5, 1], [addDays(START, 1), 100, 0, 0], [addDays(START, 7), 0, 0, 0]]);
        const weekly = drinkTrend(days, m.byDate, '', true);
        expect(weekly[0]).toMatchObject({ days: 2, caffeine: 150, alcohol: 1.5, alcoholDays: 1 });
        expect(drinkTrend(days, m.byDate, addDays(START, 2), false).length).toBe(1);
    });
    it('adds drinks to journey summaries', () => {
        const m = model(rows);
        const j = withDrinks({ name: 'Now', start: START, current: true, days: [0, 1, 2].map((i) => ({ date: addDays(START, i), weight: null, calories: null, carbs: null, ketosis: null, fastHours: null })) }, drinksByDay(m.food.drinks));
        const h = habits(j.days);
        expect(h.caffeine).toBe(150);
        expect(h.drinksMl).toBe(450);
        expect(h.alcoholDays).toBeNull(); // under 7 logged days
    });
});
describe('Add a drink: sizes and suggestions', () => {
    const startMl = (n) => { const s = sizesFor(n); return s.sizes[s.start].ml; };
    it('offers sizes that suit the drink', () => {
        expect(startMl('Wine')).toBe(150);
        expect(startMl('Cider')).toBe(330);
        expect(startMl('Strong alcohol')).toBe(30);
        expect(startMl('Kombucha')).toBe(300);
    });
    it('suggests drinks as you type', () => {
        expect(suggestDrinks('wi', ['Water'])).toEqual(['Wine']);
        expect(suggestDrinks('be', [])[0]).toBe('Beer');
        expect(suggestDrinks('', [])).toEqual([]);
    });
    it("doesn't count ginger ale as alcohol", () => {
        expect(groupOfDrink('Ginger ale')).toBe('Other');
        expect(groupOfDrink('Gin and tonic')).toBe('Alcohol');
    });
});
