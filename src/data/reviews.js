import { readTable, toDate } from './oura';
// The Reviews tab: one row per Sunday review, and one per month, quarter or
// year note ("one thing for next ..."). Period is empty for a week.
export const REVIEWS_TAB = 'Reviews';
export const REVIEW_COLUMNS = ['Week', 'Saved', 'Goals on track', 'Got in the way', 'Focus', 'Note', 'Period'];
export const IN_THE_WAY = ['Late nights', 'Work', 'Travel', 'Sick', 'Social', 'Weather', 'Low motivation'];
export function parseReviews(rows) {
    const t = readTable(rows);
    const out = [];
    t.rows.forEach((get, i) => {
        const week = toDate(get('Week'));
        if (!week)
            return;
        const s = (h) => String(get(h) ?? '').trim();
        const p = s('Period').toLowerCase();
        out.push({ week, period: p === 'month' || p === 'quarter' || p === 'year' ? p : '', saved: s('Saved'), onTrack: s('Goals on track'), inTheWay: s('Got in the way').split(',').map((x) => x.trim()).filter(Boolean), focus: s('Focus'), note: s('Note'), row: i + 2 });
    });
    return out.sort((a, b) => (a.week < b.week ? -1 : 1));
}
export function reviewToRow(r) {
    return [r.week, r.saved, r.onTrack, r.inTheWay.join(', '), r.focus, r.note, r.period];
}
