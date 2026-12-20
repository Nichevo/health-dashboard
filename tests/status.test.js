// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { buildModel } from '../src/data/store';
import { parseRoadmap } from '../src/data/roadmap';
import { autoLevel, buildStatus, gaps, manualLevel } from '../src/calc/status';
import { HEADER_ROWS, dataRow } from './fixtures';
const START = '2030-01-01';
function model(opts = {}) {
    const rows = [];
    for (let i = 0; i < 10; i++) {
        const d = addDays(START, i);
        rows.push(dataRow(d, { kg: i >= 3 && i <= 5 ? undefined : 100 - i * 0.1, alpha: i === 9 }));
    }
    return buildModel({
        loadedAt: 0,
        header: HEADER_ROWS,
        tracking: [...HEADER_ROWS, ...rows],
        trackingFirstRow: 1,
        settingsRows: opts.settings ?? [],
        testsRows: [],
        roadmapRows: opts.roadmap,
        tabs: opts.tabs ?? ['Tracking', 'Settings', 'Tests'],
    });
}
describe('Status levels', () => {
    it('treats things you enter as due for two days, then behind', () => {
        expect(manualLevel(0, 1)).toBe('ok');
        expect(manualLevel(1, 1)).toBe('due');
        expect(manualLevel(2, 1)).toBe('due');
        expect(manualLevel(3, 1)).toBe('late');
        expect(manualLevel(30, 31)).toBe('ok');
        expect(manualLevel(null, 1)).toBe('late');
    });
    it('treats automatic feeds as fine or behind', () => {
        expect(autoLevel(1, 2)).toBe('ok');
        expect(autoLevel(2, 2)).toBe('late');
    });
    it('finds runs of two or more empty days', () => {
        const d = new Set([START, addDays(START, 1), addDays(START, 4), addDays(START, 5), addDays(START, 7)]);
        expect(gaps(d, START, addDays(START, 9))).toEqual([{ start: addDays(START, 2), end: addDays(START, 3), days: 2 }]);
    });
});
describe('Status page', () => {
    it('works out what needs updating from the last date in the sheet', () => {
        const st = buildStatus(model(), addDays(START, 10));
        const by = Object.fromEntries(st.updates.map((u) => [u.key, u]));
        expect(by.weight.level).toBe('due'); // last weigh-in yesterday, daily rhythm
        expect(by.ketosis.level).toBe('ok'); // every 2 days by default
        expect(by.measures.level).toBe('ok');
        expect(by.food.level).toBe('ok');
        expect(by.oura).toBeUndefined(); // no Oura tab, so nothing to track
        expect(by.supps.level).toBe('ok'); // marked yesterday, every 2 days by default
        expect(by.drinks).toBeUndefined(); // no My Water rows
        expect(st.toDo).toBe(1);
    });
    it('follows the rhythms set in Settings', () => {
        const st = buildStatus(model({ settings: [['due_weight_days', '3']] }), addDays(START, 10));
        expect(st.updates.find((u) => u.key === 'weight').level).toBe('ok');
    });
    it('lists empty settings, missing tabs and gaps in the data', () => {
        const st = buildStatus(model({ settings: [['height_m', '1.8']] }), addDays(START, 10));
        const keys = st.missing.map((m) => m.key);
        expect(keys).not.toContain('set-height');
        expect(keys).toContain('set-goal');
        expect(keys).toContain('set-baseline');
        expect(keys).toContain('tab-Roadmap');
        expect(keys).toContain('tab-History');
        const gap = st.missing.find((m) => m.key.startsWith('gap-weight'));
        expect(gap.value).toBe('3 days');
        expect(st.roadmapTab).toBe(false);
    });
    it('reads the Roadmap tab, sorted Next, Later, Idea, with Done kept apart', () => {
        const roadmap = [
            ['Status', 'Item', 'Area', 'Notes'],
            ['Idea', 'Item C', 'Tests', ''],
            ['Done', 'Item D', 'Phase 2', ''],
            ['Next', 'Item A', 'Phase 3', 'first'],
            ['later', 'Item B', '', ''],
            ['', '', '', ''],
        ];
        expect(parseRoadmap(roadmap).map((r) => r.item)).toEqual(['Item A', 'Item B', 'Item C', 'Item D']);
        const st = buildStatus(model({ roadmap, tabs: ['Tracking', 'Roadmap'] }), addDays(START, 10));
        expect(st.planned.map((p) => p.item)).toEqual(['Item A', 'Item B', 'Item C']);
        expect(st.done.map((p) => p.item)).toEqual(['Item D']);
        expect(st.roadmapTab).toBe(true);
    });
});
describe('Date settings', () => {
    it('reads a saved date cell back as yyyy-mm-dd for the date box', async () => {
        const { date } = await import('../src/data/settings');
        expect(date('47484')).toBe('2030-01-01');
        expect(date('2030-01-01')).toBe('2030-01-01');
        expect(date('1/02/2030')).toBe('2030-02-01');
        expect(date('')).toBeUndefined();
    });
});
