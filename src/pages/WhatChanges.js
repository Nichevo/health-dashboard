import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "preact/jsx-runtime";
import { useMemo } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { isArchived } from '../data/tests';
import { KIND_LABEL, prepare, whatChanges } from '../calc/findings';
import { OUTCOMES } from '../calc/testEngine';
import { thenAndNow } from '../calc/answers';
import { amountText, noticeFor, pct, sizeText } from '../calc/effect';
import { GROUP_LABEL, findingHref } from './Findings';
import { helpsHref } from './sizeViews';
import { useFindings } from './useFindings';
// What changes one measure: every finding and focused test on it, biggest
// noticeable first, as one picture. Linked from each finding, the "what else
// changes" tables, the Tests summary and the Trends pages.
const lc = (s) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** The main measure for each Trends page, for its "What changes…" link. */
export const TOPIC_OUTCOME = {
    sleep: 'sleep_hours_night',
    heart: 'lowest_hr_night',
    weight: 'weight_change_3',
    food: 'ketosis_next',
    fasting: 'ketosis_next',
    bp: 'bp_am_sys_next',
    allergy: 'check_allergy_next',
};
/** A link card for the top of a Trends page. */
export function WhatChangesLink({ outcome }) {
    const label = OUTCOMES.find((o) => o.id === outcome)?.label ?? outcome;
    return _jsxs("a", { class: "card between", href: helpsHref(outcome), style: { color: 'inherit', padding: '12px 16px' }, children: [_jsxs("span", { children: [_jsxs("b", { children: ["What changes your ", lc(label.replace(/ (that night|next morning|next day|that day|to 3 mornings later)$/, ''))] }), _jsx("span", { class: "small muted", style: { display: 'block' }, children: "Every habit that helps or hurts it, from your findings and tests" })] }), _jsx("span", { "aria-hidden": "true", children: "\u203A" })] });
}
function Forest({ rows, unit, notice }) {
    const W = 600, L = 170, R = 12, T = 6, rowH = 28, B = 22;
    const H = T + rows.length * rowH + B;
    let lo = Math.min(-notice * 1.5, ...rows.map((r) => r.f.lo));
    let hi = Math.max(notice * 1.5, ...rows.map((r) => r.f.hi));
    const pad = (hi - lo) * 0.05;
    lo -= pad;
    hi += pad;
    const x = (v) => L + ((v - lo) / (hi - lo)) * (W - L - R);
    const ticks = [lo + pad, 0, hi - pad].filter((v, i, a) => a.findIndex((w) => Math.abs(w - v) < (hi - lo) * 0.1) === i);
    return (_jsxs("svg", { viewBox: `0 0 ${W} ${H}`, class: "forest", role: "img", "aria-label": `Likely change for each habit, with the too-small-to-notice band shaded`, children: [_jsx("rect", { x: x(-notice), y: T, width: x(notice) - x(-notice), height: rows.length * rowH, class: "band" }), _jsx("line", { x1: x(0), x2: x(0), y1: T, y2: T + rows.length * rowH, class: "zero" }), rows.map((r, i) => {
                const y = T + i * rowH + rowH / 2;
                const tone = `${r.f.helps ? 'good' : 'bad'}${r.f.group === 'confirmed' ? '' : ' faint'}`;
                const name = r.f.habit.name.length > 24 ? `${r.f.habit.name.slice(0, 23)}…` : r.f.habit.name;
                return (_jsxs("g", { children: [_jsx("text", { x: 0, y: y + 4, class: "lab", children: name }), _jsx("line", { x1: x(r.f.lo), x2: x(r.f.hi), y1: y, y2: y, class: `rng ${tone}` }), _jsx("circle", { cx: x(r.f.gap), cy: y, r: 5, class: tone })] }, r.f.key));
            }), ticks.map((v) => _jsx("text", { x: x(v), y: H - 6, "text-anchor": "middle", class: "tick", children: v === 0 ? '0' : sizeText(v, unit) }, v))] }));
}
export function WhatChanges({ outcome }) {
    const { model } = useApp();
    const result = useFindings();
    const today = todayIso();
    const tau = result?.tau;
    const p = useMemo(() => (model ? prepare(model.testByDate, today, undefined, model.settings.raw, tau) : null), [model, today, tau]);
    const back = _jsx("button", { class: "link-btn", style: { minHeight: '44px', textDecoration: 'none', alignSelf: 'flex-start' }, onClick: () => (history.length > 1 ? history.back() : (location.hash = '#/tests')), children: "\u2039 Back" });
    const def = OUTCOMES.find((o) => o.id === outcome);
    if (!def)
        return _jsxs("div", { class: "page", children: [back, _jsx("div", { class: "card muted", children: "Unknown measure." })] });
    if (!model || !result || !p)
        return _jsxs("div", { class: "page", children: [back, _jsx("div", { class: "card muted", children: "Working out findings\u2026" })] });
    const archived = new Set(model.findings.filter((r) => r.archivedOn).map((r) => r.key));
    const live = result.findings.filter((f) => !archived.has(f.key));
    const rows = whatChanges(p, live, outcome);
    const unit = def.unit ?? '';
    const notice = rows[0]?.f.notice ?? noticeFor(outcome, model.settings.raw);
    const measures = OUTCOMES.filter((o) => live.some((f) => f.outcome === o.id && f.group !== 'focus' && f.group !== 'faded'));
    const tests = model.tests.filter((t) => t.kind === 'compare' && t.outcome === outcome && !isArchived(t) && t.start && t.start <= today);
    const label = lc(def.label);
    return (_jsxs("div", { class: "page", style: { maxWidth: '900px' }, children: [back, _jsxs("h1", { style: { fontSize: '22px' }, children: ["What changes your ", label] }), measures.length > 1 && (_jsx("div", { class: "chips", role: "group", "aria-label": "Measure", children: measures.map((o) => _jsx("a", { class: "chip", "aria-current": o.id === outcome ? 'page' : undefined, "aria-pressed": o.id === outcome ? 'true' : 'false', href: helpsHref(o.id), style: { display: 'inline-flex', alignItems: 'center' }, children: o.label }, o.id)) })), !rows.length && _jsxs("div", { class: "card muted", children: ["Nothing clearly changes ", label, " yet. Findings show up here once a habit is at least 90% sure to move it."] }), rows.length > 0 && (_jsxs("div", { class: "card stack", children: [_jsxs("div", { class: "between", children: [_jsx("h2", { style: { margin: 0 }, children: "Likely range" }), _jsxs("span", { class: "small muted", children: ["notice: ", amountText(notice, unit)] })] }), _jsx(Forest, { rows: rows, unit: unit, notice: notice }), _jsx("div", { class: "small muted", children: "Grey band: too small to notice. Solid: worth acting on. Faint: still building or real but small. Green helps, orange makes it worse." })] })), rows.length > 0 && (_jsxs("div", { class: "card", children: [_jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Change" }), _jsx("th", { class: "num", children: "Gain" }), _jsxs("th", { class: "num", children: ["\u2265 ", amountText(notice, unit)] }), _jsx("th", { children: "Status" })] }) }), _jsx("tbody", { children: rows.map((r) => (_jsxs("tr", { children: [_jsxs("td", { style: { whiteSpace: 'normal' }, children: [_jsx("a", { href: findingHref(r.f.key), children: _jsx("b", { children: r.f.habit.name }) }), _jsxs("div", { class: "small muted", children: [KIND_LABEL[r.f.kind], r.same.length > 0 && _jsxs(_Fragment, { children: [" \u00B7 same days as ", r.same.map((x) => lc(x.habit.name)).join(', ')] })] })] }), _jsx("td", { class: `num ${r.f.group === 'small' ? '' : r.f.helps ? 'good' : 'bad'}`, children: _jsx("b", { children: sizeText(r.f.gap, unit) }) }), _jsx("td", { class: "num", children: pct(r.f.pNotice) }), _jsx("td", { children: r.f.group === 'confirmed' ? 'Worth it' : GROUP_LABEL[r.f.group] })] }, r.f.key))) })] }) }), _jsx("div", { class: "small muted", children: "Gain against days without it, trend-adjusted and pulled back for luck. Habits done on mostly the same days are folded into the strongest one, so one thing isn't counted twice." })] })), tests.length > 0 && (_jsxs("div", { class: "card stack", children: [_jsxs("h2", { style: { margin: 0 }, children: ["Focused tests on ", label] }), tests.map((t) => {
                        const c = thenAndNow(t, model.testByDate, today, model.settings.raw)?.confidence;
                        return (_jsxs("a", { class: "between", href: `#/tests/${t.id}`, style: { color: 'inherit', gap: '10px' }, children: [_jsx("span", { children: t.name }), _jsx("span", { class: "small", children: c ? _jsxs(_Fragment, { children: [_jsx("b", { children: sizeText(c.gap, unit) }), " \u00B7 ", pct(c.pNotice), " noticeable"] }) : 'No read yet' })] }, t.id));
                    })] }))] }));
}
