import { addDays } from './dates';
import { readTable, toDate } from './oura';
// Life events (sick, travel, holiday...) live in an optional "Life events" tab,
// one row each, found by header name: Kind, From, To, Note, Leave out of tests.
// An empty To means it's still going. The app creates the tab on first save.
export const LIFE_EVENTS_TAB = 'Life events';
export const LIFE_EVENT_COLUMNS = ['Kind', 'From', 'To', 'Note', 'Leave out of tests'];
export const LIFE_KINDS = ['Sick', 'Travel', 'Holiday', 'Injury', 'Stressful', 'Other'];
/** Kinds that are left out of tests unless the row says otherwise. */
export const LEAVE_OUT_BY_DEFAULT = new Set(['Sick', 'Travel', 'Injury']);
const yes = (v, kind) => {
    const s = String(v ?? '').trim().toLowerCase();
    if (!s)
        return LEAVE_OUT_BY_DEFAULT.has(kind);
    return ['yes', 'y', 'true', '1', 'x'].includes(s) || v === true;
};
export function parseLifeEvents(rows) {
    const t = readTable(rows);
    const out = [];
    t.rows.forEach((get, i) => {
        const from = toDate(get('From'));
        if (!from)
            return;
        const raw = String(get('Kind') ?? '').trim();
        const kind = LIFE_KINDS.find((k) => k.toLowerCase() === raw.toLowerCase()) ?? (raw || 'Other');
        const to = toDate(get('To'));
        out.push({ kind, from, to: to && to >= from ? to : null, note: String(get('Note') ?? '').trim(), leaveOut: yes(get('Leave out of tests'), kind), row: i + 2 });
    });
    return out.sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : 0));
}
/** The last day an event covers: its To, or today while it's still going. */
export const lastDay = (e, today) => e.to ?? (e.from > today ? e.from : today);
/** Every date covered by events that are left out of tests, with the event kind. */
export function leftOutDays(events, today) {
    const out = new Map();
    for (const e of events) {
        if (!e.leaveOut)
            continue;
        const end = lastDay(e, today);
        for (let d = e.from; d <= end; d = addDays(d, 1))
            if (!out.has(d))
                out.set(d, e.kind);
    }
    return out;
}
/** Events that overlap a date range. */
export const eventsBetween = (events, from, to, today) => events.filter((e) => e.from <= to && lastDay(e, today) >= from);
export function eventToRow(e) {
    return [e.kind, e.from, e.to ?? '', e.note, e.leaveOut ? 'yes' : 'no'];
}
