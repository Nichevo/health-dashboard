import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useApp } from '../state';
import { RECENT_DAYS } from '../data/store';
import { todayIso } from '../data/dates';
import { ROADMAP_COLUMNS } from '../data/roadmap';
import { buildStatus } from '../calc/status';
const LEVEL_LABEL = { ok: 'Fine', due: 'Due', late: 'Behind', info: 'Note' };
function Row({ r }) {
    const body = (_jsxs(_Fragment, { children: [_jsx("span", { class: `dot ${r.level}`, role: "img", "aria-label": LEVEL_LABEL[r.level] }), _jsxs("div", { class: "grow", children: [_jsx("div", { children: r.label }), _jsx("div", { class: "small muted", children: r.how })] }), _jsxs("div", { class: "end", children: [_jsx("div", { class: `val ${r.level}`, children: r.value }), r.sub && _jsx("div", { class: "small muted", children: r.sub })] })] }));
    return r.href ? _jsx("a", { class: "status-row", href: r.href, children: body }) : _jsx("div", { class: "status-row", children: body });
}
export function StatusPage() {
    const { model, loading, refreshAll } = useApp();
    if (!model)
        return _jsxs("div", { class: "page", children: [_jsx("h1", { children: "Status" }), _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." })] });
    const st = buildStatus(model, todayIso());
    const tabName = model.settings.tabs.roadmap;
    return (_jsxs("div", { class: "page", style: { maxWidth: '720px' }, children: [_jsx("a", { href: "#/setup", style: { fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }, children: "\u2039 Settings" }), _jsxs("div", { children: [_jsx("h1", { children: "Status" }), _jsx("p", { class: "muted", style: { margin: 0 }, children: "What needs updating, what's missing, and what's planned." })] }), _jsxs("div", { class: "card", children: [_jsxs("div", { class: "card-title", children: [_jsx("h2", { children: "Needs updating" }), _jsx("span", { class: "small muted", children: st.toDo ? `${st.toDo} to do` : 'All up to date' })] }), st.updates.length ? st.updates.map((r) => _jsx(Row, { r: r }, r.key)) : _jsx("div", { class: "small muted", children: "Nothing to track yet." }), _jsx("div", { class: "small muted", style: { marginTop: '8px' }, children: "How often each one is expected is set under Status reminders in Settings." })] }), _jsxs("div", { class: "card", children: [_jsxs("div", { class: "card-title", children: [_jsx("h2", { children: "Missing" }), _jsx("span", { class: "small muted", children: st.missing.length ? `${st.missing.length}` : 'Nothing' })] }), st.missing.length ? st.missing.map((r) => _jsx(Row, { r: r }, r.key)) : _jsx("div", { class: "small muted", children: "Nothing missing." })] }), _jsx(SheetReads, { model: model, loading: loading, refreshAll: refreshAll }), _jsxs("div", { class: "card", children: [_jsxs("div", { class: "card-title", children: [_jsx("h2", { children: "Planned" }), _jsxs("span", { class: "small muted", children: ["from the ", tabName, " tab"] })] }), !st.roadmapTab ? (_jsxs("p", { class: "small", style: { margin: 0 }, children: ["Add a tab called ", _jsx("b", { children: tabName }), " to your sheet with the columns ", ROADMAP_COLUMNS.join(', '), ". Status can be Next, Later, Idea or Done. Each row shows up here."] })) : !st.planned.length ? (_jsxs("div", { class: "small muted", children: ["Nothing planned yet. Add rows to the ", tabName, " tab."] })) : (st.planned.map((p) => (_jsxs("div", { class: "status-row", children: [_jsx("span", { class: "dot plan", "aria-hidden": "true" }), _jsxs("div", { class: "grow", children: [_jsx("div", { children: p.item }), _jsx("div", { class: "small muted", children: [p.area, p.notes].filter(Boolean).join(' · ') })] }), _jsx("div", { class: "end", children: _jsx("div", { class: "val", children: p.status || '–' }) })] }, p.item)))), st.done.length > 0 && (_jsxs("details", { style: { marginTop: '8px' }, children: [_jsxs("summary", { class: "small", children: ["Done (", st.done.length, ")"] }), _jsx("ul", { class: "small", style: { margin: '6px 0 0', paddingLeft: '18px' }, children: st.done.map((d) => _jsxs("li", { children: [d.item, d.area ? _jsxs("span", { class: "muted", children: [" \u00B7 ", d.area] }) : null] }, d.item)) })] }))] })] }));
}
const kb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** How the last refresh went, and a button to read every row again. */
function SheetReads({ model, loading, refreshAll }) {
    const r = model.snapshot.lastRead;
    const full = model.snapshot.fullReadAt;
    return (_jsxs("div", { class: "card", children: [_jsx("div", { class: "card-title", children: _jsx("h2", { children: "Reading your sheet" }) }), r ? (_jsxs("div", { class: "small", children: ["Last refresh at ", clock(r.at), ": ", r.kind === 'full' ? 'every row' : `the last ${RECENT_DAYS} days`, ", ", kb(r.bytes), " in ", secs(r.ms), "."] })) : _jsx("div", { class: "small muted", children: "No refresh measured yet." }), _jsxs("div", { class: "small muted", style: { marginTop: '4px' }, children: ["Older rows come from the copy on this device. Every row is read again once a day", full ? ` (last at ${clock(full)})` : '', "."] }), _jsx("button", { class: "btn", style: { marginTop: '8px' }, onClick: () => void refreshAll(), disabled: loading, children: loading ? 'Reading…' : 'Reload everything' })] }));
}
