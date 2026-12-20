// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays, isoToSerial } from '../src/data/dates';
import { buildModel } from '../src/data/store';
import { dayView } from '../src/calc/dayView';
import { HEADER_ROWS, dataRow } from './fixtures';
const START = '2020-01-01';
const DAY = addDays(START, 2);
function model() {
    const rows = [];
    for (let i = 0; i < 5; i++)
        rows.push(dataRow(addDays(START, i), { kg: 90 + i / 10 }));
    return buildModel({
        loadedAt: 0, header: HEADER_ROWS, tracking: [...HEADER_ROWS, ...rows], trackingFirstRow: 1,
        settingsRows: [], testsRows: [], tabs: ['Tracking', 'Settings', 'Tests', 'My Water'],
        drinkRows: [['Date', 'Time', 'Drink', 'Volume (ml)'], [DAY, '08:30', 'Coffee', 250], [DAY, '', 'Water', 500]],
    });
}
describe('one-day view', () => {
    it('puts timed drinks on the strip and lists untimed ones', () => {
        const v = dayView(model(), DAY, isoToSerial(DAY) + 3);
        const drinks = v.lanes.find((l) => l.key === 'drinks');
        expect(drinks.marks).toHaveLength(1);
        expect(drinks.marks[0].h).toBeCloseTo(8.5);
        expect(drinks.marks[0].kind).toBe('caffeine');
        expect(drinks.untimed).toEqual(['Water 500 ml']);
        expect(v.hasData).toBe(true);
    });
    it('shows the day\'s weight and no normal chip without Oura history', () => {
        const v = dayView(model(), DAY, isoToSerial(DAY) + 3);
        const w = v.groups.find((g) => g.title === 'Body').rows.find((r) => r.label === 'Weight');
        expect(w.text).toBe('90.2 kg');
        expect(v.groups[0].rows[0].where).toBeUndefined();
    });
    it('says when nothing is recorded', () => {
        expect(dayView(model(), '2030-01-01', isoToSerial('2030-01-01')).hasData).toBe(false);
    });
});
