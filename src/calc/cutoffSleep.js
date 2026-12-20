import { isoToSerial } from '../data/dates';
import { inflation, noticeFor, sizeOf } from './effect';
import { eveningMin } from './food';
import { mean, median, stdev } from './stats';
export const CUTOFF_OUTCOMES = [
    { id: 'deep', label: 'Deep sleep', unit: 'min', lowerBetter: false, get: (o) => o.deepMin, noticeKey: 'deep_night' },
    { id: 'score', label: 'Sleep score', unit: 'pts', lowerBetter: false, get: (o) => o.sleepScore, noticeKey: 'sleep_score_night' },
    { id: 'lowestHr', label: 'Lowest HR', unit: 'bpm', lowerBetter: true, get: (o) => o.lowestHr, noticeKey: 'lowest_hr_night' },
    { id: 'sleep', label: 'Asleep', unit: 'min', lowerBetter: false, get: (o) => o.sleepMin, noticeKey: 'sleep_min_night' },
];
export const GAP_BANDS = [
    { label: 'Under 2 h', lo: 0, hi: 2 },
    { label: '2 to 3 h', lo: 2, hi: 3 },
    { label: '3 to 4 h', lo: 3, hi: 4 },
    { label: '4 to 5 h', lo: 4, hi: 5 },
    { label: '5 h or more', lo: 5, hi: Infinity },
];
const MIN_EACH = 8;
/** Nights with a last-bite time and an Oura record, oldest first. `skip` leaves out sick or travel days. */
export function gapNights(nights, oura, fasts, days, from, skip) {
    const starts = fasts.map((f) => f.start).sort((a, b) => a - b);
    const out = [];
    for (const n of nights) {
        if (n.wake < from || n.from !== 'Oura' || n.bed == null || skip?.has(n.wake))
            continue;
        const o = oura.get(n.wake);
        if (!o || !o.nightOk)
            continue;
        let meal = null;
        for (const s of starts)
            if (s <= n.bed && s > n.bed - 0.5)
                meal = s;
        if (meal == null) {
            const m = eveningMin(days.get(n.wake)?.f.fastStart);
            // Minutes after noon of the evening before the wake date.
            if (m != null)
                meal = isoToSerial(n.wake) - 1 + 0.5 + m / 1440;
        }
        if (meal == null)
            continue;
        const gap = (n.bed - meal) * 24;
        if (gap < 0 || gap > 12)
            continue;
        out.push({ wake: n.wake, gap, bed: n.bed, oura: o });
    }
    return out;
}
export function bandsFor(ns, oc) {
    return GAP_BANDS.map((b) => {
        const xs = ns.filter((n) => n.gap >= b.lo && n.gap < b.hi).map((n) => oc.get(n.oura)).filter((v) => v != null);
        return { label: b.label, nights: xs.length, value: mean(xs) };
    });
}
/** The same read at 2, 3 and 4 hours; nights are compared as "at least that long" against "less". */
export function cutoffReads(ns, oc, raw) {
    const vals = ns.map((n) => oc.get(n.oura));
    const sd = stdev(vals.filter((v) => v != null));
    const notice = noticeFor(oc.noticeKey, raw, sd);
    const out = [];
    for (const hours of [2, 2.5, 3, 3.5, 4]) {
        const on = ns.map((n) => n.gap >= hours);
        const a = vals.filter((v, i) => v != null && on[i]);
        const b = vals.filter((v, i) => v != null && !on[i]);
        if (a.length < MIN_EACH || b.length < MIN_EACH)
            continue;
        const va = stdev(a) ?? 0;
        const vb = stdev(b) ?? 0;
        const diff = mean(a) - mean(b);
        const se = Math.sqrt((va * va) / a.length + (vb * vb) / b.length) * Math.sqrt(inflation(on, vals));
        out.push({ hours, diff, size: sizeOf(oc.lowerBetter ? -diff : diff, se, notice), on: a.length, off: b.length });
    }
    return out;
}
/** The cut-off most likely to give a change you'd notice in the better direction. */
export function bestCutoff(reads) {
    const good = reads.filter((r) => r.size.gap > 0);
    if (!good.length)
        return null;
    return good.reduce((best, r) => (r.size.pNotice > best.size.pNotice + 0.02 || (Math.abs(r.size.pNotice - best.size.pNotice) <= 0.02 && r.size.gap > best.size.gap) ? r : best));
}
/** Usual bedtime over the last 30 nights, as minutes after noon. */
export function usualBed(ns) {
    const recent = ns.slice(-30).map((n) => (((n.bed % 1) * 1440 - 720 + 1440) % 1440));
    return median(recent);
}
