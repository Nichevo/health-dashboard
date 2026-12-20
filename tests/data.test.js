import { describe, expect, it } from 'vitest';
import { addDays, isoToSerial, serialToIso, serialToTime, weekStart } from '../src/data/dates';
import { buildHeaderMap, columnLetter, findColumn, parseColumnRef } from '../src/data/headers';
import { parseSettings } from '../src/data/settings';
import { parseTracking, resolveColumns } from '../src/data/tracking';
import { planLogWrite, safeText } from '../src/data/write';
import { parseTests, testToRow } from '../src/data/tests';
import { HEADER_ROWS, dataRow } from './fixtures';
const settings = parseSettings([]);
describe('dates', () => {
    it('round-trips sheet serials', () => {
        expect(serialToIso(isoToSerial('2026-11-16'))).toBe('2026-11-16');
        expect(isoToSerial('1899-12-31')).toBe(1);
    });
    it('finds Monday', () => {
        expect(weekStart('2026-11-16')).toBe('2026-11-16'); // Monday
        expect(weekStart('2026-11-15')).toBe('2026-11-09'); // Sunday
    });
    it('formats times', () => expect(serialToTime(0.75)).toBe('18:00'));
    it('adds days across months', () => expect(addDays('2026-11-30', 1)).toBe('2026-12-01'));
});
describe('headers', () => {
    const map = buildHeaderMap(HEADER_ROWS);
    it('uses the row with Date in column A', () => expect(map.headerRowCount).toBe(3));
    it('carries group labels forward', () => {
        expect(findColumn(map, { group: 'Pushups', header: 'Actual' }).column?.index).toBe(3);
        expect(findColumn(map, { group: 'Plank (min)', header: 'Actual' }).column?.index).toBe(5);
    });
    it('flags duplicate headers without a group', () => {
        expect(findColumn(map, { header: 'Protein' }).ambiguous).toBe(true);
        expect(findColumn(map, { group: 'Measures', header: 'Protein' }).column?.index).toBe(11);
    });
    it('parses refs and letters', () => {
        expect(parseColumnRef('Food (Cal) › Fat')).toEqual({ group: 'Food (Cal)', header: 'Fat' });
        expect(columnLetter(0)).toBe('A');
        expect(columnLetter(26)).toBe('AA');
        expect(columnLetter(103)).toBe('CZ');
    });
});
describe('tracking', () => {
    const map = buildHeaderMap(HEADER_ROWS);
    const cols = resolveColumns(map, settings);
    const rows = [dataRow('2026-11-02', { kg: 100.2, push: 30, alpha: true, start: 0.75 }), ['note row'], dataRow('2026-11-01', { kg: 100.6 })];
    const days = parseTracking(rows, 4, cols);
    it('skips rows without a date and sorts by date', () => {
        expect(days.map((d) => d.date)).toEqual(['2026-11-01', '2026-11-02']);
        expect(days[1].row).toBe(4);
    });
    it('reads fields, exercises and supplements by header', () => {
        expect(days[1].f.weight).toBe(100.2);
        expect(days[1].f.protein).toBe(120); // the Food (Cal) protein, not Measures
        expect(days[1].f.fastStart).toBe('18:00');
        expect(days[1].ex.pushups).toEqual({ target: 40, actual: 30, kg: null });
        expect(days[1].supps).toEqual({ Alpha: true, Beta: false, Gamma: false });
    });
    it('reports columns it could not find', () => {
        expect(cols.problems.map((p) => p.key)).toContain('bpAmSys');
    });
    it('honours column overrides from Settings', () => {
        const s = parseSettings([['column.weight', 'Measures › Protein']]);
        const c = resolveColumns(map, s);
        expect(c.fields.weight?.index).toBe(11);
    });
});
describe('planLogWrite', () => {
    const map = buildHeaderMap(HEADER_ROWS);
    const cols = resolveColumns(map, settings);
    const [existing] = parseTracking([dataRow('2026-11-02', { kg: 100.2, alpha: true })], 4, cols);
    it('writes only changed, filled-in fields', () => {
        const plan = planLogWrite({ date: '2026-11-02', fields: { weight: '100.2', ketosis: '4', fastStart: '7:30' }, exercises: { pushups: '35' }, supps: { Alpha: true, Beta: true } }, cols, existing);
        expect(plan.cells.map((c) => [c.column.letter, c.value])).toEqual([
            ['J', 4],
            ['Q', '07:30'],
            ['D', 35],
            ['O', 'x'],
        ]);
    });
    it('never overwrites a formula', () => {
        const formulas = [];
        formulas[9] = '=AVERAGE(X1:X2)';
        const plan = planLogWrite({ date: '2026-11-02', fields: { ketosis: '4' }, exercises: {}, supps: {} }, cols, existing, formulas);
        expect(plan.cells).toEqual([]);
        expect(plan.skipped[0].reason).toMatch(/formula/);
    });
    it('rejects bad input and missing columns', () => {
        const plan = planLogWrite({ date: '2026-11-02', fields: { weight: 'abc', bpAmSys: '120' }, exercises: {}, supps: {} }, cols, existing);
        expect(plan.skipped.map((s) => s.reason)).toEqual(['not a number', 'column not found in the sheet']);
    });
    it('neutralises formula-like text', () => expect(safeText('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`));
});
describe('settings and tests tabs', () => {
    it('parses settings with defaults', () => {
        const s = parseSettings([['key', 'value'], ['height_m', '1.7'], ['journey_start', '5/01/2026'], ['steps_target', '']]);
        expect(s.heightM).toBe(1.7);
        expect(s.journeyStart).toBe('2026-01-05');
        expect(s.stepsTarget).toBe(8000);
    });
    it('round-trips a test row', () => {
        const t = { id: 't1', name: 'Sample', category: 'Fitness', kind: 'compare', status: 'Planned', round: 1, testSource: 'Alpha', testRule: 'marked', testValue: '', compare: 'all other days', outcome: 'sleep_score', readWhen: 'that_night', better: 'higher', start: '2026-12-01', end: '', daysEachSide: 7, notes: '', retestAfterDays: 0 };
        const [parsed] = parseTests([['id', 'name', 'category', 'kind', 'status', 'round', 'test_source', 'test_rule', 'test_value', 'compare', 'outcome', 'read_when', 'better', 'start', 'end', 'days_each_side', 'notes'], testToRow(t)]);
        expect(parsed).toMatchObject({ ...t, end: undefined, row: 2 });
    });
});
