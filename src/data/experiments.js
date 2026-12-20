import { readTable, toDate, toNum } from './oura';
// The Experiments tab: one row per planned experiment. You switch one habit
// on and off on a schedule the app sets, and the app reads what changed.
export const EXPERIMENT_COLUMNS = ['Id', 'Name', 'Habit', 'Rule', 'Value', 'Habit name', 'Outcomes', 'Schedule', 'Start', 'Weeks', 'Status', 'Note'];
export const SCHEDULE_LABEL = {
    weeks: 'A week on, a week off',
    alternate: 'Every other day',
    random: 'Random days (about half)',
};
const SCHEDULES = ['weeks', 'alternate', 'random'];
export function parseExperiments(rows) {
    const t = readTable(rows);
    const out = [];
    t.rows.forEach((get, i) => {
        const s = (h) => String(get(h) ?? '').trim();
        const start = toDate(get('Start'));
        if (!s('Id') || !start || !s('Habit'))
            return;
        const sch = s('Schedule').toLowerCase();
        out.push({
            id: s('Id'), name: s('Name') || s('Habit name'), source: s('Habit'), rule: s('Rule'), value: s('Value'), habitName: s('Habit name') || s('Name'),
            outcomes: s('Outcomes').split(',').map((x) => x.trim()).filter(Boolean), schedule: SCHEDULES.includes(sch) ? sch : 'weeks',
            start, weeks: Math.max(1, Math.round(toNum(get('Weeks')) ?? 4)), status: s('Status') || 'Running', note: s('Note'), row: i + 2,
        });
    });
    return out.sort((a, b) => (a.start < b.start ? 1 : -1));
}
export function experimentToRow(e) {
    return [e.id, e.name, e.source, e.rule, e.value, e.habitName, e.outcomes.join(', '), e.schedule, e.start, String(e.weeks), e.status, e.note];
}
export const newExperimentId = (xs) => `x${xs.reduce((m, x) => Math.max(m, Number(x.id.replace(/\D/g, '')) || 0), 0) + 1}`;
