import { describe, expect, it } from 'vitest';
import { fastToRow, fromSerial, isShortFast, lastCounted, lastEnded, markShort, parseFasts, runningFast, serialFrom, sheetDateTime, toDateTime, toSerial, trackingCells } from '../src/data/fasts';
import { dailyFastHours, fastMarkers, fastStreak, hm, usualEndAfter, usualFast } from '../src/calc/fasts';
import { trackingFastRepairs, withPendingFasts } from '../src/data/store';
import { fastHours } from '../src/calc/food';
import { addDays } from '../src/data/dates';
// All values here are made up.
const at = (d, t) => serialFrom(d, t);
const fast = (s, e, extra = {}) => ({
    start: at(...s), end: e ? at(...e) : null, target: null, brokeWith: '', note: '', source: 'Tracking', check: '', leaveOut: false, row: 2, ...extra,
});
describe('fast times', () => {
    it('round-trips local dates through sheet serials', () => {
        const d = new Date(2026, 10, 17, 7, 50, 0);
        expect(fromSerial(toSerial(d)).getTime()).toBe(d.getTime());
        expect(sheetDateTime(toSerial(d))).toBe('2026-11-17 07:50');
    });
    it('reads serials and both text forms', () => {
        const s = at('2026-01-25', '19:06');
        expect(toDateTime(s)).toBe(s);
        expect(toDateTime('25/01/2026 19:06')).toBeCloseTo(s, 8);
        expect(toDateTime('2026-01-25 19:06')).toBeCloseTo(s, 8);
        expect(toDateTime('19:06')).toBeNull();
    });
});
describe('parseFasts', () => {
    it('finds columns by header and keeps a running fast open', () => {
        const rows = [
            ['Started', 'Ended', 'Hours', 'Target (h)', 'Broke with', 'Note', 'Source', 'Check', 'Leave out'],
            [at('2026-11-15', '20:00'), at('2026-11-16', '14:00'), 18, '', 'Food', '', 'Tracking', '', ''],
            ['16/11/2026 19:30', '', '', 20, '', '', 'App', '', ''],
            ['', '', '', '', '', '', '', '', ''],
        ];
        const f = parseFasts(rows);
        expect(f).toHaveLength(2);
        expect(f[0].row).toBe(2);
        expect(f[1]).toMatchObject({ end: null, target: 20, row: 3 });
        expect(runningFast(f)?.row).toBe(3);
    });
    it('writes rows the parser reads back', () => {
        const f = fast(['2026-11-15', '20:00'], ['2026-11-16', '14:30'], { brokeWith: 'Food', note: '=bad' });
        const row = fastToRow(f);
        expect(row.slice(0, 3)).toEqual(['2026-11-15 20:00', '2026-11-16 14:30', 18.5]);
        expect(row[5]).toBe("'=bad");
    });
});
describe('dailyFastHours', () => {
    it('puts a normal fast on the day it ended', () => {
        const m = dailyFastHours([fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00'])]);
        expect([...m]).toEqual([['2026-11-16', 18]]);
    });
    it('splits a long fast back from its end, up to 24 h a day', () => {
        const m = dailyFastHours([fast(['2026-11-11', '19:00'], ['2026-11-13', '12:00'])]);
        expect(m.get('2026-11-13')).toBe(24);
        expect(m.get('2026-11-12')).toBe(17);
        expect(m.has('2026-11-11')).toBe(false);
    });
    it('skips fasts left out and running fasts', () => {
        const m = dailyFastHours([
            fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00'], { leaveOut: true }),
            fast(['2026-11-16', '20:00'], null),
        ]);
        expect(m.size).toBe(0);
    });
});
describe('fastStreak', () => {
    const days = (from, hours) => new Map(hours.map((h, i) => [addDays(from, i), h]));
    // 2026-11-02 is a Monday.
    it('counts days at target and excuses one miss a week', () => {
        const m = days('2026-11-02', [18, 19, 12, 18, 20, 18, 18, 18, 18]);
        expect(fastStreak(m, 18, '2026-11-10', 1)).toMatchObject({ current: 9, best: 9 });
        expect(fastStreak(m, 18, '2026-11-10', 0).current).toBe(6);
    });
    it('breaks on a second miss in the same week', () => {
        const m = days('2026-11-02', [18, 12, 18, 12, 18]);
        expect(fastStreak(m, 18, '2026-11-06', 1)).toMatchObject({ current: 1, best: 3 });
    });
    it("doesn't break for today before today's fast has ended", () => {
        const m = days('2026-11-02', [18, 18, 18]);
        expect(fastStreak(m, 18, '2026-11-05', 1).current).toBe(3);
    });
});
describe('Tracking cells for a finished fast', () => {
    it('uses plain times for an overnight fast', () => {
        expect(trackingCells(fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00']))).toEqual({ date: '2026-11-16', fastStart: '20:00', fastEnd: '14:00' });
    });
    it('keeps the start date for a fast over 24 h, as the sheet does', () => {
        expect(trackingCells(fast(['2026-11-11', '19:00'], ['2026-11-13', '12:00']))).toEqual({ date: '2026-11-13', fastStart: '11/11/2026 19:00', fastEnd: '12:00' });
    });
});
describe('queued fasts and helpers', () => {
    it('shows starts and ends made offline', () => {
        const base = [fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00'])];
        const s = at('2026-11-16', '19:30');
        const started = withPendingFasts(base, [{ kind: 'start', start: s, target: 20 }]);
        expect(runningFast(started)?.target).toBe(20);
        const ended = withPendingFasts(base, [{ kind: 'start', start: s, target: null }, { kind: 'end', start: s, end: at('2026-11-17', '13:30'), brokeWith: 'Food', note: '', target: null }]);
        expect(runningFast(ended)).toBeNull();
        expect(ended).toHaveLength(2);
    });
    it('works out the usual length and break-fast time', () => {
        const fs = [fast(['2026-11-14', '20:00'], ['2026-11-15', '13:00']), fast(['2026-11-15', '20:00'], ['2026-11-16', '14:00']), fast(['2026-11-16', '19:00'], ['2026-11-17', '13:00'])];
        const u = usualFast(fs);
        expect(u.hours).toBe(18);
        expect(u.endMin).toBe(13 * 60);
        expect(usualEndAfter(at('2026-11-17', '19:00'), u.endMin)).toBeCloseTo(at('2026-11-18', '13:00'), 8);
    });
    it('lists markers once, in order', () => {
        expect(fastMarkers(16).map((m) => m.h)).toEqual([12, 16, 24]);
        expect(fastMarkers(36).map((m) => m.h)).toEqual([12, 16, 24, 36, 48]);
        expect(hm(18.42)).toBe('18 h 25 m');
    });
    it('prefers Fasts tab hours over the Tracking column, and honours left-out days', () => {
        const row = (f) => ({ date: '2026-11-16', row: 5, f, ex: {}, supps: {} });
        expect(fastHours(row({ fastHours: 15.2 }))).toBe(15.2);
        expect(fastHours(row({ fastHours: 15.2, 'fast.hours': 24 }))).toBe(24);
        expect(fastHours(row({ fastHours: 15.2, 'fast.hours': null }))).toBeNull();
    });
});
describe('short fasts', () => {
    // A long fast ends in the morning, a short one starts and ends in the
    // evening, then a longer one starts after it.
    const morning = fast(['2026-11-22', '15:30'], ['2026-11-23', '07:30']);
    const shortOne = fast(['2026-11-23', '17:00'], ['2026-11-23', '19:20'], { row: 3 });
    const next = fast(['2026-11-23', '19:40'], null, { row: 4 });
    it('marks a finished fast under the cut-off as short, but not a running one', () => {
        const [a, b, c] = markShort([morning, shortOne, next]);
        expect([a.short, b.short, c.short]).toEqual([false, true, false]);
        expect(markShort([shortOne], 2)[0].short).toBe(false);
        expect(isShortFast({ ...shortOne, countAnyway: true })).toBe(false);
    });
    it('keeps the short fast out of daily hours and the usual length', () => {
        const fs = markShort([morning, shortOne, next]);
        expect(dailyFastHours(fs).get('2026-11-23')).toBe(16);
        expect(usualFast(fs).hours).toBeCloseTo(16, 5);
    });
    it('counts a day whose only fast is short as no fast, not a tiny one', () => {
        expect(dailyFastHours(markShort([shortOne])).has('2026-11-23')).toBe(false);
    });
    it('never adds the short stretch to the next fast', () => {
        const fs = markShort([morning, shortOne, next]);
        expect(runningFast(fs).start).toBe(at('2026-11-23', '19:40'));
        expect(lastCounted(fs).end).toBe(at('2026-11-23', '07:30'));
        expect(lastEnded(fs).end).toBe(at('2026-11-23', '19:20'));
    });
    it('stores "count anyway" as no in Leave out and reads it back', () => {
        const row = fastToRow({ ...shortOne, countAnyway: true });
        expect(row[8]).toBe('no');
        const [back] = parseFasts([['Started', 'Ended', 'Hours', 'Target (h)', 'Broke with', 'Note', 'Source', 'Check', 'Leave out'], row]);
        expect(back.countAnyway).toBe(true);
        expect(back.leaveOut).toBe(false);
    });
    it('sends an end to the running copy when a start was saved twice', () => {
        const s = at('2026-11-23', '17:00');
        const ended = fast(['2026-11-23', '17:00'], ['2026-11-23', '19:20'], { row: 3 });
        const copy = fast(['2026-11-23', '17:00'], null, { row: 4 });
        const out = withPendingFasts([ended, copy], [{ kind: 'end', start: s, end: at('2026-11-23', '19:40'), brokeWith: 'Food', note: '', target: null }]);
        expect(out.find((f) => f.row === 3).end).toBe(at('2026-11-23', '19:20'));
        expect(out.find((f) => f.row === 4).end).toBe(at('2026-11-23', '19:40'));
    });
});
describe('trackingFastRepairs', () => {
    const morning = fast(['2026-11-23', '19:40'], ['2026-11-24', '07:23']);
    const shortOne = fast(['2026-11-24', '15:06'], ['2026-11-24', '19:59'], { row: 3 });
    const fake = (start, end) => ({
        cols: { fields: { fastStart: { letter: 'CX', index: 101 }, fastEnd: { letter: 'CY', index: 102 } } },
        fasts: markShort([morning, shortOne]),
        byDate: new Map([['2026-11-24', { date: '2026-11-24', row: 2483, f: { fastStart: start, fastEnd: end }, ex: {}, supps: {} }]]),
    });
    it('puts the counted fast back where a short one replaced it', () => {
        expect(trackingFastRepairs(fake('15:06', '19:59'), '2026-11-25')).toEqual([
            { range: "'Tracking'!CX2483", values: [['19:40']] },
            { range: "'Tracking'!CY2483", values: [['07:23']] },
        ]);
    });
    it('leaves the row alone when it already holds the counted fast or a typed value', () => {
        expect(trackingFastRepairs(fake('19:40', '07:23'), '2026-11-25')).toEqual([]);
        expect(trackingFastRepairs(fake('20:00', '07:00'), '2026-11-25')).toEqual([]);
    });
});
