import { date as readDate } from './settings';
// The Findings tab remembers what the app has found, so phone and iPad agree
// and nothing is lost: each finding's group, since when, and whether you
// archived it. The numbers themselves are worked out fresh from the sheet.
export const FINDINGS_TAB = 'Findings';
export const FINDING_COLUMNS = ['key', 'name', 'group', 'since', 'sure', 'archived_on', 'method', 'before', 'moved_on', 'importance', 'moves'];
/** How findings are worked out. 2 = size first, similar days count less, lucky pairs pulled back (Nov 2026). */
export const FINDING_METHOD = 2;
export function parseFindings(rows) {
    if (!rows.length)
        return [];
    const header = rows[0].map((h) => String(h ?? '').trim().toLowerCase());
    const at = (r, k) => {
        const i = header.indexOf(k);
        return i >= 0 ? String(r[i] ?? '').trim() : '';
    };
    const out = [];
    rows.slice(1).forEach((r, i) => {
        const key = at(r, 'key');
        if (!key)
            return;
        const sure = Number(at(r, 'sure'));
        out.push({
            key,
            name: at(r, 'name'),
            group: at(r, 'group') || '',
            since: readDate(at(r, 'since')),
            sure: Number.isFinite(sure) && sure > 0 ? sure : null,
            archivedOn: readDate(at(r, 'archived_on')),
            method: Number(at(r, 'method')) || undefined,
            before: at(r, 'before') || undefined,
            movedOn: readDate(at(r, 'moved_on')),
            importance: ((v) => (v === 'mine' || v === 'low' ? v : undefined))(at(r, 'importance').toLowerCase()),
            moves: Number(at(r, 'moves')) || undefined,
            row: i + 2,
        });
    });
    return out;
}
export function findingToRow(f) {
    const m = {
        key: f.key,
        name: f.name,
        group: f.group,
        since: f.since ?? '',
        sure: f.sure != null ? Math.round(f.sure * 1000) / 1000 : '',
        archived_on: f.archivedOn ?? '',
        method: f.method ?? '',
        before: f.before ?? '',
        moved_on: f.movedOn ?? '',
        importance: f.importance ?? '',
        moves: f.moves ?? '',
    };
    return FINDING_COLUMNS.map((c) => m[c]);
}
