import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { evaluateAlert } from '../calc/testKinds';
import { Spark } from './testViews';
// Early warnings were "alert" tests. They aren't experiments, so they live
// here: a card on Today and a line at the top of the matching Trends page.
// Each is still a row in the Tests tab, so they're edited in the sheet.
/** Which Trends page each warning's measure belongs to. */
const TOPIC = {
    'field:weight': 'weight',
    'field:oura.sleepScore': 'sleep',
    'field:oura.lowestHr': 'heart',
    'field:fast.hours': 'fasting',
    'field:food.netCarbs': 'food',
    'field:food.containerKcal': 'portions',
};
export const isWarning = (t) => t.kind === 'alert';
const live = (t) => isWarning(t) && !/done|off/i.test(t.status);
export function warningTopic(t) {
    return TOPIC[t.testSource] ?? null;
}
const STATE_LABEL = { rising: 'Rising', maybe: 'Maybe', quiet: 'Quiet', no_data: 'No data' };
/** " · 96% sure it's real" for a move past the limit. */
export function sureText(a) {
    if (a.state !== 'rising' && a.state !== 'maybe')
        return '';
    return a.sure != null ? ` · ${Math.min(99, Math.round(a.sure * 100))}% sure it's more than the usual swings` : '';
}
export function changeLabel(a) {
    if (a.change == null)
        return '–';
    const sign = a.change > 0 ? '+' : a.change < 0 ? '−' : '±';
    return a.pct ? `${sign}${Math.abs(a.change).toFixed(0)}%` : `${sign}${Math.abs(a.change).toFixed(1)}`;
}
export function WarningRow({ t, a }) {
    const { model } = useApp();
    const topic = warningTopic(t);
    return (_jsxs("a", { class: "between warn-row", href: topic ? `#/trends/${topic}` : `#/tests/${t.id}`, style: { color: 'inherit', gap: '10px' }, children: [_jsxs("span", { style: { minWidth: 0 }, children: [_jsx("b", { children: t.name }), _jsx("span", { class: "small muted", style: { display: 'block' }, children: a.state === 'no_data' ? 'Not enough readings' : `${changeLabel(a)} on the 28 days before (limit ${a.limit})${sureText(a)}` })] }), model && _jsx(Spark, { t: t, model: model }), _jsx("span", { class: `status-pill ${a.state === 'rising' ? 'bad' : a.state === 'maybe' ? 'warn' : a.state === 'quiet' ? 'good' : ''}`, children: STATE_LABEL[a.state] })] }));
}
/** Every early warning, rising ones first. */
export function WarningsCard() {
    const { model } = useApp();
    if (!model)
        return null;
    const today = todayIso();
    const rows = model.tests.filter(live).map((t) => ({ t, a: evaluateAlert(t, model.testByDate, today) }));
    if (!rows.length)
        return null;
    const order = { rising: 0, maybe: 1, quiet: 2, no_data: 3 };
    rows.sort((x, y) => order[x.a.state] - order[y.a.state]);
    return (_jsxs("div", { class: "card stack", style: { gap: '10px' }, children: [_jsx("div", { class: "section-label", children: "Early warnings" }), rows.map(({ t, a }) => _jsx(WarningRow, { t: t, a: a }, t.id)), _jsx("div", { class: "small muted", children: "Last 28 full days against the 28 before. Rising means moving the wrong way by the limit or more, and at least 90% sure it's more than the usual swings from week to week; Maybe means past the limit but it could still be those swings. Limits are in the Tests tab of your sheet." })] }));
}
/** The warnings for one Trends page, shown above it. */
export function TopicWarnings({ topic }) {
    const { model } = useApp();
    if (!model)
        return null;
    const today = todayIso();
    const rows = model.tests.filter((t) => live(t) && warningTopic(t) === topic).map((t) => ({ t, a: evaluateAlert(t, model.testByDate, today) }));
    if (!rows.length)
        return null;
    return (_jsx(_Fragment, { children: rows.map(({ t, a }) => (_jsxs("div", { class: a.state === 'rising' ? 'alert' : 'banner small', children: [_jsx("b", { children: a.state === 'rising' ? `Early warning: ${t.name.toLowerCase()}` : a.state === 'maybe' ? `Maybe: ${t.name.toLowerCase()}` : `${t.name}: quiet` }), ' ', a.state === 'no_data' ? 'not enough readings yet.' : `${changeLabel(a)} over the last 28 days against the 28 before (limit ${a.limit})${sureText(a)}.`] }, t.id))) }));
}
