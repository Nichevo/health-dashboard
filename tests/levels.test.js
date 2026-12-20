import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { levelConfigs, parseWeights } from '../src/calc/exercises';
import { levelState, startLevel, stepUp } from '../src/calc/levels';
import { parseLevels, levelToRow } from '../src/data/exercise';
import { buildExercise, gapMoves, muscleDays } from '../src/calc/exerciseModel';
// All values here are made up.
const cfg = (key, raw = {}) => levelConfigs(raw).find((c) => c.key === key);
const MON = '2026-10-05'; // a Monday
/** Logs `v` on the first `n` days of each week, for `weeks` weeks from `from`. */
function weeksOf(from, weeks, n, v, kg = null, into = new Map()) {
    for (let w = 0; w < weeks; w++)
        for (let i = 0; i < n; i++)
            into.set(addDays(from, w * 7 + i), { v, kg });
    return into;
}
const row = (date, exercise, level, why = 'Start', kg = null) => ({ date, exercise, level, unit: 'reps', kg, why, row: 2 });
describe('starting level', () => {
    it('rounds a typical day down to the step, within min and max', () => {
        expect(startLevel([7, 9, 12], { step: 5, min: 5, max: 50 })).toBe(5);
        expect(startLevel([11, 12, 13], { step: 5, min: 5, max: 50 })).toBe(10);
        expect(startLevel([], { step: 5, min: 5, max: 50 })).toBe(5);
        expect(startLevel([0.6, 0.8], { step: 0.25, min: 0.5, max: 3 })).toBe(0.5);
        expect(startLevel([9300, 9800, 8700], { step: 500, min: 3000, max: 12000 })).toBe(9000);
    });
    it('starts from the last 4 weeks when the tab has nothing, and asks to write it', () => {
        const days = weeksOf(MON, 4, 2, 12);
        const s = levelState(cfg('squats'), days, [], addDays(MON, 28));
        expect(s.level).toBe(10);
        expect(s.changes).toEqual([{ date: addDays(MON, 28), exercise: 'squats', level: 10, unit: 'reps', kg: null, why: 'Start' }]);
    });
});
describe('stepping', () => {
    it('steps up after 3 good weeks in a row', () => {
        const days = weeksOf(MON, 3, 3, 10);
        const s = levelState(cfg('squats'), days, [row(MON, 'squats', 10)], addDays(MON, 22));
        expect(s.level).toBe(15);
        expect(s.why).toBe('Step up');
        expect(s.changes.map((c) => [c.date, c.level])).toEqual([[addDays(MON, 21), 15]]);
        expect(s.weeks.map((w) => w.result)).toEqual(['good', 'good', 'good']);
    });
    it('a short week starts the count again', () => {
        const days = weeksOf(MON, 2, 3, 10);
        weeksOf(addDays(MON, 14), 1, 2, 10, null, days); // only 2 days
        weeksOf(addDays(MON, 21), 2, 3, 10, null, days);
        const s = levelState(cfg('squats'), days, [row(MON, 'squats', 10)], addDays(MON, 36));
        expect(s.level).toBe(10);
        expect(s.good).toBe(2);
    });
    it('eases back after 3 short weeks, not below the lowest level', () => {
        const days = weeksOf(MON, 3, 1, 12);
        const s = levelState(cfg('squats'), days, [row(MON, 'squats', 20)], addDays(MON, 22));
        expect(s.level).toBe(15);
        expect(s.why).toBe('Ease back');
        // Close (2 of 3 days) never eases back.
        const close = levelState(cfg('squats'), weeksOf(MON, 3, 2, 25), [row(MON, 'squats', 20)], addDays(MON, 22));
        expect(close.level).toBe(20);
        const low = levelState(cfg('squats'), days, [row(MON, 'squats', 5)], addDays(MON, 22));
        expect(low.level).toBe(5);
    });
    it('restarts lower after a 2-week break', () => {
        const days = weeksOf(addDays(MON, 14), 1, 2, 6);
        const s = levelState(cfg('squats'), days, [row(MON, 'squats', 20)], addDays(MON, 22));
        expect(s.level).toBe(5);
        expect(s.why).toBe('Restart');
    });
    it('stops at the max', () => {
        const days = weeksOf(MON, 3, 3, 50);
        const s = levelState(cfg('squats', { 'ex.squats.max': '30' }), days, [row(MON, 'squats', 30)], addDays(MON, 22));
        expect(s.level).toBe(30);
        expect(s.atMax).toBe(true);
        expect(s.changes).toEqual([]);
    });
    it('a hand-set row is the new starting point', () => {
        const days = weeksOf(MON, 3, 3, 10);
        const rows = [row(MON, 'squats', 10), row(addDays(MON, 21), 'squats', 10, 'Set by hand')];
        const s = levelState(cfg('squats'), days, rows, addDays(MON, 22));
        expect(s.level).toBe(10);
        expect(s.changes).toEqual([]);
    });
});
describe('weights', () => {
    const db = (raw = {}) => cfg('dumbbells', { 'ex.dumbbells.weights': '12, 17', 'ex.dumbbells.reset': '8', ...raw });
    it('reads weight lists', () => {
        expect(parseWeights('17, 12kg; 12')).toEqual([12, 17]);
    });
    it('moves to the next weight past the max reps and resets the reps', () => {
        expect(stepUp(db(), 13, 12)).toEqual({ level: 15, kg: 12, why: 'Step up' });
        expect(stepUp(db(), 15, 12)).toEqual({ level: 8, kg: 17, why: 'Heavier' });
        expect(stepUp(db(), 15, 17)).toBeNull();
    });
    it('days at a lighter weight do not count', () => {
        const days = weeksOf(MON, 2, 3, 10, 12);
        const s = levelState(db(), days, [row(MON, 'dumbbells', 8, 'Heavier', 17)], addDays(MON, 15));
        expect(s.level).toBe(8);
        expect(s.weeks.every((w) => w.result === 'short')).toBe(true);
    });
});
describe('walking and steps', () => {
    it('needs 5 days a week', () => {
        const days = weeksOf(MON, 3, 5, 45);
        const s = levelState(cfg('walk'), days, [row(MON, 'walk', 40)], addDays(MON, 22));
        expect(s.level).toBe(45);
        const four = levelState(cfg('walk'), weeksOf(MON, 3, 4, 45), [row(MON, 'walk', 40)], addDays(MON, 22));
        expect(four.level).toBe(40);
    });
});
describe('Exercise levels tab', () => {
    it('round-trips rows and keeps the latest per date last', () => {
        const rows = parseLevels([['Date', 'Exercise', 'Level', 'Unit', 'Weight (kg)', 'Why'], levelToRow(row(MON, 'squats', 10)), ['5/10/2026', 'Squats', '15', 'reps', '', 'Set by hand']]);
        expect(rows.map((r) => [r.date, r.exercise, r.level, r.why])).toEqual([[MON, 'squats', 10, 'Start'], [MON, 'squats', 15, 'Set by hand']]);
    });
});
describe('muscle map', () => {
    it('counts days per muscle and suggests moves for the gaps', () => {
        const ex = buildExercise({
            days: [{ date: MON, row: 5, f: {}, supps: {}, ex: { pushups: { target: 5, actual: 10, kg: null } } }],
            oura: [], raw: {}, strengthGoodDays: 3, rows: [], log: [], today: addDays(MON, 1),
        });
        const worked = muscleDays(ex, MON, addDays(MON, 1));
        expect(worked.get('chest')).toBe(1);
        expect(worked.get('lats')).toBeUndefined();
        const gaps = gapMoves(ex, worked);
        expect(gaps[0].covers.length).toBeGreaterThan(1);
        expect(gaps.some((g) => g.key === 'rows' && g.covers.includes('lats'))).toBe(true);
    });
});
