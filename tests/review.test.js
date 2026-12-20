import { describe, expect, it } from 'vitest';
import { buildExercise } from '../src/calc/exerciseModel';
import { levelConfigs } from '../src/calc/exercises';
import { canChange, findingImportance } from '../src/calc/importance';
import { habitOn } from '../src/calc/findings';
import { markCarefulSupps } from '../src/data/store';
// Made-up values only.
describe('importance of findings', () => {
    const s = { goals: 'weight, walking, sleep' };
    it('is high when worth acting on, about a goal or main measure, and something you can change', () => {
        expect(findingImportance('supp:Magnesium|marked|>sleep_score_night', 'confirmed', undefined, s).level).toBe('high');
        // Can't change the weekday.
        expect(findingImportance('dow:weekend|marked|>sleep_score_night', 'confirmed', undefined, s).level).toBe('medium');
        // A side measure.
        expect(findingImportance('supp:Magnesium|marked|>check_cravings_next', 'confirmed', undefined, s).level).toBe('medium');
        expect(findingImportance('supp:Magnesium|marked|>sleep_score_night', 'building', undefined, s).level).toBe('medium');
        expect(findingImportance('supp:Magnesium|marked|>sleep_score_night', 'small', undefined, s).level).toBe('low');
        // Life events can't be changed.
        expect(findingImportance('event:Travel|marked|~event>sleep_score_night', 'confirmed', undefined, s).level).toBe('medium');
    });
    it('your own say wins', () => {
        expect(findingImportance('supp:Magnesium|marked|>sleep_score_night', 'confirmed', 'low', s)).toMatchObject({ level: 'low', own: true });
        expect(findingImportance('dow:weekend|marked|>check_mood_next', 'small', 'mine', s)).toMatchObject({ level: 'high', own: true });
    });
    it('knows what you can change', () => {
        expect(canChange('field:oura.steps')).toBe(true);
        expect(canChange('field:oura.sleepScore')).toBe(false);
        expect(canChange('tag.travel')).toBe(false);
        expect(canChange('ex:squats')).toBe(true);
    });
});
describe('supplements logged carefully from a date', () => {
    const day = (date, supps) => ({ date, row: 1, f: {}, ex: {}, supps });
    it('reads a blank before the date as unknown, a tick as taken, and a blank after as not taken', () => {
        const days = [day('2026-11-10', { Magnesium: false, Creatine: true }), day('2026-11-11', { Magnesium: true, Creatine: true }), day('2026-11-20', { Magnesium: false, Creatine: true })];
        markCarefulSupps(days, '2026-11-19');
        expect(habitOn(days[0], 'supp:Magnesium', 'marked', '')).toBeNull();
        expect(habitOn(days[1], 'supp:Magnesium', 'marked', '')).toBe(true);
        expect(habitOn(days[2], 'supp:Magnesium', 'marked', '')).toBe(false);
    });
});
describe('weights on any move', () => {
    it('lets any move list weights, and a weight-only log row sets the kg for that day', () => {
        expect(levelConfigs({ 'ex.squats.weights': '8, 12' }).find((c) => c.key === 'squats').weights).toEqual([8, 12]);
        const ex = buildExercise({
            days: [{ date: '2026-11-20', row: 5, f: {}, supps: {}, ex: { squats: { target: 15, actual: 15, kg: null } } }],
            oura: [], raw: { 'ex.squats.weights': '8, 12' }, strengthGoodDays: 3, rows: [], today: '2026-11-21',
            log: [{ date: '2026-11-20', exercise: 'squats', amount: 0, kg: 12, row: 2 }],
        });
        expect(ex.amounts.get('squats').get('2026-11-20')).toEqual({ v: 15, kg: 12 });
    });
});
