// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { leftOutDays, parseLifeEvents } from '../src/data/lifeEvents';
import { parseGlucose, pct } from '../src/data/glucose';
import { parseHistory } from '../src/data/oura';
import { fromHistory, nightSummary, nightWeeks } from '../src/calc/journeys';
import { compareDates, evaluate } from '../src/calc/testEngine';
import { answerFor } from '../src/calc/answers';
import { findIdeas } from '../src/calc/ideas';
import { headline, summaryWeek, weekSummary } from '../src/calc/week';
const START = '2030-01-07'; // a Monday
const day = (date, f, supps = {}) => ({ date, row: 0, f, ex: {}, supps });
const mapOf = (ds) => new Map(ds.map((d) => [d.date, d]));
describe('Life events', () => {
    const rows = [
        ['Kind', 'From', 'To', 'Note', 'Leave out of tests'],
        ['Sick', '2030-01-10', '2030-01-12', 'cold', ''],
        ['Holiday', '2030-01-20', '', '', ''],
        ['stressful', '2030-01-01', '2030-01-02', '', 'yes'],
    ];
    it('reads kinds, open-ended events and the default for leaving out', () => {
        const ev = parseLifeEvents(rows);
        expect(ev.map((e) => e.kind)).toEqual(['Holiday', 'Sick', 'Stressful']);
        expect(ev[0].to).toBeNull();
        expect(ev[0].leaveOut).toBe(false); // holidays stay in by default
        expect(ev[1].leaveOut).toBe(true); // sick is left out by default
        expect(ev[2].leaveOut).toBe(true); // the sheet said yes
    });
    it('lists the days left out of tests', () => {
        const out = leftOutDays(parseLifeEvents(rows), '2030-01-25');
        expect([...out.keys()].sort()).toEqual(['2030-01-01', '2030-01-02', '2030-01-10', '2030-01-11', '2030-01-12']);
    });
});
describe('Glucose tab', () => {
    it('reads percentages, meal rises and day types', () => {
        expect(pct('92.5%')).toBe(92.5);
        expect(pct(0.925)).toBeCloseTo(92.5);
        const [g] = parseGlucose([
            ['Date', 'Sensor', 'Day type', 'Average (mmol/L)', 'Highest (mmol/L)', 'Lowest (mmol/L)', 'In range 3.9–7.8', 'Lunch pre-meal', 'Lunch peak', 'Notes'],
            ['2030-01-08', '1', 'Full', 5.5, 8.0, 4.5, '95.0%', 5.0, 7.5, 'sample'],
        ]);
        expect(g.full).toBe(true);
        expect(g.inRange).toBe(95);
        expect(g.meals.Lunch?.rise).toBeCloseTo(2.5);
    });
});
describe('Past journeys: sleep and heart', () => {
    const rows = [
        ['Journey', 'Date', 'Weight (kg)', 'In bed (h)', 'Asleep (h)', 'Morning HR', 'BP sys', 'BP dia'],
        ...Array.from({ length: 21 }, (_, i) => ['2030', addDays(START, i), i === 0 ? 100 : '', 8, 7, 60 + (i % 3), '', '']),
    ];
    it('keeps waking HR apart from Oura lowest HR, and fills sleep from Oura only when the row has none', () => {
        const [j] = fromHistory(parseHistory(rows), () => ({ inBed: 9, asleep: 8, lowestHr: 50 }));
        expect(j.days[0].asleep).toBe(7);
        expect(j.days[0].lowestHr).toBeNull();
        expect(j.days[0].morningHr).toBe(60);
        const s = nightSummary(j.days);
        expect(s.asleep).toBe(7);
        expect(s.bpSys).toBeNull();
        expect(nightWeeks(j, 'asleep')).toHaveLength(3);
    });
});
describe('Short planned tests', () => {
    const base = { testSource: 'days:Milk coffee', testRule: 'on_dates', testValue: '2030-01-07, 2030-01-09', outcome: 'glucose_breakfast_rise', start: START, end: addDays(START, 3), daysEachSide: 2, better: '' };
    const ds = (rises) => mapOf(rises.map((r, i) => day(addDays(START, i), { 'glucose.breakfastRise': r })));
    it('leans when every test day is worse than every other day', () => {
        const r = evaluate(base, ds([2.0, 0.8, 2.2, 0.9]), addDays(START, 5));
        expect(r.small).toBe(true);
        expect(r.verdict).toBe('leaning');
        expect(r.better).toBe('comparison');
    });
    it('says either is fine when the days overlap', () => {
        expect(evaluate(base, ds([2.0, 0.8, 0.7, 2.1]), addDays(START, 5)).verdict).toBe('none');
    });
    it('limits only the comparison days to a date range', () => {
        expect(compareDates('from 2030-01-01 to 2030-01-05')).toEqual({ from: '2030-01-01', to: '2030-01-05' });
        const t = { ...base, testValue: '2030-01-10', outcome: 'glucose_high_same', start: '2030-01-01', end: '2030-01-10', daysEachSide: 1, compare: 'from 2030-01-01 to 2030-01-05' };
        const m = mapOf(Array.from({ length: 10 }, (_, i) => day(addDays('2030-01-01', i), { 'glucose.high': i === 9 ? 6 : 9 })));
        const r = evaluate(t, m, '2030-01-12');
        expect([r.test.length, r.comparison.length]).toEqual([1, 5]);
        const a = answerFor({ ...t, id: 'g', name: 'Sample', kind: 'compare', category: 'Glucose', status: '', round: 1, readWhen: '', notes: '', retestAfterDays: 0, row: 2 }, [], m, (s) => s, '2030-01-12');
        expect(a.tone).toBe('lean');
    });
});
describe('Test ideas', () => {
    it('finds a strong link and skips one already being tested', () => {
        const ds = [];
        for (let i = 0; i < 120; i++) {
            const on = i % 2 === 0;
            const wobble = ((i * 7) % 5) * 0.4;
            ds.push(day(addDays(START, i), { 'oura.sleepScore': 75 + wobble + (on ? 0 : 0) }, { Alpha: on }));
        }
        // Sleep the night after an Alpha day is better: that night is the next date's row.
        for (let i = 1; i < 120; i++)
            if (i % 2 === 1)
                ds[i].f['oura.sleepScore'] = ds[i].f['oura.sleepScore'] + 6;
        const src = [{ source: 'supp:Alpha', rule: 'marked', value: '', phrase: 'took Alpha', name: 'Alpha' }];
        const today = addDays(START, 121);
        const ideas = findIdeas(mapOf(ds), src, [], today);
        expect(ideas[0]?.outcome).toBe('sleep_score_night');
        expect(ideas[0]?.better).toBe(true);
        const tested = findIdeas(mapOf(ds), src, [{ testSource: 'supp:Alpha', outcome: 'sleep_score_night', kind: 'compare' }], today);
        expect(tested.find((x) => x.outcome === 'sleep_score_night')).toBeUndefined();
    });
});
describe('Weekly summary', () => {
    it('shows this week on a Sunday and last week otherwise', () => {
        expect(summaryWeek(addDays(START, 6))).toEqual({ from: START, to: addDays(START, 6) });
        expect(summaryWeek(addDays(START, 8))).toEqual({ from: START, to: addDays(START, 6) });
    });
    it('compares with the week before and picks one thing to work on', () => {
        const ds = [];
        for (let i = -7; i < 7; i++) {
            const d = addDays(START, i);
            const sat = i === 5 || i === 6;
            ds.push(day(d, { weight: 100 - (i + 7) * 0.1, 'oura.sleepHours': i < 0 ? 6.8 : 7.2, 'oura.walkMin': i >= 0 && i < 5 ? 50 : 10, 'food.netCarbs': i >= 0 && sat ? 80 : 30 }));
        }
        const w = weekSummary(ds, mapOf(ds), { from: START, to: addDays(START, 6) }, addDays(START, 7), { walkTargetMin: 45, stepsTarget: 8000, netCarbsLimit: 50 });
        expect(w.lines.find((l) => l.key === 'walk')?.value).toBe(5);
        expect(w.weightChange).toBeLessThan(0);
        expect(w.focus?.key).toBe('carbs');
        expect(headline(w)).toMatch(/^Down 0\.7 kg\. Sleep up 0\.4 h a night\./);
    });
});
