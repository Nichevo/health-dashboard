import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { WHEN_FROM, WHEN_LABEL, doneCount, headsUp, todayTodo } from '../calc/today';
import { CheckInForm } from './CheckIn';
import { SuppNowList } from './Supplements';
import { MiniFast } from './Fast';
import { LearnList, learnRows } from './learnRows';
import { quickWater } from './DrinksCard';
// The blocks of the reorganised Today page, plus the "Right now" block that
// sits in the side menu on wide screens. Heads-up and To do read calc/today.
const Tick = ({ on }) => (_jsx("span", { class: `todo-dot${on ? ' on' : ''}`, "aria-hidden": "true", children: on && _jsx("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "3", children: _jsx("path", { d: "M5 12.5l4.5 4.5L19 7.5" }) }) }));
/** Only when something needs a look: BP over your limit, a rising early warning, unmatched sheet columns. */
export function HeadsUpCard({ model, compact }) {
    const list = headsUp(model, todayIso());
    if (!list.length)
        return null;
    return (_jsxs("div", { class: `heads-up${compact ? ' compact' : ''}`, children: [_jsxs("div", { class: "heads-up-label", children: ["Heads-up", compact ? ` · ${list.length}` : ''] }), list.map((h) => (_jsxs("a", { href: h.href, class: "between", style: { color: 'inherit', gap: '8px' }, children: [_jsxs("span", { children: [_jsx("b", { children: h.title }), compact ? '' : ` ${h.text}`] }), _jsx("span", { "aria-hidden": "true", children: "\u203A" })] }, h.key)))] }));
}
/** One "To do today" list, in morning, daytime and evening groups; a finished group folds to one line. */
export function TodoCard({ model }) {
    const app = useApp();
    const today = todayIso();
    const now = new Date();
    const hour = now.getHours();
    const items = todayTodo(model, today, hour, hour * 60 + now.getMinutes());
    const water = quickWater(model, app);
    const [open, setOpen] = useState(() => {
        // The supplements for now start open while something is left.
        const s = items.find((i) => i.action === 'supps' && !i.done && !i.later);
        return s ? s.key : null;
    });
    const [unfold, setUnfold] = useState(null);
    if (!items.length)
        return null;
    const { done, total } = doneCount(items);
    const toggle = (k) => setOpen(open === k ? null : k);
    const button = (it) => {
        if (it.action === 'checkin')
            return _jsx("button", { type: "button", class: `btn small-btn${it.done || open === it.key || it.later ? ' soft' : ' primary'}`, "aria-expanded": open === it.key, onClick: () => toggle(it.key), children: open === it.key ? 'Close' : it.done ? 'Edit' : it.cta });
        if (it.action === 'supps')
            return it.later && open !== it.key ? null : _jsx("button", { type: "button", class: "btn small-btn", "aria-expanded": open === it.key, onClick: () => toggle(it.key), children: open === it.key ? 'Hide' : 'Show' });
        if (it.action === 'water')
            return _jsxs("button", { type: "button", class: "btn small-btn", "aria-label": `Add ${water.button.name.toLowerCase()} ${water.button.ml} ml`, onClick: water.add, children: ["+ ", water.button.label] });
        if (it.action === 'review')
            return it.done ? null : _jsx("a", { class: "btn small-btn primary", href: "#/reviews/week", children: it.cta });
        if (it.done || !it.href || !it.cta)
            return null;
        return _jsx("a", { class: "btn small-btn", href: it.href, children: it.cta });
    };
    const row = (it) => (_jsxs("li", { class: it.later ? 'todo-later' : undefined, children: [_jsxs("div", { class: "todo-row", children: [_jsx(Tick, { on: it.done }), it.href && (!it.action || it.action === 'water') && (it.done || it.action === 'water') ? (_jsxs("a", { href: it.href, class: "todo-text", style: { color: 'inherit' }, children: [_jsx("div", { class: "todo-label", children: it.label }), _jsx("div", { class: "small muted", children: it.detail })] })) : (_jsxs("div", { class: "todo-text", children: [_jsx("div", { class: "todo-label", children: it.label }), _jsx("div", { class: "small muted", children: it.detail })] })), button(it)] }), it.action === 'checkin' && open === it.key && _jsx("div", { class: "todo-open", children: _jsx(CheckInForm, { model: model, date: today, part: it.part, onSaved: () => setOpen(null) }) }), it.action === 'supps' && open === it.key && _jsx("div", { class: "todo-open", children: _jsx(SuppNowList, { model: model, slot: it.slot }) })] }, it.key));
    const groups = ['morning', 'day', 'evening'].map((w) => ({ w, rows: items.filter((i) => (i.when ?? 'day') === w) })).filter((g) => g.rows.length);
    return (_jsxs("div", { class: "card todo", children: [_jsxs("div", { class: "between", children: [_jsx("b", { children: "To do today" }), _jsxs("span", { class: "small muted", style: { fontWeight: 600 }, children: [done, " of ", total, " done"] })] }), _jsx("div", { class: "todo-bar", role: "img", "aria-label": `${done} of ${total} done`, children: _jsx("div", { style: { width: `${total ? (done / total) * 100 : 0}%` } }) }), groups.map(({ w, rows }) => {
                const allDone = rows.every((r) => r.done || r.uncounted);
                const nowGroup = hour >= WHEN_FROM[w] && (w === 'evening' || hour < WHEN_FROM[w === 'morning' ? 'day' : 'evening']);
                const folded = allDone && unfold !== w && !rows.some((r) => open === r.key);
                return (_jsxs("div", { class: "todo-group", children: [_jsxs("div", { class: `todo-group-label${nowGroup ? ' now' : ''}`, children: [WHEN_LABEL[w], allDone ? ' · done' : nowGroup ? ' · now' : ''] }), folded ? (_jsxs("button", { type: "button", class: "todo-fold", onClick: () => setUnfold(w), children: [_jsx(Tick, { on: true }), _jsx("span", { class: "small muted", children: rows.map((r) => r.label.replace(/^Supplements · /, 'Supplements ')).join(' · ') })] })) : (_jsx("ul", { class: "plain todo-list", children: rows.map(row) }))] }, w));
            })] }));
}
/** Tests and findings on Today: only high-importance ones, at most 2; otherwise one line. */
export function LearnCard({ model }) {
    const today = todayIso();
    const rows = learnRows(model, today);
    if (!rows.length)
        return null;
    const high = rows.filter((r) => r.level === 'high').slice(0, 2);
    const running = rows.filter((r) => r.kind === 'Experiment' || r.kind === 'Test running').length;
    const rest = rows.length - high.length;
    return (_jsxs("div", { class: "card learn", children: [_jsxs("div", { class: "between", style: { padding: '6px 0 2px' }, children: [_jsx("b", { children: "Tests and findings" }), _jsx("a", { class: "small", href: "#/insights", style: { fontWeight: 600 }, children: "All \u203A" })] }), high.length ? _jsx(LearnList, { rows: high }) : (_jsx("div", { class: "small muted", style: { padding: '6px 0' }, children: [running ? `${running} running` : '', 'nothing important new'].filter(Boolean).join(' · ') })), high.length > 0 && rest > 0 && _jsxs("div", { class: "small muted", style: { paddingTop: '8px' }, children: [rest, " more, lower importance, on Insights."] })] }));
}
/** Wide screens: heads-up, the fast, to-dos and supplements in the side menu, on every page. */
export function RightNow() {
    const app = useApp();
    const { model } = app;
    if (!model)
        return null;
    const today = todayIso();
    const now = new Date();
    const hour = now.getHours();
    const all = todayTodo(model, today, hour, hour * 60 + now.getMinutes());
    const water = quickWater(model, app);
    const { done, total } = doneCount(all);
    // Every To do row, grouped like Today, so each one can be tapped from here.
    const groups = ['morning', 'day', 'evening'].map((w) => ({ w, rows: all.filter((i) => (i.when ?? 'day') === w) })).filter((g) => g.rows.length);
    const hrefOf = (it) => it.action === 'checkin' ? `#/quick/checkin${it.part ? `/${it.part}` : ''}`
        : it.action === 'supps' ? '#/supplements'
            : it.action === 'review' ? '#/reviews/week'
                : it.href ?? '#/today';
    return (_jsxs("div", { class: "right-now", "aria-label": "Right now", children: [_jsx("div", { class: "right-now-label", children: "Right now" }), _jsx(HeadsUpCard, { model: model, compact: true }), _jsx(MiniFast, { model: model }), _jsxs("div", { class: "rn-box", children: [_jsxs("div", { class: "between small", style: { fontWeight: 600 }, children: [_jsx("span", { children: "To do today" }), _jsxs("span", { class: "muted", children: [done, " of ", total] })] }), groups.map(({ w, rows }) => (_jsxs("div", { children: [groups.length > 1 && _jsx("div", { class: "rn-group", children: WHEN_LABEL[w] }), rows.map((it) => (_jsxs("div", { class: "between", style: { gap: '6px' }, children: [_jsxs("a", { class: `rn-row${it.later && !it.done ? ' rn-later' : ''}`, href: hrefOf(it), style: { color: 'inherit', flex: 1, minWidth: 0 }, children: [_jsx(Tick, { on: it.done }), _jsxs("span", { class: it.done ? 'muted' : '', children: [it.label, it.later && !it.done && _jsxs("span", { class: "small muted", children: [" \u00B7 ", it.later] })] })] }), it.action === 'water' && _jsxs("button", { type: "button", class: "btn small-btn", "aria-label": `Add ${water.button.name.toLowerCase()} ${water.button.ml} ml`, onClick: water.add, children: ["+", water.button.ml] })] }, it.key)))] }, w)))] })] }));
}
