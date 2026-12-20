// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays, isoToSerial } from '../src/data/dates';
import { midpointMin, regularity, timingRows } from '../src/calc/timing';
const MON = '2020-01-06'; // a Monday
const night = (wake, bedH, upH) => {
    const w = isoToSerial(wake);
    return { wake, bed: w - 1 + bedH / 24, up: w + upH / 24, from: 'Oura', sleepMin: null, latencyMin: 0 };
};
describe('timing', () => {
    it('puts midnight at 720 minutes after noon', () => {
        expect(midpointMin(night(MON, 21, 3))).toBeCloseTo(720);
        expect(midpointMin(night(MON, 22, 6))).toBeCloseTo(840);
    });
    it('measures night-to-night shift and the weekend shift', () => {
        const nights = [];
        for (let i = 0; i < 14; i++) {
            const wake = addDays(MON, i);
            const dow = i % 7; // 0 = Monday
            nights.push(dow >= 5 ? night(wake, 24, 8) : night(wake, 22, 6));
        }
        const r = regularity(nights, addDays(MON, 13), 28);
        expect(r.nights).toBe(14);
        expect(r.jetLagMin).toBeCloseTo(120);
        expect(r.shiftMin).toBe(0);
    });
    it('shows a night whole in the middle of its row', () => {
        const today = addDays(MON, 1);
        const rows = timingRows([], [night(today, 22, 6)], [], today, 2, isoToSerial(today) + 0.9, 18);
        const prev = rows.find((r) => r.date === MON);
        const sleep = prev.bars.find((b) => b.kind === 'sleep');
        expect(sleep.a).toBeCloseTo(10);
        expect(sleep.b).toBeCloseTo(18);
    });
});
describe('week regularity', () => {
    it('reads the week and the week before with at least 5 nights', async () => {
        const { weekRegularity, clockAfterNoon } = await import('../src/calc/timing');
        const { isoToSerial, addDays } = await import('../src/data/dates');
        const nights = [];
        for (let i = 0; i < 14; i++) {
            const wake = addDays('2026-03-01', i);
            const s = isoToSerial(wake);
            const shift = i < 7 ? (i % 2) * 60 : 0; // first week swings an hour, second is steady
            nights.push({ wake, bed: s - 2 / 24 + shift / 1440, up: s + 6 / 24 + shift / 1440, from: "Oura", sleepMin: null, latencyMin: 0 });
        }
        const r = weekRegularity(nights, '2026-03-14', '2026-03-20');
        expect(r.value).toBe(0);
        expect(r.prev).toBeCloseTo(60, 3);
        expect(clockAfterNoon(r.mid)).toBe('02:00');
    });
});
