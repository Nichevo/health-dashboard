import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "preact/jsx-runtime";
import { findingNews, useFindings } from './useFindings';
import { SundayReview } from './Goals';
import { WeekFindings } from './WeekFindings';
import { findingHref } from './Findings';
import { pct, sizeText } from '../calc/effect';
import { addDays, todayIso } from '../data/dates';
import { readyReview } from '../calc/periodReview';
import { headline, summaryWeek, weekSummary } from '../calc/week';
import { activityTargets } from '../calc/exerciseModel';
import { answerFor } from '../calc/answers';
import { sourceLabel } from './testViews';
import { fmt, shortDate, signed } from '../ui/format';
import { clockAfterNoon, weekRegularity } from '../calc/timing';
// The weekly summary, on the Reviews page (Week). The latest week gets the
// findings news, one finding worth acting on and the Sunday review; earlier
// weeks show their numbers and the focus you saved then.
function value(l) {
    if (l.of != null)
        return `${fmt(l.value, 0)} of ${l.of}`;
    return fmt(l.value, l.dp, l.unit);
}
function change(l) {
    if (l.value == null || l.prev == null)
        return 'no week before to compare';
    const d = l.value - l.prev;
    const r = Math.round(d * 10 ** l.dp) / 10 ** l.dp;
    if (r === 0)
        return 'same as the week before';
    return `${signed(d, l.dp)}${l.of != null ? '' : ` ${l.unit}`} on the week before`.replace('  ', ' ');
}
const cls = (l) => {
    if (l.better == null || l.value == null || l.prev == null)
        return '';
    const d = Math.round((l.value - l.prev) * 10 ** l.dp) / 10 ** l.dp;
    if (!d)
        return '';
    return (d > 0) === (l.better === 'higher') ? 'good' : 'warn-ink';
};
export function WeekReview({ model, week: asked }) {
    const today = todayIso();
    const latest = summaryWeek(today);
    const week = asked ?? latest;
    const isLatest = week.from === latest.from;
    const saved = model.reviews.find((r) => !r.period && r.week === week.from);
    const w = weekSummary(model.days, model.byDate, week, today, { ...model.settings, ...activityTargets(model.exercise, model.settings) }, model.lifeEvents);
    const reg = weekRegularity(model.nights, week.to, today);
    if (reg.value != null) {
        const at = w.lines.findIndex((l) => l.key === 'sleep');
        w.lines.splice(at >= 0 ? at + 1 : w.lines.length, 0, { key: 'regular', label: 'Sleep timing, night to night', value: Math.round(reg.value), prev: reg.prev == null ? null : Math.round(reg.prev), unit: 'min', dp: 0, better: 'lower', sub: reg.mid != null ? `middle of the night ${clockAfterNoon(reg.mid)}` : undefined });
    }
    const news = findingNews(model, today);
    // One finding worth acting on, a different one each week.
    const result = useFindings();
    const archived = new Set(model.findings.filter((r) => r.archivedOn).map((r) => r.key));
    const worth = (result?.findings ?? []).filter((f) => f.group === 'confirmed' && f.helps && !archived.has(f.key));
    const pick = isLatest && worth.length ? worth[Math.floor(Date.parse(week.from) / (7 * 86_400_000)) % worth.length] : null;
    const tests = model.tests
        .filter((t) => (t.kind === 'compare' || t.kind === 'event' || t.kind === 'alert') && !/done|off/i.test(t.status) && (t.kind === 'alert' || (t.start && t.start <= week.to && (!t.end || t.end >= week.from))))
        .map((t) => ({ t, a: answerFor(t, model.tests, model.testByDate, sourceLabel, today) }))
        .filter(({ t, a }) => t.kind !== 'alert' || a.tone === 'watch')
        .slice(0, 4);
    return (_jsxs("div", { class: "card week", children: [_jsxs("div", { class: "week-top", children: [_jsxs("div", { class: "week-kicker", children: [today <= week.to ? 'Your week so far' : 'Your week', " \u00B7 ", shortDate(week.from), " \u2013 ", shortDate(week.to)] }), _jsx("div", { class: "week-head", children: headline(w) }), w.events.length > 0 && _jsxs("div", { class: "small", children: ["Also this week: ", w.events.map((e) => `${e.kind.toLowerCase()}${e.note ? ` (${e.note})` : ''}`).join(', '), "."] })] }), isLatest && _jsx(WeekFindings, { model: model, news: news, live: result?.findings ?? null, today: today }), _jsx("ul", { class: "plain week-lines", children: w.lines.map((l) => (_jsxs("li", { children: [_jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [_jsx("div", { children: l.label }), _jsxs("div", { class: "small muted", children: [l.sub ? `${l.sub} · ` : '', change(l)] })] }), _jsx("b", { class: cls(l), children: value(l) })] }, l.key))) }), tests.length > 0 && (_jsxs(_Fragment, { children: [_jsx("div", { class: "section-label", style: { marginTop: '12px' }, children: "Tests" }), _jsx("ul", { class: "plain week-lines", children: tests.map(({ t, a }) => _jsxs("li", { children: [_jsx("a", { href: `#/tests/${t.id}`, style: { flex: 1 }, children: t.name }), _jsx("span", { class: "small muted", style: { textAlign: 'right' }, children: a.short.replace(/<\/?b>/g, '') })] }, t.id)) })] })), pick && (_jsxs("div", { class: "banner", style: { marginTop: '12px' }, children: [_jsx("b", { children: "Worth acting on:" }), " ", _jsx("a", { href: findingHref(pick.key), children: pick.habit.name }), ", ", sizeText(pick.gap, pick.unit), " ", pick.outcomeLabel.charAt(0).toLowerCase() + pick.outcomeLabel.slice(1), " (", pct(pick.pNotice), " sure it's enough to notice)."] })), isLatest && w.focus && (_jsxs("div", { class: "banner", style: { marginTop: '12px' }, children: [_jsx("b", { children: "One thing for next week:" }), " ", w.focus.text] })), !isLatest && saved && (_jsxs("div", { class: "banner", style: { marginTop: '12px' }, children: [_jsx("b", { children: "Your review:" }), " ", saved.onTrack ? `${saved.onTrack} goals on track. ` : '', saved.inTheWay.length ? `In the way: ${saved.inTheWay.join(', ').toLowerCase()}. ` : '', "Focus for the week after: ", saved.focus || 'none picked', "."] })), isLatest && _jsx(SundayReview, { model: model })] }));
}
/** The latest week's headline, for the Reviews line on Today. */
export function lastWeekHeadline(model, today = todayIso()) {
    const week = summaryWeek(today);
    return headline(weekSummary(model.days, model.byDate, week, today, { ...model.settings, ...activityTargets(model.exercise, model.settings) }, model.lifeEvents));
}
/** On Today: one line to the Reviews page, with last week's headline and any review that's ready or due. */
export function ReviewsLine({ model }) {
    const today = todayIso();
    const week = summaryWeek(today);
    const sunday = today === week.to || today === addDays(week.to, 1);
    const due = sunday && !model.reviews.some((r) => !r.period && r.week === week.from);
    const ready = readyReview(today);
    const href = due ? '#/reviews/week' : ready ? `#/reviews/${ready.kind}` : '#/reviews/week';
    return (_jsxs("a", { class: "card review-line", href: href, children: [_jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [_jsx("b", { children: "Reviews" }), _jsxs("div", { class: "small muted", children: [today <= week.to ? 'This week' : 'Last week', ": ", lastWeekHeadline(model, today), due && _jsxs(_Fragment, { children: [" \u00B7 ", _jsx("b", { class: "good", children: "Sunday review due" })] }), !due && ready && _jsxs(_Fragment, { children: [" \u00B7 ", _jsxs("b", { class: "good", children: ["Your ", ready.title, " review is ready"] })] })] })] }), _jsx("span", { class: "review-line-go", "aria-hidden": "true", children: "\u203A" })] }));
}
