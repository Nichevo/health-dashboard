import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import { fmtAmount, vsPlan } from '../data/supplements';
import { splitTake, unitWord } from '../data/bottles';
import { SLOT_LABEL, SLOT_ORDER, amountStep, keyOf } from '../calc/supplements';
import { recentTakes } from '../calc/suppRecent';
// "Last 2 days" on the Supplements page: every take from today and yesterday
// with its time, so a wrong one can be fixed (date, time, amount, slot) or
// deleted. A bottle tick is one line and is changed as a whole.
const SHOWN = 8;
const dayLabel = (d, today) => {
    const s = new Date(`${d}T12:00:00`).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });
    return d === today ? `Today, ${s}` : d === addDays(today, -1) ? `Yesterday, ${s}` : s;
};
const strip = ({ row: _row, ...t }) => t;
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
function summary(g) {
    if (!g.bottle)
        return '';
    const parts = g.rows.map((r) => (r.amount != null ? `${r.name} ${fmtAmount(r.amount, r.unit)}` : r.name));
    return parts.length > 3 ? `${parts.slice(0, 2).join(', ')} + ${parts.length - 2} more` : parts.join(', ');
}
export function RecentTakesCard({ model }) {
    const today = todayIso();
    const [all, setAll] = useState(false);
    const [edit, setEdit] = useState(null);
    const groups = recentTakes(model.supps.log, [today, addDays(today, -1)]);
    if (!groups.length)
        return null;
    const shown = all ? groups : groups.slice(0, SHOWN);
    const days = [...new Set(shown.map((g) => g.date))];
    const per = (g) => model.supps.bottles.find((b) => keyOf(b.name) === keyOf(g.bottle))?.per ?? 'pill';
    return (_jsxs(_Fragment, { children: [_jsx("h2", { style: { margin: '8px 0 0', fontSize: '18px' }, children: "Last 2 days" }), _jsx("div", { class: "small muted", children: "Tap one to fix the time, amount or slot, or to delete it." }), _jsxs("div", { class: "card", style: { padding: '4px 14px' }, children: [days.map((d) => (_jsxs("div", { children: [_jsx("div", { class: "supp-slot-label", style: { padding: '10px 0 2px' }, children: dayLabel(d, today) }), shown.filter((g) => g.date === d).map((g, i) => (_jsxs("button", { type: "button", class: "recent-take", onClick: () => setEdit(g), children: [_jsx("span", { class: "recent-time", children: g.time || '--:--' }), _jsxs("span", { style: { minWidth: 0, flex: 1 }, children: [_jsx("span", { style: { fontWeight: 600 }, children: g.title }), _jsxs("span", { class: "small muted", children: [" \u00B7 ", g.bottle ? unitWord(g.pills ?? 1, per(g)) : g.rows[0].amount != null ? fmtAmount(g.rows[0].amount, g.rows[0].unit) : 'ticked'] }), g.twice && _jsx("span", { class: "status-pill warn", style: { marginLeft: '6px' }, children: "logged twice" }), g.alsoBottle && _jsx("span", { class: "status-pill warn", style: { marginLeft: '6px' }, children: "also from a bottle" }), _jsx("span", { class: "small muted", style: { display: 'block' }, children: [g.slot, summary(g)].filter(Boolean).join(' · ') })] }), _jsx("span", { "aria-hidden": "true", class: "muted", children: "\u203A" })] }, `${g.time}${g.title}${i}`)))] }, d))), groups.length > SHOWN && _jsx("button", { type: "button", class: "btn small-btn", style: { margin: '8px 0' }, onClick: () => setAll(!all), children: all ? 'Show fewer' : `Show ${groups.length - SHOWN} more` })] }), edit && _jsx(EditTake, { model: model, g: edit, onClose: () => setEdit(null) })] }));
}
function EditTake({ model, g, onClose }) {
    const { supp, toast } = useApp();
    const today = todayIso();
    const items = model.supps.items;
    const find = (name) => items.find((i) => i.key === keyOf(name));
    const found = g.bottle ? model.supps.bottles.find((b) => keyOf(b.name) === keyOf(g.bottle)) : undefined;
    const bottle = found && found.ings.length ? found : null;
    const first = g.rows[0];
    const it = find(first.name);
    const [date, setDate] = useState(g.date);
    const [time, setTime] = useState(g.time);
    const [slot, setSlot] = useState(g.slot);
    const [count, setCount] = useState(g.pills ?? 1);
    const [amount, setAmount] = useState(first.amount);
    const [busy, setBusy] = useState(false);
    const slots = [...new Set([...SLOT_ORDER.map((s) => SLOT_LABEL[s]), g.slot].filter(Boolean))];
    const dates = [today, addDays(today, -1), addDays(today, -2)];
    if (!dates.includes(g.date))
        dates.push(g.date);
    const step = it ? amountStep(it) : 1;
    const unit = first.unit;
    const newTakes = () => {
        const base = { date, time, slot, source: 'App' };
        if (g.bottle) {
            if (bottle) {
                return splitTake(bottle, count, (n) => find(n)?.unit ?? '').map((p) => {
                    const item = find(p.name);
                    const old = g.rows.find((r) => keyOf(r.name) === keyOf(p.name));
                    return { ...base, name: old?.name ?? item?.name ?? p.name, amount: p.amount, unit: p.unit, pills: count, vsPlan: item ? vsPlan(p.amount, p.unit, item.range) : '', note: old?.note ?? '', bottle: g.bottle };
                });
            }
            // The bottle is gone from the bottles tab: scale what was logged.
            const k = count / (g.pills || 1);
            return g.rows.map((r) => {
                const a = r.amount != null ? Math.round(r.amount * k * 1000) / 1000 : null;
                const item = find(r.name);
                return { ...strip(r), ...base, amount: a, pills: count, vsPlan: item ? vsPlan(a, r.unit, item.range) : r.vsPlan };
            });
        }
        return [{ ...strip(first), ...base, amount, pills: it?.pill && amount != null ? Math.round((amount / it.pill) * 100) / 100 : first.pills, vsPlan: it && amount != null ? vsPlan(amount, unit, it.range) : first.vsPlan }];
    };
    /** Tracking x: off on the old day for anything with no other take left there; on for the new day. */
    const xMarks = (takes) => {
        const marks = [];
        const mine = new Set(g.rows);
        const moved = takes.length === 0 || date !== g.date;
        if (moved) {
            for (const r of g.rows) {
                const col = find(r.name)?.column?.name;
                if (!col || marks.some((m) => m.column === col && !m.on))
                    continue;
                const left = model.supps.log.some((t) => t.date === g.date && !mine.has(t) && find(t.name)?.column?.name === col);
                if (!left && model.byDate.get(g.date)?.supps[col])
                    marks.push({ column: col, on: false, date: g.date });
            }
        }
        for (const t of takes) {
            const col = find(t.name)?.column?.name;
            if (col && !model.byDate.get(t.date)?.supps[col] && !marks.some((m) => m.column === col && m.on))
                marks.push({ column: col, on: true, date: t.date });
        }
        return marks;
    };
    const send = async (takes) => {
        setBusy(true);
        const op = { kind: 'edit', id: newId(), date, old: g.rows.map(strip), takes };
        onClose();
        try {
            await supp(op, xMarks(takes));
            toast(takes.length ? `${g.title}: fixed` : `${g.title}: deleted`);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
    };
    const timeOk = /^\d{1,2}:\d{2}$/.test(time);
    const per = found?.per ?? 'pill';
    return (_jsx("div", { class: "supp-sheet", role: "dialog", "aria-modal": "true", "aria-label": `Fix ${g.title}`, onClick: (e) => { if (e.target === e.currentTarget)
            onClose(); }, children: _jsxs("div", { class: "supp-sheet-body stack", children: [_jsxs("div", { children: [_jsx("div", { style: { fontSize: '18px', fontWeight: 700 }, children: g.title }), _jsxs("div", { class: "small muted", children: ["Logged ", dayLabel(g.date, today), " at ", g.time || 'no time', g.bottle ? ` · ${g.rows.map((r) => r.name).join(', ')}` : ''] })] }), _jsxs("div", { class: "row", style: { gap: '10px' }, children: [_jsxs("label", { class: "field", style: { flex: 1 }, children: ["Date", _jsx("select", { value: date, onChange: (e) => setDate(e.target.value), children: dates.map((d) => _jsx("option", { value: d, children: dayLabel(d, today) }, d)) })] }), _jsxs("label", { class: "field", style: { flex: 1 }, children: ["Time taken", _jsx("input", { type: "time", value: time, onInput: (e) => setTime(e.target.value) })] })] }), g.bottle ? (_jsxs("div", { class: "supp-stepper", children: [_jsx("button", { class: "btn", type: "button", "aria-label": "Fewer", onClick: () => setCount(Math.max(1, count - 1)), children: "\u2212" }), _jsxs("div", { style: { textAlign: 'center' }, children: [_jsx("div", { class: "supp-amount-big", children: unitWord(count, per) }), _jsx("div", { class: "small muted", children: bottle ? 'Each ingredient is worked out again' : 'Amounts scale with the count' })] }), _jsx("button", { class: "btn", type: "button", "aria-label": "More", onClick: () => setCount(count + 1), children: "+" })] })) : amount != null ? (_jsxs("div", { class: "supp-stepper", children: [_jsx("button", { class: "btn", type: "button", "aria-label": "Less", onClick: () => setAmount(Math.max(step, Math.round((amount - step) * 1000) / 1000)), children: "\u2212" }), _jsxs("div", { style: { textAlign: 'center' }, children: [_jsx("div", { class: "supp-amount-big", children: fmtAmount(amount, unit) }), it?.usual != null && _jsxs("div", { class: "small muted", children: ["Usual ", fmtAmount(it.usual, it.unit)] })] }), _jsx("button", { class: "btn", type: "button", "aria-label": "More", onClick: () => setAmount(Math.round((amount + step) * 1000) / 1000), children: "+" })] })) : null, _jsxs("label", { class: "field", children: ["Slot", _jsx("select", { value: slot, onChange: (e) => setSlot(e.target.value), children: slots.map((s) => _jsx("option", { value: s, children: s }, s)) })] }), _jsx("div", { class: "small muted", children: "Deleting also clears the Tracking x for a supplement with no other take that day." }), _jsxs("div", { class: "supp-sheet-actions", children: [_jsx("button", { class: "btn danger", type: "button", disabled: busy, onClick: () => send([]), children: "Delete" }), _jsx("button", { class: "btn primary", type: "button", disabled: busy || !timeOk, onClick: () => send(newTakes()), children: "Save" })] })] }) }));
}
