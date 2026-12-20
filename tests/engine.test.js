import { describe, expect, it } from 'vitest';
import { evaluate, matches } from '../src/calc/testEngine';
import { bpSummary, fastSummary, foodSummary, strengthFor } from '../src/calc/summary';
import { addDays } from '../src/data/dates';
// Made-up days. Alpha taken on even days; ketosis next morning is higher after Alpha.
const start = '2026-03-02';
function day(i) {
    const alpha = i % 2 === 0;
    return {
        date: addDays(start, i),
        row: i + 4,
        f: { weight: 100 - i * 0.05, ketosis: (i - 1) % 2 === 0 ? 4 + (i % 3) * 0.1 : 2 + (i % 3) * 0.1, calories: i % 5 === 0 ? 300 : 1700, carbs: 40, fastHours: i % 2 ? 18.5 : 16, fastStart: i % 2 ? '18:30' : '20:15', bpAmSys: 128, bpAmDia: 82, bpAmPulse: 60, bpPmSys: null, bpPmDia: null },
        ex: { pushups: { target: i === 0 ? 40 : null, actual: i === 20 ? 30 : null } },
        supps: { Alpha: alpha },
    };
}
const days = Array.from({ length: 30 }, (_, i) => day(i));
const byDate = new Map(days.map((d) => [d.date, d]));
describe('test engine', () => {
    it('applies rules', () => {
        expect(matches(days[0], 'supp:Alpha', 'marked', '')).toBe(true);
        expect(matches(days[1], 'field:fastHours', 'at_least', '18')).toBe(true);
        expect(matches(days[1], 'field:fastStart', 'before_time', '19:00')).toBe(true);
        expect(matches(days[2], 'field:fastStart', 'before_time', '19:00')).toBe(false);
        expect(matches(undefined, 'supp:Alpha', 'marked', '')).toBe(null);
    });
    it('reaches a clear verdict when the effect is strong', () => {
        const r = evaluate({ testSource: 'supp:Alpha', testRule: 'marked', testValue: '', outcome: 'ketosis_next', start, end: addDays(start, 28), daysEachSide: 7, better: '' }, byDate, '2026-12-31');
        expect(r.test.length).toBe(15);
        expect(r.comparison.length).toBe(14);
        expect(r.verdict).toBe('clear');
        expect(r.better).toBe('test');
        expect(r.running.length).toBeGreaterThan(5);
    });
    it('waits for the start date', () => {
        const r = evaluate({ testSource: 'supp:Alpha', testRule: 'marked', testValue: '', outcome: 'ketosis_next', start: '2027-01-01', daysEachSide: 7, better: '' }, byDate, '2026-12-31');
        expect(r.verdict).toBe('not_started');
    });
});
describe('summaries', () => {
    const today = addDays(start, 29);
    it('fasting', () => {
        const f = fastSummary(days, today);
        expect(f.count).toBe(7);
        expect(f.hitGoal).toBe(4); // odd days in the last 7 (23..29)
    });
    it('food counts only 500+ kcal days', () => {
        const s = foodSummary(days, today);
        expect(s.daysLogged).toBe(6); // day 25 is under 500
        expect(s.avgCarbs).toBe(40);
    });
    it('blood pressure', () => {
        const b = bpSummary(days, today);
        expect(b.sets).toBe(7);
        expect(b.sys).toBe(128);
        expect(b.aboveThreshold).toBe(false);
    });
    it('strength uses the latest target', () => {
        const [p] = strengthFor(days, addDays(start, 20), [{ key: 'pushups', label: 'Pushups', unit: 'reps' }]);
        expect(p).toMatchObject({ target: 40, actual: 30 });
    });
});
