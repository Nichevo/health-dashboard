import { isIsoDate, serialToIso, serialToTime } from './dates';
import { toDateTime } from './fasts';
// Reads the tabs the Oura sync writes into the sheet. Each has one header row,
// and columns are found by header name, so the sync can add or move columns
// without breaking anything. Tab names can be changed from the Settings tab
// (keys tab.oura_daily, tab.oura_workouts, tab.history).
export const OURA_DAILY_TAB = 'Oura Daily';
export const OURA_WORKOUTS_TAB = 'Oura Workouts';
export const HISTORY_TAB = 'History';
const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export function toNum(v) {
    if (typeof v === 'number' && Number.isFinite(v))
        return v;
    if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v.replace(/,/g, ''));
        return Number.isFinite(n) ? n : null;
    }
    return null;
}
/** A date cell, read either as a serial number or as text (ISO or d/m/yyyy). */
export function toDate(v) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 1000)
        return serialToIso(v);
    if (typeof v !== 'string')
        return null;
    const t = v.trim();
    const head = t.slice(0, 10);
    if (isIsoDate(head))
        return head;
    const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m)
        return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return null;
}
/** "hh:mm" from a date-time cell (serial with a fraction, or "yyyy-mm-dd hh:mm[:ss]"). */
export function toTime(v) {
    if (typeof v === 'number' && Number.isFinite(v))
        return serialToTime(v);
    if (typeof v !== 'string')
        return null;
    const m = v.match(/(\d{1,2}):(\d{2})/);
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}
/** Turns a tab with one header row into lookups by header name. */
export function readTable(rows) {
    const header = (rows[0] ?? []).map(norm);
    const index = new Map();
    header.forEach((h, i) => { if (h && !index.has(h))
        index.set(h, i); });
    return {
        has: (h) => index.has(norm(h)),
        rows: rows.slice(1).map((r) => (h) => {
            const i = index.get(norm(h));
            return i == null ? null : r?.[i] ?? null;
        }),
    };
}
export function parseOuraDaily(rows) {
    const t = readTable(rows);
    const out = [];
    for (const get of t.rows) {
        const date = toDate(get('Date'));
        if (!date)
            continue;
        const n = (h) => toNum(get(h));
        const night = norm(get('Night'));
        out.push({
            date,
            sleepScore: n('Sleep score'),
            readiness: n('Readiness score'),
            activityScore: n('Activity score'),
            sleepMin: n('Total sleep (min)'),
            deepMin: n('Deep (min)'),
            remMin: n('REM (min)'),
            awakeMin: n('Awake (min)'),
            inBedMin: n('In bed (min)'),
            latencyMin: n('Latency (min)'),
            lowestHr: n('Lowest HR'),
            avgHr: n('Avg HR'),
            hrv: n('Avg HRV'),
            steps: n('Steps'),
            stressMin: n('Stress high (min)'),
            recoveryMin: n('Recovery high (min)'),
            dozes: n('Dozes'),
            dozeMin: n('Doze (min)'),
            bedtime: toTime(get('Bedtime start')),
            wake: toTime(get('Bedtime end')),
            bedStart: toDateTime(get('Bedtime start')),
            bedEnd: toDateTime(get('Bedtime end')),
            daytimeHr: n('Daytime HR avg'),
            vo2max: n('VO2max'),
            tempDev: n('Temp deviation (°C)'),
            nightOk: night === '' || night === 'ok',
        });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
export function parseWorkouts(rows) {
    const t = readTable(rows);
    const out = [];
    for (const get of t.rows) {
        const date = toDate(get('Date'));
        const minutes = toNum(get('Duration (min)'));
        if (!date || minutes == null)
            continue;
        out.push({ date, activity: norm(get('Activity')), start: toTime(get('Start')), minutes });
    }
    return out;
}
export const HISTORY_COLUMNS = ['Journey', 'Date', 'Weight (kg)', 'Calories', 'Carbs', 'Ketosis', 'Fast hours', 'Steps', 'In bed (h)', 'Asleep (h)', 'Morning HR', 'BP sys', 'BP dia'];
export function parseHistory(rows) {
    const t = readTable(rows);
    const out = [];
    for (const get of t.rows) {
        const journey = String(get('Journey') ?? '').trim();
        const date = toDate(get('Date'));
        if (!journey || !date)
            continue;
        const n = (h) => toNum(get(h));
        out.push({
            journey,
            date,
            weight: n('Weight (kg)') ?? n('Weight'),
            calories: n('Calories'),
            carbs: n('Carbs'),
            ketosis: n('Ketosis') ?? n('Ketosis Level'),
            fastHours: n('Fast hours'),
            steps: n('Steps'),
            inBed: n('In bed (h)'),
            asleep: n('Asleep (h)'),
            morningHr: n('Morning HR'),
            bpSys: n('BP sys'),
            bpDia: n('BP dia'),
        });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
