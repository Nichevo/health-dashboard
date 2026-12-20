import { readTable } from './oura';
import { dateOf, sheetDateTime, toDateTime } from './fasts';
import { safeText } from './write';
// Going to bed and getting up, tapped in the app. They live in a "Sleep times"
// tab, one row per night, found by header name. Oura's own bed and wake times
// take over on the clock once they sync, but these rows are kept as a second
// source so the two can be compared. Times are sheet serials (local time).
export const SLEEP_TIMES_TAB = 'Sleep times';
// Lights out was added later, at the end, so older tabs keep their columns in place.
export const SLEEP_COLUMNS = ['Bed', 'Up', 'Hours', 'Source', 'Note', 'Lights out'];
export function parseSleepTimes(rows) {
    const t = readTable(rows);
    const out = [];
    t.rows.forEach((get, i) => {
        const bed = toDateTime(get('Bed'));
        let up = toDateTime(get('Up'));
        if (bed == null && up == null)
            return;
        if (bed != null && up != null && up <= bed)
            up = null;
        let lights = toDateTime(get('Lights out'));
        if (lights != null && ((bed != null && lights < bed) || (up != null && lights > up)))
            lights = null;
        out.push({ bed, up, ...(lights != null ? { lights } : {}), source: String(get('Source') ?? '').trim(), note: String(get('Note') ?? '').trim(), row: i + 2 });
    });
    return out.sort((a, b) => tapTime(a) - tapTime(b));
}
const tapTime = (t) => t.bed ?? t.up ?? 0;
/** The morning a tapped night belongs to. */
export const tapWakeDate = (t) => (t.up != null ? dateOf(t.up) : dateOf(t.bed + 0.5));
/** Hours in bed, or '' when either end is missing. */
export const tapHours = (t) => (t.bed != null && t.up != null ? Math.round((t.up - t.bed) * 2400) / 100 : '');
export function sleepToRow(t) {
    return [t.bed != null ? sheetDateTime(t.bed) : '', t.up != null ? sheetDateTime(t.up) : '', tapHours(t), safeText(t.source), safeText(t.note), t.lights != null ? sheetDateTime(t.lights) : ''];
}
/** Minutes in bed before lights out, or null when not tapped apart. */
export const bedToLights = (t) => (t.bed != null && t.lights != null && t.lights >= t.bed ? Math.round((t.lights - t.bed) * 1440) : null);
/** Longest a tapped bedtime stays open waiting for "I'm up". */
export const OPEN_BED_H = 16;
/** The night you're in now: a bed tap with no wake-up, from the last 16 h. */
export function openBed(taps, now) {
    for (let i = taps.length - 1; i >= 0; i--) {
        const t = taps[i];
        if (t.bed != null && t.up == null && now - t.bed < OPEN_BED_H / 24 && t.bed <= now)
            return t;
    }
    return null;
}
