import { date as readDate } from './settings';
// Self-tests live in a "Tests" tab in the user's sheet: one row per test round.
// Adding a test in the app appends a row, so new tests never need code changes.
export const TESTS_TAB = 'Tests';
export const TEST_COLUMNS = [
    'id', 'name', 'category', 'kind', 'status', 'round',
    'test_source', 'test_rule', 'test_value',
    'compare', 'outcome', 'read_when', 'better',
    'start', 'end', 'days_each_side', 'notes', 'retest_after_days',
    'and_source', 'and_rule', 'and_value',
];
export const CATEGORIES = ['Sleep and stress', 'Weight loss', 'Portion control', 'Glucose', 'Fitness', 'History'];
export const READ_WHEN_LABELS = {
    same_day: 'same day',
    that_night: 'that night',
    next_morning: 'next morning',
    three_mornings: '3 mornings later',
    next_week: 'next week',
};
export const RULE_LABELS = {
    marked: 'is marked',
    at_least: 'at least',
    below: 'below',
    before_time: 'before',
    after_time: 'after',
    on_dates: 'on',
};
/** A time typed into the sheet becomes a fraction of a day; turn it back into HH:MM for time rules. */
function valueOf(v, rule) {
    if (typeof v === 'number' && rule.endsWith('_time') && v >= 0 && v < 1) {
        const m = Math.round(v * 1440);
        return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    }
    return String(v ?? '').trim();
}
export function parseTests(rows) {
    if (!rows.length)
        return [];
    const header = rows[0].map((h) => String(h ?? '').trim().toLowerCase());
    const idx = (k) => header.indexOf(k);
    const get = (r, k) => {
        const i = idx(k);
        return i >= 0 ? String(r[i] ?? '').trim() : '';
    };
    const out = [];
    rows.slice(1).forEach((r, i) => {
        const name = get(r, 'name');
        if (!name)
            return;
        out.push({
            id: get(r, 'id') || `row${i + 2}`,
            name,
            category: get(r, 'category') || 'Other',
            kind: get(r, 'kind') || 'compare',
            status: get(r, 'status') || 'Planned',
            round: Number(get(r, 'round')) || 1,
            testSource: get(r, 'test_source'),
            testRule: get(r, 'test_rule'),
            testValue: valueOf(r[idx('test_value')], get(r, 'test_rule')),
            compare: get(r, 'compare') || 'all other days',
            outcome: get(r, 'outcome'),
            readWhen: get(r, 'read_when'),
            better: get(r, 'better'),
            // Dates typed or saved into the sheet become date cells, which read back as day numbers.
            start: readDate(get(r, 'start')),
            end: readDate(get(r, 'end')),
            daysEachSide: Number(get(r, 'days_each_side')) || 7,
            notes: get(r, 'notes'),
            retestAfterDays: Number(get(r, 'retest_after_days')) || 0,
            andSource: get(r, 'and_source') || undefined,
            andRule: get(r, 'and_rule') || undefined,
            andValue: idx('and_value') >= 0 ? valueOf(r[idx('and_value')], get(r, 'and_rule')) : undefined,
            row: i + 2,
        });
    });
    return out;
}
export function testToRow(t) {
    const map = {
        id: t.id,
        name: t.name,
        category: t.category,
        kind: t.kind,
        status: t.status,
        round: t.round,
        test_source: t.testSource,
        test_rule: t.testRule,
        test_value: t.testValue,
        compare: t.compare,
        outcome: t.outcome,
        read_when: t.readWhen,
        better: t.better,
        start: t.start ?? '',
        end: t.end ?? '',
        days_each_side: t.daysEachSide,
        notes: t.notes,
        retest_after_days: t.retestAfterDays || '',
        and_source: t.andSource ?? '',
        and_rule: t.andRule ?? '',
        and_value: t.andValue ?? '',
    };
    return TEST_COLUMNS.map((c) => map[c]);
}
export function newTestId(existing) {
    const nums = existing.map((t) => Number(t.id.replace(/^t/, ''))).filter(Number.isFinite);
    return `t${(nums.length ? Math.max(...nums) : 0) + 1}`;
}
/** Archived tests keep their row and results but leave the active lists. */
export const isArchived = (t) => /^archived/i.test(t.status);
