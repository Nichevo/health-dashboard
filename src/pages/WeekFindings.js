import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { IMPORTANCE_RANK, findingImportance } from '../calc/importance';
import { amountText, sizeText } from '../calc/effect';
import { MINI_DAYS, miniChart, weekLines } from '../calc/weekFindings';
import { findingHref } from './Findings';
import { shortDate } from '../ui/format';
// The findings that moved this week, on the weekly summary: one line per
// habit, grouped by what it affects, with a 14-day mini chart under each.
const PER_AREA = 2;
/** An average in the outcome's unit; weight changes keep their sign. */
const avgText = (v, unit, signed) => (v == null ? '–' : signed ? sizeText(v, unit) : amountText(v, unit));
function MiniChart({ model, line, today, faded }) {
    const c = miniChart(model.testByDate, line, today);
    const f = line.lead;
    const signed = f.outcome.startsWith('weight_change');
    const vals = c.days.map((d) => d.value).filter((v) => v != null);
    const W = 280;
    const H = 44;
    const bw = W / MINI_DAYS;
    let bars = null;
    let base = H;
    if (vals.length) {
        if (signed) {
            const m = Math.max(...vals.map(Math.abs), 1e-6);
            base = H / 2;
            bars = c.days.map((d, i) => {
                if (d.value == null)
                    return null;
                const h = Math.max(1.5, (Math.abs(d.value) / m) * (H / 2 - 2));
                return _jsx("rect", { x: i * bw + 2, y: d.value > 0 ? base - h : base, width: bw - 4, height: h, rx: 1.5, class: `mini-bar m${d.mark}` }, d.date);
            });
        }
        else {
            const hi = Math.max(...vals);
            const lo = Math.min(...vals);
            const floor = lo - (hi - lo || Math.abs(hi) || 1) * 0.35;
            bars = c.days.map((d, i) => {
                if (d.value == null)
                    return null;
                const h = Math.max(2, ((d.value - floor) / (hi - floor || 1)) * (H - 2));
                return _jsx("rect", { x: i * bw + 2, y: H - h, width: bw - 4, height: h, rx: 1.5, class: `mini-bar m${d.mark}` }, d.date);
            });
        }
    }
    const pair = line.habits.length > 1;
    const name = (i) => (pair ? line.habits[i].habit.name : 'with');
    if (!vals.length)
        return _jsxs("div", { class: "small muted", children: [f.outcomeLabel.replace(/ \(FatSecret\)/, ''), ": ", c.thin?.toLowerCase(), "."] });
    return (_jsxs("div", { class: `mini${faded ? ' faded' : ''}`, children: [_jsxs("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", role: "img", "aria-label": `${f.outcomeLabel}, last 2 weeks, days with the habit highlighted`, children: [_jsx("line", { x1: 0, x2: W, y1: base, y2: base, class: "mini-base" }), bars] }), _jsxs("div", { class: "mini-axis small muted", children: [_jsx("span", { children: shortDate(c.days[0]?.date) }), _jsx("span", { children: f.outcomeLabel.replace(/ \(FatSecret\)/, '') }), _jsx("span", { children: shortDate(c.days[c.days.length - 1]?.date) })] }), c.thin ? (_jsxs("div", { class: "small muted", children: [c.thin, "."] })) : (_jsxs("div", { class: "mini-key small muted", children: [_jsxs("span", { children: [_jsx("i", { class: "key m1", "aria-hidden": "true" }), name(0), ": ", _jsx("b", { children: avgText(c.avg.with1, f.unit, signed) }), " (", c.n.with1, " ", c.n.with1 === 1 ? 'day' : 'days', ")"] }), pair && _jsxs("span", { children: [_jsx("i", { class: "key m2", "aria-hidden": "true" }), name(1), ": ", _jsx("b", { children: avgText(c.avg.with2, f.unit, signed) }), " (", c.n.with2, ")"] }), c.n.without > 0 && _jsxs("span", { children: [_jsx("i", { class: "key m0", "aria-hidden": "true" }), pair ? 'neither' : 'without', ": ", _jsx("b", { children: avgText(c.avg.without, f.unit, signed) })] })] }))] }));
}
function Line({ model, line, today }) {
    const faded = line.group === 'faded';
    const pair = line.habits.length > 1;
    return (_jsxs("li", { class: `wf-line${faded ? ' faded' : ''}`, children: [_jsxs("a", { href: findingHref(line.lead.key), class: "wf-name", children: [line.habits.map((h) => h.habit.name).join(' / '), line.onOff && _jsx("span", { class: "wf-tag onoff", children: "on and off" })] }), line.habits.map((h) => (_jsxs("div", { class: "wf-effects small", children: [pair && _jsxs("div", { class: "wf-sub", children: [_jsx("i", { class: `key m${h.mark}`, "aria-hidden": "true" }), h.habit.name] }), h.effects.map((e) => (_jsxs("a", { href: findingHref(e.f.key), class: "wf-effect", children: [_jsx("span", { children: e.what }), _jsx("span", { class: "wf-gap", children: sizeText(e.gap, e.f.unit) }), !faded && _jsx("span", { class: `wf-tag ${e.helps ? 'helps' : 'worse'}`, children: e.helps ? 'helps' : 'worse' })] }, e.f.key)))] }, h.habit.name))), line.fadedWhy && _jsxs("div", { class: "small muted", children: ["Faded: ", line.fadedWhy.charAt(0).toLowerCase() + line.fadedWhy.slice(1), "."] }), _jsx(MiniChart, { model: model, line: line, today: today, faded: faded })] }));
}
function Areas({ model, groups, today, all }) {
    return (_jsx(_Fragment, { children: groups.map((g) => {
            const shown = all ? g.lines : g.lines.slice(0, PER_AREA);
            const more = g.lines.length - shown.length;
            return (_jsxs("div", { class: "wf-area", children: [_jsxs("div", { class: "wf-area-head", children: [_jsx("span", { children: g.area }), _jsx("span", { children: g.lines.length })] }), _jsx("ul", { class: "plain", children: shown.map((l) => _jsx(Line, { model: model, line: l, today: today }, l.id)) }), more > 0 && _jsxs("div", { class: "small muted wf-more", children: ["+", more, " more"] })] }, g.area));
        }) }));
}
export function WeekFindings({ model, news, live, today }) {
    const [all, setAll] = useState(false);
    const [showObvious, setShowObvious] = useState(false);
    if (!news.length)
        return null;
    if (!live)
        return _jsxs("div", { class: "small muted wf-wait", children: [news.length, " findings moved this week. Working them out\u2026"] });
    const rankOf = (f, rec) => IMPORTANCE_RANK[findingImportance(f.key, rec.group, rec.importance, model.settings).level];
    const w = weekLines(news, live, rankOf, model.testByDate, today);
    const lines = (gs) => gs.reduce((s, g) => s + g.lines.length, 0);
    const nConfirmed = lines(w.confirmed);
    const nFaded = lines(w.faded);
    const hidden = w.confirmed.reduce((s, g) => s + Math.max(0, g.lines.length - PER_AREA), 0);
    if (!nConfirmed && !nFaded && !w.obvious.length)
        return null;
    return (_jsxs("div", { class: "wf", children: [nConfirmed > 0 && (_jsxs(_Fragment, { children: [_jsxs("div", { class: "wf-head", children: [_jsx("b", { children: "Now worth acting on" }), _jsxs("span", { class: "status-pill good", children: [nConfirmed, " this week"] })] }), _jsx(Areas, { model: model, groups: w.confirmed, today: today, all: all }), hidden > 0 && _jsx("button", { type: "button", class: "btn wf-all", onClick: () => setAll(!all), children: all ? 'Show fewer' : `Show all ${nConfirmed}` })] })), nFaded > 0 && (_jsxs("details", { class: "wf-faded", children: [_jsxs("summary", { children: [_jsxs("span", { children: [_jsx("b", { children: "Faded" }), " ", _jsxs("span", { class: "muted", children: ["\u00B7 ", nFaded, " no longer hold up"] })] }), _jsx("span", { "aria-hidden": "true", class: "muted", children: "\u25B8" })] }), _jsx(Areas, { model: model, groups: w.faded, today: today, all: true })] })), w.obvious.length > 0 && (_jsxs("div", { class: "wf-obvious small muted", children: [w.obvious.length, " obvious ", w.obvious.length === 1 ? 'one' : 'ones', " left out (food explaining food, like calories that day).", ' ', _jsx("button", { type: "button", class: "link", onClick: () => setShowObvious(!showObvious), children: showObvious ? 'Hide' : 'Show' }), showObvious && _jsx("ul", { class: "plain", children: w.obvious.map((l) => _jsx(Line, { model: model, line: l, today: today }, l.id)) })] }))] }));
}
