import { describe, expect, it } from 'vitest';
import { serialFrom } from '../src/data/fasts';
import { bedToLights, openBed, parseSleepTimes, sleepToRow, tapWakeDate } from '../src/data/sleepTimes';
import { bedToLightsByEvening, biteBuckets, biteToBed, buildNights, clockWindow, dayHabits, spans, upToFood } from '../src/calc/day';
import { withPendingSleep } from '../src/data/store';
import { parseOuraDaily } from '../src/data/oura';
// All values here are made up.
const at = (d, t) => serialFrom(d, t);
const fast = (s, e, extra = {}) => ({
    start: at(...s), end: e ? at(...e) : null, target: null, brokeWith: '', note: '', source: 'Tracking', check: '', leaveOut: false, row: 2, ...extra,
});
const tap = (bed, up) => ({ bed: bed ? at(...bed) : null, up: up ? at(...up) : null, source: 'App', note: '', row: 2 });
const oura = (date, bed, up, extra = {}) => {
    const [d] = parseOuraDaily([['Date', 'Bedtime start', 'Bedtime end'], [date, bed, up]]);
    return { ...d, ...extra };
};
describe('Sleep times tab', () => {
    it('reads bed and up, and a wake-up on its own', () => {
        const t = parseSleepTimes([
            ['Bed', 'Up', 'Hours', 'Source', 'Note'],
            ['2026-11-16 22:45', '2026-11-17 06:00', 7.25, 'App', ''],
            ['', '18/11/2026 06:10', '', 'App', ''],
        ]);
        expect(t).toHaveLength(2);
        expect(tapWakeDate(t[0])).toBe('2026-11-17');
        expect(tapWakeDate(t[1])).toBe('2026-11-18');
        expect(sleepToRow(t[0]).slice(0, 3)).toEqual(['2026-11-16 22:45', '2026-11-17 06:00', 7.25]);
    });
    it('keeps a bed tap open for 16 h, then lets it go', () => {
        const t = [tap(['2026-11-16', '22:45'], null)];
        expect(openBed(t, at('2026-11-17', '06:00'))).not.toBeNull();
        expect(openBed(t, at('2026-11-17', '15:00'))).toBeNull();
    });
    it('applies queued taps', () => {
        const bed = at('2026-11-16', '22:45');
        const out = withPendingSleep([], [{ kind: 'bed', at: bed }, { kind: 'up', bed, at: at('2026-11-17', '06:00') }]);
        expect(out).toHaveLength(1);
        expect(out[0].up).toBeCloseTo(at('2026-11-17', '06:00'), 8);
    });
});
describe('nights', () => {
    it('uses Oura when it has synced and keeps your taps beside it', () => {
        const n = buildNights([oura('2026-11-17', '2026-11-16 22:59:28', '2026-11-17 05:53:28')], [tap(['2026-11-16', '22:45'], ['2026-11-17', '06:00']), tap(['2026-11-17', '23:10'], null)]);
        expect(n).toHaveLength(2);
        expect(n[0]).toMatchObject({ wake: '2026-11-17', from: 'Oura' });
        expect(n[0].bed).toBeCloseTo(at('2026-11-16', '22:59'), 8);
        expect(n[0].tap?.bed).toBeCloseTo(at('2026-11-16', '22:45'), 8);
        expect(n[1]).toMatchObject({ wake: '2026-11-18', from: 'You' });
    });
});
describe('day clock spans', () => {
    const fasts = [
        fast(['2026-11-15', '19:00'], ['2026-11-16', '13:00']),
        fast(['2026-11-16', '19:15'], null, { target: 18 }),
    ];
    const nights = buildNights([oura('2026-11-17', '2026-11-16 23:00', '2026-11-17 06:00')], []);
    const now = at('2026-11-17', '10:00');
    it('shows eating between fasts, the running fast, the rest to target and sleep', () => {
        const w = { from: clockWindow(now).from, to: at('2026-11-17', '14:00') };
        const s = spans(fasts, nights, w.from, w.to, now, 18);
        const kinds = s.map((x) => x.kind).sort();
        expect(kinds).toEqual(['bed', 'eat', 'fast', 'fast', 'sleep', 'target']);
        const target = s.find((x) => x.kind === 'target');
        expect(target.b).toBeCloseTo(at('2026-11-17', '13:15'), 8);
        const eat = s.find((x) => x.kind === 'eat');
        expect(eat.a).toBeGreaterThanOrEqual(w.from);
        expect(clockWindow(now).to).toBe(now);
    });
    it("doesn't call a long gap in the data an eating window", () => {
        const s = spans([fast(['2026-11-10', '19:00'], ['2026-11-11', '13:00']), fast(['2026-11-16', '19:00'], null)], [], at('2026-11-10', '00:00'), now, now, 18);
        expect(s.filter((x) => x.kind === 'eat')).toHaveLength(0);
    });
    it('works out last bite to bed and up to first food', () => {
        const done = [fast(['2026-11-15', '19:00'], ['2026-11-16', '13:00']), fast(['2026-11-16', '19:15'], ['2026-11-17', '12:30'])];
        const ns = buildNights([oura('2026-11-17', '2026-11-16 23:00', '2026-11-17 06:00')], []);
        expect(biteToBed(done, ns, now).get('2026-11-16')).toBe(3.75);
        expect(upToFood(done, ns).get('2026-11-17')).toBe(6.5);
        const h = dayHabits(done, ns, '2026-11-17', now);
        expect(h.lastBite).toBe('19:08');
        expect(h.bed).toBe('23:00');
    });
    it('groups nights by last bite to bed', () => {
        const o = oura('2026-11-17', '2026-11-16 23:00', '2026-11-17 06:00', { sleepScore: 80, lowestHr: 55 });
        const b = biteBuckets(new Map([['2026-11-16', 3.75]]), new Map([['2026-11-17', o]]), '2026-01-01');
        expect(b.map((x) => x.nights)).toEqual([0, 1, 0]);
        expect(b[1]).toMatchObject({ sleep: 80, lowestHr: 55 });
    });
});
describe('Going to bed, then lights out', () => {
    it('keeps Lights out in its own column at the end and reads it back', () => {
        const t = { bed: at('2026-11-20', '22:10'), up: null, lights: at('2026-11-20', '22:45'), source: 'App', note: '' };
        const row = sleepToRow(t);
        expect(row).toHaveLength(6);
        expect(row[5]).toBe('2026-11-20 22:45');
        const [back] = parseSleepTimes([['Bed', 'Up', 'Hours', 'Source', 'Note', 'Lights out'], row]);
        expect(back.lights).toBeCloseTo(t.lights, 6);
        expect(bedToLights(back)).toBe(35);
        // Older tabs without the column still read.
        expect(parseSleepTimes([['Bed', 'Up', 'Hours', 'Source', 'Note'], row.slice(0, 5)])[0].lights).toBeUndefined();
    });
    it('a lights-out tap joins the open bed tap, or counts as bed on its own', () => {
        const bed = at('2026-11-20', '22:10');
        const joined = withPendingSleep([], [{ kind: 'bed', at: bed }, { kind: 'lights', bed, at: at('2026-11-20', '22:40') }]);
        expect(joined).toHaveLength(1);
        expect(joined[0].lights).toBeCloseTo(at('2026-11-20', '22:40'), 6);
        const alone = withPendingSleep([], [{ kind: 'lights', bed: null, at: at('2026-11-20', '23:00') }]);
        expect(alone[0].bed).toBeCloseTo(alone[0].lights, 6);
    });
    it('a tapped night counts as asleep from lights out', () => {
        const t = { ...tap(['2026-11-20', '22:00'], ['2026-11-21', '06:00']), lights: at('2026-11-20', '23:00') };
        const nights = buildNights([], [t]);
        const ps = spans([], nights, at('2026-11-20', '12:00'), at('2026-11-21', '12:00'), at('2026-11-21', '12:00'), 16);
        const sleep = ps.find((p) => p.kind === 'sleep');
        expect(sleep.a).toBeCloseTo(at('2026-11-20', '23:00'), 6);
        expect(ps.find((p) => p.kind === 'bed').a).toBeCloseTo(at('2026-11-20', '22:00'), 6);
        expect(bedToLightsByEvening(nights).get('2026-11-20')).toBe(60);
    });
});
