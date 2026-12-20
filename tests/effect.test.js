// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/data/dates';
import { acf, atLeast, inflation, noticeFor, shrink, sizeOf, sizeText, typicalSpread } from '../src/calc/effect';
import { doseCurve, findAll, groupChanges, mostGainBy, prepare, whatChanges } from '../src/calc/findings';
import { evaluate } from '../src/calc/testEngine';
import { evaluateAlert } from '../src/calc/testKinds';
const day = (date, f, supps = {}) => ({ date, row: 0, f, ex: {}, supps });
const mapOf = (ds) => new Map(ds.map((d) => [d.date, d]));
const TODAY = '2034-01-01';
const pill = { source: 'supp:Pill', rule: 'marked', value: '', phrase: 'took Pill', name: 'Pill' };
/** A repeatable pseudo-random sequence, so tests don't depend on luck. */
function rng(seed) {
    let s = seed;
    return () => {
        s = (s * 1103515245 + 12345) % 2147483648;
        return s / 2147483648;
    };
}
/** Roughly normal noise with mean 0 and sd 1. */
const gauss = (r) => r() + r() + r() + r() + r() + r() - 3;
function days(n, f) {
    return Array.from({ length: n }, (_, i) => f(i, addDays(TODAY, i - n)));
}
describe('Similar days count less', () => {
    it('measures how much a series echoes the days before', () => {
        const runs = Array.from({ length: 200 }, (_, i) => (Math.floor(i / 10) % 2 ? 1 : 0));
        const alt = Array.from({ length: 200 }, (_, i) => i % 2);
        expect(acf(runs)[0]).toBeGreaterThan(0.8);
        expect(acf(alt)[0]).toBeLessThan(-0.9);
    });
    it('widens the uncertainty for a habit done in runs against an outcome that drifts, not for one done at random', () => {
        const r = rng(7);
        let level = 0;
        const v = Array.from({ length: 600 }, () => { level = 0.8 * level + gauss(r); return level; });
        const runs = v.map((_, i) => Math.floor(i / 14) % 2 === 0);
        const alt = v.map((_, i) => i % 2 === 0);
        expect(inflation(runs, v)).toBeGreaterThan(3);
        expect(inflation(alt, v)).toBe(1);
    });
    it('turns a runs-of-days fluke from 99% into something much less sure', () => {
        // Pill taken in 3-week runs; sleep drifts slowly and has nothing to do with the pill.
        const r = rng(11);
        let level = 0;
        const ds = days(1000, (i, d) => {
            level = 0.95 * level + gauss(r) * 1.2;
            return day(d, { 'oura.sleepScore': 75 + level + gauss(r) }, { Pill: Math.floor(i / 21) % 2 === 0, Other: true });
        });
        const res = findAll(mapOf(ds), [pill], [], TODAY);
        const f = res.findings.find((x) => x.outcome === 'sleep_score_night' && x.kind === 'daily');
        if (f) {
            expect(f.group).not.toBe('confirmed');
            expect(f.worth).toBeLessThan((f.test + f.other) / 2);
        }
    });
    it('makes a block test (3 weeks on, 3 weeks off) count for less than days mixed at random', () => {
        const r = rng(3);
        let level = 0;
        const ds = days(200, (i, d) => {
            level = 0.85 * level + gauss(r);
            return day(d, { 'oura.sleepScore': 75 + level * 2 }, { Pill: Math.floor(i / 21) % 2 === 0 });
        });
        const t = { testSource: 'supp:Pill', testRule: 'marked', testValue: '', outcome: 'sleep_score_night', start: addDays(TODAY, -200), end: addDays(TODAY, -2), daysEachSide: 7, better: '' };
        const res = evaluate(t, mapOf(ds), TODAY);
        expect(res.inflation).toBeGreaterThan(1.5);
        expect(res.worth).toBeLessThan(res.test.length + res.comparison.length);
    });
});
describe('Size and the smallest change you would notice', () => {
    it('gives a likely range and how sure the gap is at least the noticeable amount', () => {
        const s = sizeOf(12, 5, 10);
        expect(s.lo).toBeLessThan(12);
        expect(s.hi).toBeGreaterThan(12);
        expect(s.sure).toBeGreaterThan(0.99);
        expect(s.pNotice).toBeGreaterThan(0.5);
        expect(s.pNotice).toBeLessThan(0.75);
        expect(atLeast({ gap: -12, se: 5 }, 10)).toBeCloseTo(s.pNotice, 5);
    });
    it('pulls a gap back toward zero by how big real gaps usually are', () => {
        expect(shrink(10, 5, 5).gap).toBeCloseTo(5, 5);
        expect(shrink(10, 5, null).gap).toBe(10);
        // Gaps that are all about the size chance gives: real ones are small.
        expect(typicalSpread(Array.from({ length: 50 }, (_, i) => ({ d: i % 2 ? 0.1 : -0.1, s: 0.1 })))).toBeLessThan(0.1);
    });
    it('reads the noticeable amount from Settings, in minutes for sleep time', () => {
        expect(noticeFor('sleep_hours_night', {})).toBeCloseTo(10 / 60, 5);
        expect(noticeFor('sleep_hours_night', { notice_sleep_hours_night: '20' })).toBeCloseTo(20 / 60, 5);
        expect(noticeFor('nothing_known', {}, 5)).toBe(1);
        expect(sizeText(0.25, 'h')).toBe('+15 min');
        expect(sizeText(-2.14, 'bpm')).toBe('−2.1 bpm');
    });
    it('calls a sure but tiny effect Real but small, and a big one Worth acting on', () => {
        const r = rng(5);
        // Pill on alternate days. Tiny: +0.3 sleep score (notice is 2). Big: +6.
        const make = (lift) => days(1200, (i, d) => day(d, { 'oura.sleepScore': 75 + gauss(r) * 0.6 + (i % 2 === 1 ? lift : 0) }, { Pill: i % 2 === 0, Other: true }));
        const tiny = findAll(mapOf(make(0.3)), [pill], [], TODAY).findings.find((x) => x.outcome === 'sleep_score_night');
        expect(tiny.sure).toBeGreaterThan(0.95);
        expect(tiny.group).toBe('small');
        const big = findAll(mapOf(make(6)), [pill], [], TODAY).findings.find((x) => x.outcome === 'sleep_score_night');
        expect(big.group).toBe('confirmed');
        expect(big.pNotice).toBeGreaterThan(0.8);
    });
});
describe('Moving to the new way of working it out', () => {
    it('rewrites every row once, keeping the old group and %, without news on Today', () => {
        const r = rng(9);
        const ds = days(1200, (i, d) => day(d, { 'oura.sleepScore': 75 + gauss(r) * 0.6 + (i % 2 === 1 ? 0.3 : 0) }, { Pill: i % 2 === 0, Other: true }));
        const found = findAll(mapOf(ds), [pill], [], TODAY).findings;
        const f = found.find((x) => x.outcome === 'sleep_score_night');
        const old = [
            { key: f.key, name: 'Pill → sleep score', group: 'confirmed', since: '2033-05-01', sure: 0.998, row: 2 },
            { key: 'supp:Gone|marked|>hrv_night', name: 'Gone → HRV', group: 'building', since: '2033-06-01', sure: 0.96, row: 3 },
        ];
        const recs = groupChanges(old, found, TODAY);
        const a = recs.find((x) => x.key === f.key);
        expect(a.group).toBe('small');
        expect(a.before).toBe('confirmed 0.998');
        expect(a.movedOn).toBe(TODAY);
        expect(a.since).toBe('2033-05-01');
        expect(a.method).toBe(2);
        const gone = recs.find((x) => x.key === 'supp:Gone|marked|>hrv_night');
        expect(gone.group).toBe('');
        expect(gone.before).toBe('building 0.96');
        // Once moved, the next run has nothing to say.
        const saved = recs.map((x, i) => ({ ...x, row: i + 2 }));
        expect(groupChanges(saved, found, TODAY).filter((x) => x.key === f.key)).toEqual([]);
    });
});
describe('What changes one measure', () => {
    it('folds habits done on mostly the same days into the strongest', () => {
        const r = rng(21);
        const walk45 = { source: 'field:oura.walkMin', rule: 'at_least', value: '45', phrase: 'walked 45 min', name: 'Walk 45 min+' };
        const steps = { source: 'field:oura.steps', rule: 'at_least', value: '8000', phrase: 'walked 8,000 steps', name: 'Steps 8,000+' };
        const ds = days(900, (i, d) => {
            const walked = i % 3 !== 0;
            return day(d, { 'oura.walkMin': walked ? 60 : 10, 'oura.steps': walked ? 9500 : 4000, 'oura.sleepHours': 7 + (walked ? 0.4 : 0) + gauss(r) * 0.2 }, { Other: true });
        });
        const res = findAll(mapOf(ds), [walk45, steps], [], TODAY);
        const p = prepare(mapOf(ds), TODAY);
        const rows = whatChanges(p, res.findings, 'sleep_hours_night');
        expect(rows.length).toBe(1);
        expect(rows[0].same.length).toBe(1);
    });
    it('shows where most of the gain from an amount is reached', () => {
        const r = rng(33);
        const walk = { source: 'field:oura.walkMin', rule: 'at_least', value: '45', phrase: 'walked', name: 'Walk 45 min+' };
        const ds = days(900, (i, d) => {
            const m = (i * 13) % 90;
            return day(d, { 'oura.walkMin': m, 'oura.sleepScore': 75 + Math.min(m, 45) / 10 + gauss(r) * 0.5 });
        });
        const bins = doseCurve(prepare(mapOf(ds), TODAY), walk, 'sleep_score_night');
        expect(bins.length).toBeGreaterThanOrEqual(4);
        const most = mostGainBy(bins, 'higher');
        expect(most.from).toBeLessThan(70);
        expect(most.from).toBeGreaterThan(20);
    });
});
describe('Early warnings and the usual swings', () => {
    it('says Maybe, not Rising, when a move past the limit is within the usual swings', () => {
        const today = '2031-03-01';
        const r = rng(2);
        const ds = Array.from({ length: 56 }, (_, i) => day(addDays(today, -56 + i), { 'oura.lowestHr': 52 + (i >= 28 ? 1.6 : 0) + gauss(r) * 6 }));
        const a = evaluateAlert({ testSource: 'field:oura.lowestHr', testValue: '1.5', better: 'lower' }, mapOf(ds), today);
        if (a.change != null && a.change >= 1.5)
            expect(a.state).toBe('maybe');
    });
});
