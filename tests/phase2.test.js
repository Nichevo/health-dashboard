// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays, isoToSerial } from '../src/data/dates';
import { parseHistory, parseOuraDaily, parseWorkouts } from '../src/data/oura';
import { parseDateList, parseSettings } from '../src/data/settings';
import { activityDays, compare, eveningWalkDays, ketoCurves, ketoTable, sleepByWeekday, sleepHours, walkMinutesByDay, walkSleep } from '../src/calc/oura';
import { bpPage, parseBpPlan, planLabel, plannedOn, overLabel } from '../src/calc/bp';
import { atDay, baseline, byDay, fromHistory, fromTracking, habits } from '../src/calc/journeys';
const START = '2030-01-01'; // a Tuesday
/** Oura Daily rows with shuffled columns and a mix of date formats. */
function ouraRows(n) {
    const header = ['Steps', 'Date', 'Sleep score', 'Lowest HR', 'Total sleep (min)', 'In bed (min)', 'Avg HRV', 'Night', 'Bedtime start', 'Dozes', 'Daytime HR avg', 'Latency (min)'];
    const rows = [header];
    for (let i = 0; i < n; i++) {
        const d = addDays(START, i);
        rows.push([
            5000 + i * 100,
            i % 2 ? d : isoToSerial(d), // ISO text or a date serial
            70 + (i % 10),
            60 - Math.min(i, 20) * 0.2,
            420,
            480,
            40 + (i % 5),
            i === 3 ? 'short' : 'ok',
            `${d} 22:${String(10 + (i % 40)).padStart(2, '0')}:00`,
            i % 4 === 0 ? 1 : 0,
            80 - Math.min(i, 20) * 0.1,
            10,
        ]);
    }
    return rows;
}
describe('Oura tabs', () => {
    it('reads columns by header name, whatever their order, and both date formats', () => {
        const days = parseOuraDaily(ouraRows(10));
        expect(days).toHaveLength(10);
        expect(days[0].date).toBe(START);
        expect(days[1].date).toBe(addDays(START, 1));
        expect(days[2].steps).toBe(5200);
        expect(days[0].bedtime).toBe('22:10');
        expect(days[3].nightOk).toBe(false);
        expect(sleepHours(days[3])).toBeNull(); // nights not marked ok don't count
        expect(sleepHours(days[0])).toBe(7);
    });
    it('adds up walking minutes per day and spots evening walks', () => {
        const w = parseWorkouts([
            ['Date', 'Activity', 'Start', 'Duration (min)'],
            [START, 'walking', `${START} 07:30:00`, 20],
            [START, 'walking', `${START} 18:05:00`, 30],
            [START, 'cycling', `${START} 12:00:00`, 60],
            [addDays(START, 1), 'walking', `${addDays(START, 1)} 08:00:00`, 15],
        ]);
        const m = walkMinutesByDay(w);
        expect(m.get(START)).toBe(50);
        expect(m.get(addDays(START, 1))).toBe(15);
        expect([...eveningWalkDays(w)]).toEqual([START]);
    });
    it('grades each day against the walking, steps and strength targets', () => {
        const oura = new Map(parseOuraDaily(ouraRows(3)).map((d) => [d.date, d]));
        const walks = new Map([[START, 50], [addDays(START, 1), 10]]);
        const track = new Map([
            [START, { date: START, row: 5, f: {}, supps: {}, ex: { pushups: { target: 15, actual: 15 }, squats: { target: 15, actual: 15 } } }],
            [addDays(START, 1), { date: addDays(START, 1), row: 6, f: {}, supps: {}, ex: { pushups: { target: 15, actual: 5 }, squats: { target: 15, actual: null } } }],
        ]);
        const days = activityDays(oura, walks, track, START, addDays(START, 2), { walkMin: 45, steps: 5100 });
        expect(days.map((d) => d.walk)).toEqual(['hit', 'part', 'miss']);
        expect(days.map((d) => d.stepsHit)).toEqual(['part', 'hit', 'hit']); // some steps but under target = part
        expect(days.map((d) => d.strength)).toEqual(['hit', 'part', 'none']);
    });
    it('compares the last 7 days with the 7 before and with a baseline', () => {
        const days = parseOuraDaily(ouraRows(30));
        const c = compare(days, (d) => d.steps, addDays(START, 29), { start: START, end: addDays(START, 6) });
        expect(c.n).toBe(7);
        expect(c.now).toBeCloseTo(5000 + 26 * 100);
        expect(c.prev).toBeCloseTo(5000 + 19 * 100);
        expect(c.base).toBeCloseTo(5000 + 3 * 100);
    });
    it('marks the two shortest nights of the week', () => {
        const rows = sleepByWeekday(parseOuraDaily(ouraRows(28)), START);
        expect(rows.filter((r) => r.short)).toHaveLength(2);
    });
    it('measures heart rate after a keto start against its own 28 days before', () => {
        const days = parseOuraDaily(ouraRows(80));
        const start = addDays(START, 30);
        const [curve] = ketoCurves(days, [start], (d) => d.lowestHr, addDays(START, 79));
        expect(curve.before).not.toBeNull();
        expect(curve.points[0].x).toBe(-28); // data starts 30 days before, so day -28 already has 3 readings
        const [row] = ketoTable(days, [start], addDays(START, 79));
        expect(row.daysIn).toBe(49);
        expect(row.overnightChange).toBeLessThanOrEqual(0);
    });
    it('compares walking with the following night', () => {
        const days = parseOuraDaily(ouraRows(10));
        const by = new Map(days.map((d) => [d.date, d]));
        const rows = walkSleep(by, new Map([[START, 60]]), new Set([START]), START, addDays(START, 7));
        expect(rows[0]).toMatchObject({ label: 'Evening walk', days: 1 });
        expect(rows[1].days).toBe(7);
    });
});
describe('Blood pressure page', () => {
    const day = (date, am, pm) => ({
        date,
        row: 1,
        ex: {},
        supps: {},
        f: { bpAmSys: am?.[0] ?? null, bpAmDia: am?.[1] ?? null, bpAmPulse: 60, bpPmSys: pm?.[0] ?? null, bpPmDia: pm?.[1] ?? null, bpPmPulse: null },
    });
    const limits = { sys: 135, dia: 85 };
    it('says which number is over the limit', () => {
        const p = bpPage([day(START, [120, 86]), day(addDays(START, 1), [118, 86], [125, 84])], addDays(START, 1), { limits, morningsPerWeek: 3 });
        expect(p.last7.sets).toBe(3);
        expect(overLabel(p.last7)).toBe('Bottom number');
        expect(p.latest?.when).toBe('evening');
    });
    it('tracks the mornings-a-week schedule', () => {
        // START is a Tuesday; the week began on Monday 31 Dec.
        const days = [day(START, [120, 80])];
        expect(bpPage(days, START, { limits, morningsPerWeek: 3 }).schedule).toMatchObject({ mornings: 1, target: 3, dueToday: false, plan: '3 mornings a week' });
        expect(bpPage(days, addDays(START, 1), { limits, morningsPerWeek: 3 }).schedule.dueToday).toBe(true);
        expect(bpPage(days, addDays(START, 1), { limits, morningsPerWeek: 1 }).schedule.dueToday).toBe(false);
    });
    it('follows a schedule of Sundays plus the first full week of each month', () => {
        const plan = parseBpPlan('Sunday; first full week of the month');
        expect(plan).toEqual({ weekdays: [6], firstWeek: true, perWeek: null });
        expect(planLabel(plan)).toBe('Suns, plus every morning in the first full week of each month');
        // November 2026: Sunday 1st is in a week that started in October, so the first full week is Mon 2 to Sun 8.
        expect(plannedOn(plan, '2026-11-01')).toBe(true); // a Sunday
        expect(plannedOn(plan, '2026-11-02')).toBe(true);
        expect(plannedOn(plan, '2026-11-08')).toBe(true);
        expect(plannedOn(plan, '2026-11-09')).toBe(false);
        expect(plannedOn(plan, '2026-11-21')).toBe(false); // a Saturday
        expect(plannedOn(plan, '2026-11-22')).toBe(true); // a Sunday
        const sch = bpPage([], '2026-11-21', { limits, morningsPerWeek: 3, schedule: 'Sunday; first full week of the month' }).schedule;
        expect(sch).toMatchObject({ dueToday: false, target: 1, nextDue: '2026-11-22' });
        // Monday 7 Dec 2026 starts December's first full week.
        expect(bpPage([], '2026-12-09', { limits, morningsPerWeek: 3, schedule: 'Sunday; first full week of the month' }).schedule).toMatchObject({ dueToday: true, target: 7 });
        // "month" isn't read as Monday.
        expect(parseBpPlan('first full week of the month').weekdays).toEqual([]);
        expect(parseBpPlan('3 a week')).toEqual({ weekdays: [], firstWeek: false, perWeek: 3 });
    });
    it('keeps a baseline period apart from the weeks', () => {
        const p = bpPage([day(START, [130, 80]), day(addDays(START, 1), [140, 90])], addDays(START, 9), { limits, morningsPerWeek: 3, baselineStart: START, baselineEnd: addDays(START, 1) });
        expect(p.baseline).toMatchObject({ sys: 135, dia: 85, sets: 2 });
        expect(overLabel(p.baseline)).toBe('Both numbers');
    });
});
describe('Journeys', () => {
    const hist = parseHistory([
        ['Journey', 'Date', 'Weight (kg)', 'Calories', 'Carbs', 'Ketosis', 'Fast hours'],
        ...Array.from({ length: 30 }, (_, i) => ['Trial A', addDays('2025-03-01', i), 110 - i * 0.2, 1500, 30, 3, 16]),
        ...Array.from({ length: 20 }, (_, i) => ['Trial B', addDays('2020-03-01', i * 2), 100 - i * 0.1, '', '', '', '']),
    ]);
    it('groups history rows into journeys, newest first', () => {
        const js = fromHistory(hist);
        expect(js.map((j) => j.name)).toEqual(['Trial A', 'Trial B']);
        expect(js[0].start).toBe('2025-03-01');
    });
    it('measures change from the first days and at the same day', () => {
        const [a] = fromHistory(hist);
        expect(baseline(a)).toBeCloseTo(109.8); // days 0–2: 110, 109.8, 109.6
        expect(atDay(a, 10)).toBeCloseTo(108 - 109.8);
        expect(byDay(a, 5)).toHaveLength(6);
    });
    it('summarises habits and weekly change', () => {
        const [a] = fromHistory(hist);
        const h = habits(a.days);
        expect(h.carbs).toBe(30);
        expect(h.medianFast).toBe(16);
        expect(h.weeklyChange).toBeCloseTo(-1.4, 1);
    });
    it('builds the current journey from Tracking and skips weight typos', () => {
        const days = [
            { date: START, row: 1, ex: {}, supps: {}, f: { weight: 100 } },
            { date: addDays(START, 1), row: 2, ex: {}, supps: {}, f: { weight: 1000 } },
            { date: addDays(START, 2), row: 3, ex: {}, supps: {}, f: { weight: 99 } },
        ];
        const j = fromTracking(days, START);
        expect(j.days[1].weight).toBeNull();
        expect(baseline(j)).toBe(99.5);
    });
});
describe('Phase 2 settings', () => {
    it('reads keto starts in either date format, oldest first, with the latest restart', () => {
        expect(parseDateList('6/10/2030, 2029-03-01;bad')).toEqual(['2029-03-01', '2030-10-06']);
        const s = parseSettings([
            ['key', 'value'],
            ['keto_starts', '1/03/2029'],
            ['keto_restart', '2030-01-01'],
            ['bp_limit_sys', '130'],
            ['tab.history', 'Old journeys'],
        ]);
        expect(s.ketoStarts).toEqual(['2029-03-01', '2030-01-01']);
        expect(s.bpLimitSys).toBe(130);
        expect(s.bpLimitDia).toBe(85);
        expect(s.tabs.history).toBe('Old journeys');
        expect(s.tabs.ouraDaily).toBe('Oura Daily');
    });
});
describe('Oura values in tests', () => {
    it('joins Oura onto each day so tests can use sleep, steps and walking', async () => {
        const { buildModel } = await import('../src/data/store');
        const { OUTCOMES, matches } = await import('../src/calc/testEngine');
        const { HEADER_ROWS, dataRow } = await import('./fixtures');
        const model = buildModel({
            loadedAt: 0,
            header: HEADER_ROWS,
            tracking: [...HEADER_ROWS, dataRow(START, { kg: 100 }), dataRow(addDays(START, 1), { kg: 99.8 })],
            trackingFirstRow: 1,
            settingsRows: [],
            testsRows: [],
            ouraDailyRows: ouraRows(2),
            ouraWorkoutRows: [['Date', 'Activity', 'Start', 'Duration (min)'], [START, 'walking', `${START} 18:00:00`, 50]],
            tabs: [],
        });
        const day0 = model.byDate.get(START);
        expect(day0.f['oura.walkMin']).toBe(50);
        expect(matches(day0, 'field:oura.walkMin', 'at_least', '45')).toBe(true);
        expect(matches(day0, 'field:oura.eveningWalk', 'marked', '')).toBe(true);
        expect(matches(model.byDate.get(addDays(START, 1)), 'field:oura.eveningWalk', 'marked', '')).toBe(false);
        const sleepNight = OUTCOMES.find((o) => o.id === 'sleep_score_night');
        expect(sleepNight.value(model.byDate, START)).toBe(71); // the night ending on day 1
    });
});
