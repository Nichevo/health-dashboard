import { serialToIso, serialToTime, isIsoDate } from './dates';
import { DEFAULT_EXERCISES, TRACKING_FIELDS } from './fields';
import { findColumn, parseColumnRef } from './headers';
export const TRACKING_TAB = 'Tracking';
export function fieldRef(def, settings) {
    const o = settings.columns[def.key];
    return o ? parseColumnRef(o) : def.ref;
}
export function resolveColumns(map, settings) {
    const fields = {};
    const problems = [];
    for (const def of TRACKING_FIELDS) {
        const ref = fieldRef(def, settings);
        const { column, ambiguous } = findColumn(map, ref);
        fields[def.key] = column;
        const wanted = ref.group ? `${ref.group} › ${ref.header}` : ref.header;
        if (!column)
            problems.push({ key: def.key, label: def.label, wanted, issue: 'missing' });
        else if (ambiguous)
            problems.push({ key: def.key, label: def.label, wanted, issue: 'ambiguous' });
    }
    const exercises = DEFAULT_EXERCISES.map((def) => ({
        def,
        target: findColumn(map, { group: def.group, header: 'Target' }).column,
        actual: findColumn(map, { group: def.group, header: 'Actual' }).column,
        weight: findColumn(map, { group: def.group, header: 'Weight' }).column,
    }));
    const g = settings.supplementGroup.trim().toLowerCase();
    const supplements = map.columns.filter((c) => c.group.trim().toLowerCase() === g && c.name);
    return { fields, problems, exercises, supplements, dateColumn: map.columns[0] };
}
function toNumber(v) {
    if (typeof v === 'number' && Number.isFinite(v))
        return v;
    if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v.replace(/,/g, ''));
        return Number.isFinite(n) ? n : null;
    }
    return null;
}
function readField(kind, v) {
    if (v == null || v === '')
        return null;
    if (kind === 'number')
        return toNumber(v);
    if (kind === 'time') {
        if (typeof v === 'number')
            return serialToTime(v);
        const s = String(v).trim();
        return /^\d{1,2}:\d{2}/.test(s) ? s.slice(0, 5).padStart(5, '0') : null;
    }
    return String(v);
}
function readDate(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000)
        return serialToIso(v);
    if (isIsoDate(v))
        return v;
    return null;
}
const truthy = (v) => {
    if (v === true)
        return true;
    const s = String(v ?? '').trim().toLowerCase();
    return s !== '' && s !== '0' && s !== 'false' && s !== 'n' && s !== 'no';
};
/**
 * Parses Tracking data rows (read with valueRenderOption=UNFORMATTED_VALUE and
 * dateTimeRenderOption=SERIAL_NUMBER). `firstRow` is the 1-based sheet row of
 * values[0]. Rows without a valid date in column A are skipped, so blank or
 * note rows are harmless.
 */
export function parseTracking(values, firstRow, cols) {
    const out = [];
    values.forEach((r, i) => {
        const date = readDate(r?.[cols.dateColumn.index]);
        if (!date)
            return;
        const f = {};
        for (const def of TRACKING_FIELDS) {
            const c = cols.fields[def.key];
            f[def.key] = c ? readField(def.kind, r[c.index]) : null;
        }
        const ex = {};
        for (const e of cols.exercises) {
            ex[e.def.key] = {
                target: e.target ? toNumber(r[e.target.index]) : null,
                actual: e.actual ? toNumber(r[e.actual.index]) : null,
                kg: e.weight ? toNumber(r[e.weight.index]) : null,
            };
        }
        const supps = {};
        for (const c of cols.supplements)
            supps[c.name] = truthy(r[c.index]);
        out.push({ date, row: firstRow + i, f, ex, supps });
    });
    out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return out;
}
export function num(day, key) {
    const v = day?.f[key];
    return typeof v === 'number' ? v : null;
}
