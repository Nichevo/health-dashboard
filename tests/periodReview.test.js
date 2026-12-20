// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { monthEnd, nextPeriod, periodOf, periodReview, prevPeriod } from '../src/calc/periodReview';
const day = (date, f) => ({ date, f, ex: {}, supps: {} });
const modelOf = (days, extra = {}) => ({ days, byDate: new Map(days.map((d) => [d.date, d])), findings: [], settings: { goals: 'sleep', sleepGoalHours: 7 }, ...extra });
describe('periods', () => {
    it('steps months, quarters and years', () => {
        expect(prevPeriod(periodOf('month', '2030-01-15')).key).toBe('2029-12');
        expect(nextPeriod(periodOf('month', '2030-12-01')).key).toBe('2031-01');
        expect(monthEnd('2030-02')).toBe('2030-02-28');
        const q = periodOf('quarter', '2030-11-05');
        expect(q).toMatchObject({ key: '2030-Q4', from: '2030-10-01', to: '2030-12-31', title: 'Oct – Dec 2030' });
        expect(prevPeriod(q).key).toBe('2030-Q3');
        expect(nextPeriod(q).key).toBe('2031-Q1');
        expect(periodOf('year', '2030-06-01')).toMatchObject({ key: '2030', from: '2030-01-01', to: '2030-12-31' });
    });
});
describe('month in review', () => {
    it('compares with the month before', () => {
        const days = Array.from({ length: 61 }, (_, i) => {
            const date = addDays('2030-03-01', i);
            const april = date >= '2030-04-01';
            return day(date, { weight: 90 - i * 0.05, 'oura.sleepHours': april ? 7.5 : 6.8, 'oura.hrv': 40, 'oura.sleepScore': 75 + (i % 7) });
        });
        const r = periodReview(modelOf(days), periodOf('month', '2030-04-01'), '2030-05-10');
        expect(r.title).toBe('April 2030');
        expect(r.lines.find((l) => l.key === 'oura.sleepHours')).toMatchObject({ tone: 'good' });
        expect(r.lines.find((l) => l.key === 'oura.sleepHours').text).toContain('rose to 7.5 h');
        expect(r.lines.find((l) => l.key === 'oura.hrv').text).toContain('steady');
        expect(r.lines.find((l) => l.key === 'weight').text).toMatch(/Weight trend down/);
        expect(r.headline).toMatch(/^Weight down .* kg, sleep up/);
    });
});
describe('quarter and year', () => {
    const days = Array.from({ length: 730 }, (_, i) => {
        const date = addDays('2029-01-01', i);
        const late = date >= '2030-01-01';
        return day(date, { weight: 100 - i * 0.02, 'oura.sleepHours': late ? 7.4 : 6.6, 'oura.steps': 8000 + (Number(date.slice(5, 7)) === 3 ? 2000 : 0), 'oura.sleepScore': 70 + Number(date.slice(5, 7)) });
    });
    it('quarter: against the quarter before, with month bars and goal weeks', () => {
        const r = periodReview(modelOf(days, { lifeEvents: [{ kind: 'Travel', from: '2030-02-10', to: '2030-02-14', note: '', leaveOut: false, row: 2 }] }), periodOf('quarter', '2030-02-01'), '2031-01-01');
        expect(r.prev.key).toBe('2029-Q4');
        expect(r.lines.find((l) => l.key === 'oura.sleepHours').text).toContain('the quarter before');
        expect(r.bars[0].bars.map((b) => b.label)).toEqual(['Jan', 'Feb', 'Mar']);
        expect(r.bars[0].bars.find((b) => b.best).label).toBe('Mar');
        expect(r.goals[0]).toMatch(/^Sleep: on track \d+ of \d+ weeks$/);
        expect(r.happened.join(' ')).toContain('travel, Feb');
    });
    it('year: best and weakest months, and past journeys in the same year', () => {
        const history = [
            { journey: '2017', date: '2017-01-01', weight: 110, steps: 6000 },
            { journey: '2017', date: '2017-03-01', weight: 104, steps: 7000 },
        ];
        const r = periodReview(modelOf(days, { history }), periodOf('year', '2030-05-01'), '2031-01-01');
        expect(r.lines.find((l) => l.key === 'oura.steps').text).toContain('best in March');
        expect(r.bars[0].label).toMatch(/Weight trend/);
        expect(r.bars[0].bars).toHaveLength(12);
        expect(r.past[0]).toMatch(/^2030: weight down/);
        expect(r.past[1]).toBe('2017: weight down 6.0 kg over 60 days, steps averaged 6,500.');
    });
});
import { defaultPeriod, readyReview } from '../src/calc/periodReview';
import { parseReviews, reviewToRow } from '../src/data/reviews';
describe('which review to show', () => {
    it('opens on the period just gone in its first week', () => {
        expect(defaultPeriod('month', '2030-05-03').key).toBe('2030-04');
        expect(defaultPeriod('month', '2030-05-20').key).toBe('2030-05');
        expect(defaultPeriod('year', '2030-01-05').key).toBe('2029');
        expect(readyReview('2030-01-04')).toEqual({ kind: 'year', title: '2029 year' });
        expect(readyReview('2030-04-02')).toEqual({ kind: 'quarter', title: 'Jan – Mar 2030 quarter' });
        expect(readyReview('2030-05-07')).toEqual({ kind: 'month', title: 'April' });
        expect(readyReview('2030-05-08')).toBeNull();
    });
    it('keeps weekly and longer notes apart in the Reviews tab', () => {
        const rows = [
            ['Week', 'Saved', 'Goals on track', 'Got in the way', 'Focus', 'Note', 'Period'],
            ['2030-04-01', 'x', '2 of 3', 'Work', 'Walk more', ''],
            ['2030-04-01', 'x', '', '', 'Sleep by 11', '', 'month'],
        ];
        const r = parseReviews(rows);
        expect(r.map((x) => x.period)).toEqual(['', 'month']);
        expect(reviewToRow(r[1])).toEqual(['2030-04-01', 'x', '', '', 'Sleep by 11', '', 'month']);
    });
});
