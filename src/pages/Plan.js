import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { todayIso } from '../data/dates';
import { nowSerial, runningFast } from '../data/fasts';
import { buildPlan } from '../calc/plan';
import { median } from '../calc/stats';
import { walkMinutesByDay } from '../calc/oura';
import { activityTargets, strengthLevels } from '../calc/exerciseModel';
import { endOf, progress } from '../calc/experiments';
import { currentFocus } from './Goals';
import { sleepDebt } from '../calc/sleepDebt';
// "Your plan for today" on Today. Self-contained, so it can move on the page.
const BADGE = {
    push: { label: 'Push day', cls: 'good' },
    normal: { label: 'Normal day', cls: '' },
    easy: { label: 'Easy day', cls: 'warn' },
};
/** Usual bedtime (minutes after noon) from the last 30 Oura nights. */
function bedtime(model) {
    const beds = model.nights.filter((n) => n.from === 'Oura' && n.bed != null).slice(-30).map((n) => (((n.bed % 1) * 1440 - 720 + 1440) % 1440));
    return median(beds);
}
export function PlanTodayCard({ model }) {
    const today = todayIso();
    const run = runningFast(model.fasts);
    const plan = buildPlan({
        today,
        oura: model.oura.days,
        byOura: model.oura.byDate,
        workouts: model.oura.workouts,
        walkByDay: walkMinutesByDay(model.oura.workouts),
        byDate: model.byDate,
        strength: strengthLevels(model.exercise, today),
        ...activityTargets(model.exercise, model.settings),
        fastGoalHours: run?.target ?? model.settings.fastGoalHours,
        fastStart: run?.start ?? null,
        fastHours: run ? (nowSerial() - run.start) * 24 : null,
        usualBed: bedtime(model),
    });
    // Running experiments and this week's focus are lines in the plan too.
    const extra = [];
    for (const e of model.experiments) {
        if (/done|stopped/i.test(e.status) || e.start > today || endOf(e) < today)
            continue;
        const p = progress(e, model.byDate, today);
        if (p.today == null)
            continue;
        const mismatch = p.doneToday != null && p.doneToday !== p.today;
        extra.push({
            tag: 'Ex',
            what: `Experiment: ${p.today ? 'ON' : 'OFF'} day, ${p.today ? e.habitName.toLowerCase() : `no ${e.habitName.toLowerCase()}`}`,
            because: `${e.name} · day ${Math.min(p.days + 1, p.total)} of ${p.total} · followed ${p.followed} of ${p.followed + p.missed} logged days${mismatch ? " · today's log doesn't match the plan yet" : ''}`,
            href: `#/tests/exp~${e.id}`,
        });
    }
    const focus = currentFocus(model, today);
    if (focus)
        extra.push({ tag: 'Fo', what: `Week focus: ${focus}`, because: 'Picked in your Sunday review.', href: '' });
    const debt = sleepDebt(model.oura.days, today);
    if (debt.counted >= 7 && debt.debt >= 3)
        extra.push({ tag: 'Sd', what: `Sleep debt ${Math.round(debt.debt)} h: aim for bed by your usual time or a little earlier`, because: `Against your need of ${debt.need.hours} h over the last 14 nights. An early night or two pays it back.`, href: '#/trends/sleep' });
    if (!plan && !extra.length)
        return null;
    // After 6 pm the plan turns into what's left for tonight.
    const evening = new Date().getHours() >= 18;
    const lines = (plan?.lines ?? []).filter((l) => !evening || l.tag === 'Bd' || l.tag === 'Ft');
    const b = plan ? BADGE[plan.type] : null;
    return (_jsxs("div", { class: "card stack plan", style: { gap: '8px' }, children: [_jsxs("div", { class: "between", children: [_jsx("b", { children: evening ? 'Tonight' : 'Your plan for today' }), b && _jsx("span", { class: `status-pill ${b.cls}`, children: b.label })] }), plan?.why && _jsx("div", { class: "small muted", children: evening ? `From this morning's plan. ${plan.why}` : plan.why }), _jsxs("ul", { class: "plain plan-lines", children: [lines.map((l) => (_jsxs("li", { children: [_jsx("span", { class: "plan-tag", "aria-hidden": "true", children: l.tag }), _jsxs("div", { children: [_jsx("div", { style: { fontWeight: 600 }, children: l.what }), _jsx("div", { class: "small muted", children: l.because })] })] }, l.tag))), extra.map((l) => (_jsxs("li", { children: [_jsx("span", { class: `plan-tag${l.tag === 'Ex' ? ' ex' : ''}`, "aria-hidden": "true", children: l.tag }), l.href ? _jsxs("a", { href: l.href, style: { color: 'inherit' }, children: [_jsx("div", { style: { fontWeight: 600 }, children: l.what }), _jsx("div", { class: "small muted", children: l.because })] }) : _jsxs("div", { children: [_jsx("div", { style: { fontWeight: 600 }, children: l.what }), _jsx("div", { class: "small muted", children: l.because })] })] }, l.tag + l.what)))] }), plan && !evening && _jsxs("details", { children: [_jsx("summary", { class: "small", style: { cursor: 'pointer', fontWeight: 600 }, children: "Activity behind the plan" }), _jsxs("table", { class: "data", style: { marginTop: '6px' }, children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", {}), _jsx("th", { class: "num", children: "Yesterday" }), _jsx("th", { class: "num", children: "7 days" })] }) }), _jsx("tbody", { children: plan.activity.map((a) => _jsxs("tr", { children: [_jsx("td", { children: a.what }), _jsx("td", { class: `num ${a.dir === 'up' ? 'good' : a.dir === 'down' ? 'warn-ink' : ''}`, children: _jsx("b", { children: a.yesterday }) }), _jsx("td", { class: "num", children: a.week })] }, a.what)) })] }), _jsxs("div", { class: "small muted", style: { marginTop: '6px' }, children: [plan.load, " ", _jsx("a", { href: "#/trends/activity", children: "Activity \u203A" })] })] })] }));
}
