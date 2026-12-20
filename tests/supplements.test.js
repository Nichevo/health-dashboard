import { describe, expect, it } from 'vitest';
import { parsePlan } from '../src/data/food';
import { fmtAmount, parseDose, parsePill, parseSuppList, parseSuppLog, vsPlan } from '../src/data/supplements';
import { buildSuppItems, defaultStatus, defaultUsual, dueOn, parseRule, parseSlots, plannedDays, todayView } from '../src/calc/supplements';
import { withPendingSupps } from '../src/data/store';
// Made-up supplements and dates only.
const col = (name, index) => ({ index, letter: 'A', name, group: 'Vits', plan: '' });
const day = (date, supps) => ({ date, row: 1, f: {}, ex: {}, supps });
const take = (date, name, slot, amount, unit = 'mg') => ({ date, time: '08:00', name, amount, unit, pills: null, slot, vsPlan: '', source: 'App', note: '', row: 2 });
describe('Plan doses', () => {
    it('reads ranges, k, units and thousands', () => {
        expect(parseDose('250 – 500 mg')).toEqual({ lo: 250, hi: 500, unit: 'mg' });
        expect(parseDose('5g')).toEqual({ lo: 5, hi: 5, unit: 'g' });
        expect(parseDose('5k IU / 100mcg')).toEqual({ lo: 5000, hi: 5000, unit: 'IU' });
        expect(parseDose('10–50 Billion CFU')).toEqual({ lo: 10, hi: 50, unit: 'billion CFU' });
        expect(parseDose('1,000 – 1,500 mg (500 mg 2–3× a day)')).toEqual({ lo: 1000, hi: 1500, unit: 'mg' });
        expect(parseDose('1 Capsule (B-100/B-50)')).toEqual({ lo: 1, hi: 1, unit: 'capsule' });
        expect(parseDose('Pre-Workout')).toBeNull();
        expect(parseDose('')).toBeNull();
    });
    it('converts a pill into the dose unit', () => {
        expect(parsePill('500mg', 'g')).toBe(0.5);
        expect(parsePill('1000mg', 'mg')).toBe(1000);
    });
    it('checks an amount against the plan across mg and g', () => {
        const r = parseDose('200 – 400 mg');
        expect(vsPlan(1000, 'mg', r)).toBe('Above');
        expect(vsPlan(0.3, 'g', r)).toBe('Within');
        expect(vsPlan(100, 'mg', r)).toBe('Below');
        expect(vsPlan(1, 'capsule', r)).toBe('');
    });
    it('formats amounts', () => {
        expect(fmtAmount(5000, 'IU')).toBe('5,000 IU');
        expect(fmtAmount(1, 'tablet')).toBe('1 tablet');
        expect(fmtAmount(2, 'capsule')).toBe('2 capsules');
        expect(fmtAmount(0.5, 'g')).toBe('0.5 g');
    });
});
describe('Rules and slots', () => {
    it('reads frequency and cycle', () => {
        expect(parseRule('Daily')).toEqual({ kind: 'daily' });
        expect(parseRule('Daily', '5 days ON / 2 days OFF')).toEqual({ kind: 'weekdays' });
        expect(parseRule('Every 3', 'Daily')).toEqual({ kind: 'every', days: 3 });
        expect(parseRule('Monthly', 'Pulse: 2 days a month')).toEqual({ kind: 'monthly', times: 2 });
        expect(parseRule('Occasional')).toEqual({ kind: 'asNeeded' });
        expect(parseRule('Every 3', 'Use as needed')).toEqual({ kind: 'asNeeded' });
        expect(parseRule('')).toEqual({ kind: 'asNeeded' });
    });
    it('reads timing into slots', () => {
        expect(parseSlots('AM_With Food')).toEqual({ slots: ['am'], withFood: true });
        expect(parseSlots('AM/PM (Split)').slots).toEqual(['am', 'bed']);
        expect(parseSlots('When Fasting').slots).toEqual(['fasting']);
        expect(parseSlots('').slots).toEqual(['any']);
    });
});
describe('Due', () => {
    const base = { status: 'taking' };
    it('every 3 days counts from the last day taken', () => {
        const it3 = { ...base, rule: { kind: 'every', days: 3 }, takenDays: ['2030-01-01'] };
        expect(dueOn(it3, '2030-01-03')).toMatchObject({ state: 'later', next: '2030-01-04' });
        expect(dueOn(it3, '2030-01-04').state).toBe('due');
        expect(dueOn({ ...it3, takenDays: [] }, '2030-01-02').state).toBe('due');
    });
    it('5 on / 2 off is Monday to Friday', () => {
        const w = { ...base, rule: { kind: 'weekdays' }, takenDays: [] };
        expect(dueOn(w, '2030-01-04').state).toBe('due'); // a Friday
        expect(dueOn(w, '2030-01-05')).toMatchObject({ state: 'later', next: '2030-01-07' }); // Saturday -> Monday
    });
    it('a monthly 2-day pulse is due until two days are done that month', () => {
        const m = { ...base, rule: { kind: 'monthly', times: 2 }, takenDays: ['2030-03-01'] };
        expect(dueOn(m, '2030-03-02').state).toBe('due');
        expect(dueOn({ ...m, takenDays: ['2030-03-01', '2030-03-02'] }, '2030-03-10')).toMatchObject({ state: 'later', next: '2030-04-01' });
    });
    it('paused and as-needed items are never due', () => {
        expect(dueOn({ status: 'paused', rule: { kind: 'daily' }, takenDays: [] }, '2030-01-01').state).toBe('paused');
        expect(dueOn({ status: 'needed', rule: { kind: 'daily' }, takenDays: [] }, '2030-01-01').state).toBe('asNeeded');
    });
    it('counts planned days', () => {
        expect(plannedDays({ kind: 'daily' }, '2030-01-31', 30)).toBe(30);
        expect(plannedDays({ kind: 'every', days: 3 }, '2030-01-31', 30)).toBe(10);
        expect(plannedDays({ kind: 'asNeeded' }, '2030-01-31', 30)).toBeNull();
    });
});
describe('Starting status and usual amount', () => {
    const t = '2030-02-01';
    it('Taking is what was taken on 4+ of the last 30 days before the list exists', () => {
        expect(defaultStatus({ kind: 'daily' }, true, ['2030-01-20', '2030-01-21', '2030-01-22', '2030-01-23'], t, false)).toBe('taking');
        expect(defaultStatus({ kind: 'daily' }, true, ['2030-01-20', '2030-01-21'], t, false)).toBe('paused');
        expect(defaultStatus({ kind: 'every', days: 3 }, true, ['2030-01-20', '2030-01-25'], t, false)).toBe('taking');
        expect(defaultStatus({ kind: 'monthly', times: 2 }, true, ['2030-01-02'], t, false)).toBe('taking');
        expect(defaultStatus({ kind: 'asNeeded' }, false, ['2030-01-30'], t, false)).toBe('needed');
        expect(defaultStatus({ kind: 'asNeeded' }, false, [], t, false)).toBe('paused');
    });
    it('a new Plan row starts as Taking once the list exists', () => {
        expect(defaultStatus({ kind: 'daily' }, true, [], t, true)).toBe('taking');
    });
    it('usual is whole pills reaching the plan low end', () => {
        expect(defaultUsual({ lo: 5, hi: 5, unit: 'g' }, 'g', 0.5)).toBe(5);
        expect(defaultUsual({ lo: 200, hi: 400, unit: 'mg' }, 'mg', 1000)).toBe(1000);
        expect(defaultUsual({ lo: 500, hi: 500, unit: 'mg' }, 'mg', null)).toBe(500);
        expect(defaultUsual(null, 'tablet', null)).toBe(1);
    });
});
describe('Plan tab and app tabs', () => {
    const planRows = [
        ['', 'Sexual', 'Long Life', 'Stress', 'Fat Loss / Muscle', 'Frequency', 'Supplement', 'Frequency and Timing', 'Dose (mg)', 'Fat Source?', 'Pulsing/Cycle', 'Timing', 'Main Benefit', 'Signs of Trouble', 'My Dose per Pill', 'Food Alternative', 'Why it works', '', 'AAA', 'BBB'],
        ['', '', 'x', '', '', 'Daily', 'Alpha', '', '100 mg', '', 'Daily', 'Bed', 'Calm', 'Sleepy', '', 'Tea', '', 'Alpha', '', '!'],
        ['', '', '', '', 'x', 'Every 3', 'Beta', '', '200 – 400 mg', '', '', 'AM', '', '', '1000mg', '', '', 'Beta', '!', ''],
    ];
    it('reads pill, cycle, goals and the pair grid', () => {
        const plan = parsePlan(planRows);
        expect(plan[0]).toMatchObject({ name: 'Alpha', goals: ['Long Life'], trouble: 'Sleepy', food: 'Tea', pairs: { Beta: '!' } });
        expect(plan[1]).toMatchObject({ pill: '1000mg', goals: ['Fat Loss / Muscle'], pairs: { Alpha: '!' } });
    });
    it('builds items from plan, Tracking columns and the list, with log-only days', () => {
        const plan = parsePlan(planRows);
        const list = parseSuppList([
            ['Supplement', 'Status', 'Usual amount', 'Unit', 'Pill size', 'How often', 'Timing', 'Changed on', 'Note'],
            ['Beta', 'Paused', '500', 'mg', '1000', '', '', '2030-01-01', ''],
        ]);
        const log = parseSuppLog([
            ['Date', 'Time', 'Supplement', 'Amount', 'Unit', 'Pills', 'Slot', 'vs plan', 'Source', 'Note'],
            ['2030-01-10', '08:00', 'Gamma', '1', 'serve', '', 'Any time', '', 'App', ''],
            ['', '', '', '', '', '', '', '', '', ''],
        ]);
        expect(log).toHaveLength(1);
        const items = buildSuppItems({ plan, columns: [col('Alpha', 1), col('Gamma', 2)], list, log, days: [day('2030-01-09', { Alpha: true, Gamma: false })], today: '2030-01-10' });
        expect(items.map((i) => i.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
        expect(items[0]).toMatchObject({ status: 'taking', unit: 'mg', usual: 100, takenDays: ['2030-01-09'] });
        expect(items[1]).toMatchObject({ status: 'paused', usual: 500, pill: 1000 });
        expect(items[2]).toMatchObject({ status: 'needed', takenDays: ['2030-01-10'] });
    });
    it("today's view: taken, due, x-only, as needed and warnings", () => {
        const plan = parsePlan(planRows);
        const log = [take('2030-01-10', 'Beta', 'Morning', 1000)];
        const items = buildSuppItems({ plan, columns: [col('Alpha', 1)], list: [], log, days: [day('2030-01-10', { Alpha: true })], today: '2030-01-10' })
            .map((i) => ({ ...i, status: 'taking' }));
        const v = todayView(items, log, day('2030-01-10', { Alpha: true }), '2030-01-10');
        expect(v.due).toBe(2);
        expect(v.done).toBe(2);
        const alpha = v.slots.find((s) => s.slot === 'bed').rows[0];
        expect(alpha).toMatchObject({ taken: true, xOnly: true, amount: 100 });
        const beta = v.slots.find((s) => s.slot === 'am').rows[0];
        expect(beta).toMatchObject({ taken: true, xOnly: false, amount: 1000 });
        expect(v.warnings).toHaveLength(1);
    });
    it('an extra dose at another time of day gets its own row, and the usual one stays as it was', () => {
        const plan = parsePlan(planRows);
        const items = buildSuppItems({ plan, columns: [], list: [], log: [], days: [], today: '2030-01-10' }).map((i) => ({ ...i, status: 'taking' }));
        const both = todayView(items, [take('2030-01-10', 'Beta', 'Morning', 1000), take('2030-01-10', 'Beta', 'Lunch', 1000)], undefined, '2030-01-10');
        expect(both.slots.find((s) => s.slot === 'am').rows.find((r) => r.item.name === 'Beta')).toMatchObject({ taken: true });
        expect(both.slots.find((s) => s.slot === 'lunch').rows.find((r) => r.item.name === 'Beta')).toMatchObject({ taken: true, extra: true, amount: 1000 });
        // Only the extra one taken: the morning dose is still due.
        const onlyLunch = todayView(items, [take('2030-01-10', 'Beta', 'Lunch', 1000)], undefined, '2030-01-10');
        expect(onlyLunch.slots.find((s) => s.slot === 'am').rows.find((r) => r.item.name === 'Beta').taken).toBe(false);
        // A take with no time of day still belongs to a once-a-day supplement.
        const plain = todayView(items, [take('2030-01-10', 'Beta', '', 1000)], undefined, '2030-01-10');
        expect(plain.slots.find((s) => s.slot === 'am').rows.find((r) => r.item.name === 'Beta').taken).toBe(true);
    });
    it('queued ticks replace and remove log rows', () => {
        const log = [take('2030-01-10', 'Beta', 'Morning', 1000)];
        const t = { ...take('2030-01-10', 'Beta', 'Morning', 500) };
        const { row: _row, ...noRow } = t;
        expect(withPendingSupps(log, [{ kind: 'take', take: noRow }])).toMatchObject([{ amount: 500, row: 0 }]);
        expect(withPendingSupps(log, [{ kind: 'untake', date: '2030-01-10', name: 'beta', slot: '' }])).toEqual([]);
    });
});
describe('supplement taps show straight away', () => {
    it('applies status and amount changes to items before the sheet comes back', async () => {
        const { withSuppChanges } = await import('../src/data/store');
        const it = { name: 'Zinc', key: 'zinc', status: 'paused', usual: 10, unit: 'mg', pill: null };
        const [out] = withSuppChanges([it], [{ name: 'Zinc ', status: 'taking' }, { name: 'zinc', usual: 25 }]);
        expect(out.status).toBe('taking');
        expect(out.usual).toBe(25);
        const [twice] = withSuppChanges([{ ...it, slots: ['am'] }], [{ name: 'Zinc', timing: 'AM, Lunch' }]);
        expect(twice.slots).toEqual(['am', 'lunch']);
        expect(withSuppChanges([it], [])[0]).toBe(it);
    });
    it('sets a Tracking x on the day without touching other days', async () => {
        const { withXMarks } = await import('../src/data/store');
        const a = { date: '2030-01-01', supps: { Alpha: false } };
        const b = { date: '2030-01-02', supps: { Alpha: false } };
        const m = { days: [a, b], byDate: new Map([[a.date, a], [b.date, b]]) };
        const out = withXMarks(m, [{ date: '2030-01-02', column: 'Alpha', on: true }]);
        expect(out.byDate.get('2030-01-02').supps.Alpha).toBe(true);
        expect(out.days[1].supps.Alpha).toBe(true);
        expect(out.days[0]).toBe(a);
        expect(m.byDate.get('2030-01-02').supps.Alpha).toBe(false);
    });
});
