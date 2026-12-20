import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { takesReplaced } from '../data/store';
import { addDays, formatShort, todayIso } from '../data/dates';
import { Tile } from '../ui/Tile';
import { STATUS_LABEL, fmtAmount, vsPlan } from '../data/supplements';
import { suppNow } from '../calc/today';
import { bottlesFor, countsForSeveral, expiryState, forNames, splitTake, unitWord } from '../data/bottles';
import { BottlesPage, NewBottlePage, leftIn } from './Bottles';
import { RecentTakesCard } from './SuppRecent';
import { SLOT_LABEL, SLOT_ORDER, amountStep, dueOn, keyOf, ruleLabel, suppStats, todayView } from '../calc/supplements';
// Supplements: the Today card (due vs taken, tap to take your usual amount,
// tap the amount to change it), My supplements (Taking / As needed / Paused)
// and one supplement's page. Ticks go to the Supplement log tab and the usual
// x in Tracking; statuses and usual amounts go to the Supplement list tab.
const nowHm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const dayShort = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });
const pills = (n) => { const v = Math.round(n * 100) / 100; return `${v} ${v === 1 ? 'pill' : 'pills'}`; };
const href = (it) => `#/supplements/${encodeURIComponent(it.name)}`;
/**
 * The bottle a tick uses. Bottles where this is the main supplement come first
 * (the one you used last, else the newest), so a mixed tablet that also holds
 * some of it doesn't take over; otherwise any open bottle that counts for it.
 */
export function currentBottle(model, it) {
    const open = bottlesFor(model.supps.bottles, it.name).filter((b) => !b.finished);
    if (!open.length)
        return null;
    const lastOf = (set) => {
        const names = new Set(set.map((b) => keyOf(b.name)));
        const last = [...model.supps.log].reverse().find((t) => t.bottle && keyOf(t.name) === it.key && names.has(keyOf(t.bottle)))?.bottle;
        return last ? set.find((b) => keyOf(b.name) === keyOf(last)) : undefined;
    };
    const main = open.filter((b) => keyOf(forNames(b)[0] ?? '') === it.key);
    return lastOf(main) ?? main[0] ?? lastOf(open) ?? open[0];
}
export function useTicks() {
    const { model, supp, toast } = useApp();
    const today = todayIso();
    const run = async (f) => {
        try {
            await f();
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
    };
    const takesFor = (it) => (model?.supps.log ?? []).filter((t) => t.date === today && keyOf(t.name) === it.key);
    const xOn = (it) => !!(it.column && model?.byDate.get(today)?.supps[it.column.name]);
    const take = (it, slot, amount, unit) => run(async () => {
        const t = {
            date: today, time: nowHm(), name: it.name, amount, unit,
            pills: it.pill && amount != null ? Math.round((amount / it.pill) * 100) / 100 : null,
            slot: SLOT_LABEL[slot], vsPlan: vsPlan(amount, unit, it.range), source: 'App', note: '',
        };
        await supp({ kind: 'take', take: t }, it.column && !xOn(it) ? { column: it.column.name, on: true } : undefined);
    });
    const items = model?.supps.items ?? [];
    const find = (name) => items.find((i) => i.key === keyOf(name));
    /**
     * `n` capsules (or tablets…) of a bottle: one log row per supplement it holds,
     * and the Tracking x for every supplement the bottle counts for. It replaces
     * this slot's earlier take of the same bottle, or of another bottle that is
     * only for this supplement; takes from mixed bottles stay and add up.
     */
    const takeBottle = (it, slot, b, n) => run(async () => {
        const label = SLOT_LABEL[slot];
        const takes = splitTake(b, n, (name) => find(name)?.unit ?? '').map((p) => {
            const item = find(p.name);
            return {
                date: today, time: nowHm(), name: keyOf(p.name) === it.key ? it.name : item?.name ?? p.name, amount: p.amount, unit: p.unit,
                pills: n, slot: label, vsPlan: item ? vsPlan(p.amount, p.unit, item.range) : '', source: 'App', note: '', bottle: b.name,
            };
        });
        const swap = bottlesFor(model?.supps.bottles ?? [], it.name).filter((x) => !countsForSeveral(x)).map((x) => x.name);
        const covers = [it, ...forNames(b).map(find)].filter((x, i, a) => !!x && a.findIndex((y) => y?.key === x.key) === i);
        const xs = covers.filter((x) => x.column && !xOn(x)).map((x) => ({ column: x.column.name, on: true }));
        await supp({ kind: 'takes', date: today, slot: label, clear: [it.name], bottles: [...new Set([b.name, ...swap])], takes }, xs);
    });
    /** Your usual: from the current bottle when there is one, else the usual amount. */
    const takeUsual = (it, slot) => {
        const b = model ? currentBottle(model, it) : null;
        return b ? takeBottle(it, slot, b, b.usual) : take(it, slot, it.usual, it.unit);
    };
    const untake = (it, slot) => run(async () => {
        const label = slot ? SLOT_LABEL[slot] : '';
        const others = takesFor(it).filter((t) => label && t.slot !== label);
        const fromBottle = takesFor(it).filter((t) => t.bottle && (!label || t.slot === label));
        if (fromBottle.length) {
            // Unticking a bottle take removes the whole tablet (every supplement it
            // logged), and the x of each supplement it counted for that has nothing else today.
            const used = [...new Set(fromBottle.map((t) => t.bottle))];
            const slots = [...new Set(takesFor(it).filter((t) => !label || t.slot === label).map((t) => t.slot))];
            const ops = slots.map((s) => ({ kind: 'takes', date: today, slot: s, clear: [it.name], bottles: used, takes: [] }));
            const gone = ops.map(takesReplaced);
            const left = (model?.supps.log ?? []).filter((t) => t.date === today && !gone.some((g) => g(t)));
            const bottles = model?.supps.bottles ?? [];
            const covers = [it, ...used.flatMap((n) => bottles.filter((b) => keyOf(b.name) === keyOf(n)).flatMap(forNames)).map(find)]
                .filter((x, i, a) => !!x && a.findIndex((y) => y?.key === x.key) === i);
            const xOff = covers.filter((x) => x.column && xOn(x) && !left.some((t) => keyOf(t.name) === x.key)).map((x) => ({ column: x.column.name, on: false }));
            for (let i = 0; i < ops.length; i++)
                await supp(ops[i], i === ops.length - 1 ? xOff : undefined);
            return;
        }
        await supp({ kind: 'untake', date: today, name: it.name, slot: others.length ? label : '' }, it.column && xOn(it) && !others.length ? { column: it.column.name, on: false } : undefined);
    });
    /** Take all in a slot: a bottle that counts for several supplements ticks them together, so they aren't ticked twice. */
    const takeAll = (rows, slot) => {
        const done = new Set();
        for (const r of rows) {
            if (done.has(r.item.key))
                continue;
            const b = model ? currentBottle(model, r.item) : null;
            for (const n of b ? forNames(b) : [])
                done.add(keyOf(n));
            void takeUsual(r.item, slot);
        }
    };
    return { take, takeBottle, takeUsual, takeAll, untake };
}
// ---------- Today ----------
export function SuppTodayCard({ model }) {
    const today = todayIso();
    const { takeUsual, takeAll, untake } = useTicks();
    const [edit, setEdit] = useState(null);
    const items = model.supps.items;
    if (!items.length)
        return null;
    const v = todayView(items, model.supps.log, model.byDate.get(today), today);
    if (!v.due && !v.needed.length && !v.later.length) {
        return (_jsxs("a", { class: "card between", href: "#/supplements", style: { color: 'inherit' }, children: [_jsxs("span", { children: [_jsx("b", { children: "Supplements" }), _jsx("br", {}), _jsx("span", { class: "small muted", children: "Nothing set to Taking. Tap to choose what you take." })] }), _jsx("span", { "aria-hidden": "true", children: "\u203A" })] }));
    }
    const left = v.due - v.done;
    return (_jsxs("div", { class: "card supp-card", children: [_jsx("div", { class: "between", children: _jsx("h2", { style: { margin: 0, fontSize: '17px' }, children: "Supplements" }) }), v.due > 0 && (_jsxs("div", { children: [_jsxs("div", { class: "between small", style: { margin: '8px 0 6px' }, children: [_jsxs("span", { children: [_jsxs("b", { children: [v.done, " of ", v.due] }), " due today taken"] }), _jsx("span", { class: "muted", children: left === 0 ? 'All done' : `${left} still due` })] }), _jsx("div", { class: "supp-bar", role: "img", "aria-label": `${v.done} of ${v.due} taken`, children: _jsx("div", { style: { width: `${(v.done / v.due) * 100}%` } }) })] })), v.slots.map(({ slot, rows }) => {
                const open = rows.filter((r) => !r.taken);
                return (_jsxs("div", { class: "supp-slot", children: [_jsxs("div", { class: "between", children: [_jsx("span", { class: "supp-slot-label", children: SLOT_LABEL[slot] }), open.length > 1 && _jsx("button", { class: "btn small-btn", onClick: () => takeAll(open, slot), children: "Take all" })] }), rows.map((r) => _jsx(SuppRow, { model: model, r: r, onToggle: () => (r.taken ? untake(r.item, r.xOnly ? null : slot) : takeUsual(r.item, slot)), onEdit: () => setEdit(r) }, r.item.key + slot))] }, slot));
            }), v.warnings.map((w) => _jsx("div", { class: "banner warn small", children: w }, w)), v.later.length > 0 && (_jsxs("div", { class: "supp-slot", children: [_jsx("span", { class: "supp-slot-label", children: "Not due today" }), v.later.map(({ item, next }) => (_jsxs("a", { class: "supp-later", href: href(item), children: [_jsxs("span", { children: [_jsx("b", { children: item.name }), _jsx("br", {}), _jsxs("span", { class: "small muted", children: [ruleLabel(item.rule), item.takenDays.length ? ` · last ${dayShort(item.takenDays[item.takenDays.length - 1])}` : ''] })] }), _jsx("span", { class: "small", style: { fontWeight: 600 }, children: next ? `Next ${dayShort(next)}` : '' })] }, item.key)))] })), v.needed.length > 0 && (_jsxs("div", { class: "supp-slot", children: [_jsx("span", { class: "supp-slot-label", children: "As needed" }), _jsx("div", { class: "chips", children: v.needed.map(({ item, taken }) => (_jsxs("button", { class: "chip", "aria-pressed": taken ? 'true' : 'false', onClick: () => (taken ? untake(item, null) : takeUsual(item, 'any')), children: [item.name, taken ? ' ✓' : ''] }, item.key))) })] })), _jsx("div", { class: "small muted", children: "Tap the circle to take your usual amount. Tap the amount to change it or pick another bottle." }), edit && _jsx(AmountSheet, { model: model, row: edit, onClose: () => setEdit(null) })] }));
}
/** Inside Today's "To do" list: just the supplements for this time of day. */
export function SuppNowList({ model, slot: only }) {
    const today = todayIso();
    const { takeUsual, takeAll, untake } = useTicks();
    const [edit, setEdit] = useState(null);
    const [extra, setExtra] = useState(false);
    const sn = suppNow(model, today, new Date().getHours());
    if (!sn)
        return null;
    const slot = only ?? sn.slot;
    const rows = slot ? sn.view.slots.find((x) => x.slot === slot)?.rows ?? [] : [];
    const open = rows.filter((r) => !r.taken);
    return (_jsxs("div", { class: "supp-now", children: [slot && (_jsxs("div", { class: "between", children: [_jsx("span", { class: "supp-slot-label", children: SLOT_LABEL[slot] }), open.length > 1 && _jsx("button", { class: "btn small-btn", onClick: () => takeAll(open, slot), children: "Take all" })] })), slot && rows.map((r) => _jsx(SuppRow, { model: model, r: r, onToggle: () => (r.taken ? untake(r.item, r.xOnly ? null : slot) : takeUsual(r.item, slot)), onEdit: () => setEdit(r) }, r.item.key + slot)), sn.view.warnings.map((w) => _jsx("div", { class: "banner warn small", children: w }, w)), slot && _jsx("button", { type: "button", class: "btn small-btn extra-dose", onClick: () => setExtra(!extra), "aria-expanded": extra, children: extra ? 'Close' : '+ Extra dose of something' }), extra && slot && _jsx(ExtraDose, { model: model, slot: slot, onDone: () => setExtra(false) }), _jsx("a", { class: "small", href: "#/supplements", style: { fontWeight: 600, display: 'block', paddingTop: '8px' }, children: "All supplements, later and as needed \u203A" }), edit && _jsx(AmountSheet, { model: model, row: edit, onClose: () => setEdit(null) })] }));
}
const SLOT_WORD = { am: 'AM', lunch: 'Lunch', bed: 'Bed', fasting: 'Fasting', any: '' };
/** An extra dose of anything, at any time of day; optionally made part of your usual. */
function ExtraDose({ model, slot: slot0, onDone }) {
    const { saveSuppSettings, toast } = useApp();
    const { take } = useTicks();
    const items = model.supps.items.filter((i) => i.status !== 'paused' && !(i.viaBottle && i.status !== 'taking'));
    const [key, setKey] = useState(items[0]?.key ?? '');
    const it = items.find((i) => i.key === key) ?? null;
    const [amount, setAmount] = useState(it?.usual ?? 1);
    const [slot, setSlot] = useState(slot0);
    const [usual, setUsual] = useState(false);
    const [busy, setBusy] = useState(false);
    if (!it)
        return null;
    const step = amountStep(it);
    const choose = (k) => { setKey(k); setAmount(items.find((i) => i.key === k)?.usual ?? 1); };
    const already = it.slots.includes(slot);
    const save = async () => {
        setBusy(true);
        try {
            await take(it, slot, amount, it.unit);
            if (usual && !already) {
                const slots = [...it.slots.filter((x) => x !== 'any'), slot];
                const timing = SLOT_ORDER.filter((x) => slots.includes(x)).map((x) => SLOT_WORD[x]).filter(Boolean).join(', ') + (it.withFood ? ', with food' : '');
                await saveSuppSettings([{ name: it.name, timing }]);
                toast(`${it.name}: now ${SLOT_ORDER.filter((x) => slots.includes(x)).map((x) => SLOT_LABEL[x].toLowerCase()).join(' and ')} every day`);
            }
            onDone();
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        setBusy(false);
    };
    return (_jsxs("div", { class: "extra-box stack", style: { gap: '10px' }, children: [_jsxs("label", { class: "field", children: ["Supplement", _jsx("select", { value: key, onChange: (e) => choose(e.target.value), children: items.map((i) => _jsx("option", { value: i.key, children: i.name }, i.key)) })] }), _jsxs("div", { class: "row", style: { gap: '8px', alignItems: 'center' }, children: [_jsx("button", { class: "btn", type: "button", "aria-label": "Less", onClick: () => setAmount(Math.max(0, Math.round(((amount ?? 0) - step) * 1000) / 1000)), children: "\u2212" }), _jsx("b", { style: { minWidth: '90px', textAlign: 'center' }, children: fmtAmount(amount, it.unit) }), _jsx("button", { class: "btn", type: "button", "aria-label": "More", onClick: () => setAmount(Math.round(((amount ?? 0) + step) * 1000) / 1000), children: "+" })] }), _jsx("div", { class: "chips", role: "group", "aria-label": "When", children: ['am', 'lunch', 'bed'].map((x) => _jsx("button", { type: "button", class: "chip", "aria-pressed": slot === x ? 'true' : 'false', onClick: () => setSlot(x), children: SLOT_LABEL[x] }, x)) }), !already && (_jsxs("label", { class: "row small", style: { gap: '8px', alignItems: 'flex-start' }, children: [_jsx("input", { type: "checkbox", checked: usual, onChange: (e) => setUsual(e.target.checked) }), _jsxs("span", { children: ["Make it my usual: also at ", SLOT_LABEL[slot].toLowerCase(), " every day"] })] })), _jsx("button", { class: "btn primary", type: "button", disabled: busy || !amount, onClick: save, children: busy ? 'Saving…' : 'Save extra dose' }), _jsx("div", { class: "small muted", children: "Saved as its own row in the Supplement log with the time of day. Tracking keeps one x for the day." })] }));
}
function SuppRow({ model, r, onToggle, onEdit }) {
    const it = r.item;
    const cur = currentBottle(model, it);
    const usedBottle = r.take?.bottle ? model.supps.bottles.find((b) => keyOf(b.name) === keyOf(r.take.bottle)) ?? null : null;
    const b = r.taken ? usedBottle : cur;
    const n = r.taken ? r.take?.pills ?? b?.usual ?? 1 : b?.usual ?? 1;
    const differs = r.taken && r.take && !usedBottle && r.amount != null && it.usual != null && Math.abs(r.amount - it.usual) > 1e-9;
    const sub = r.extra
        ? 'Extra dose'
        : r.from
            ? `From ${r.from.join(' + ')}`
            : b
                ? `${b.name} · ${unitWord(n, b.per)}`
                : [ruleLabel(it.rule), it.withFood ? 'with food' : '', it.plan?.dose ? `plan ${it.plan.dose}` : ''].filter(Boolean).join(' · ');
    const also = usedBottle && r.take ? model.supps.log.filter((t) => t.date === r.take.date && t.slot === r.take.slot && t.bottle && keyOf(t.bottle) === keyOf(usedBottle.name) && keyOf(t.name) !== it.key) : [];
    return (_jsxs(_Fragment, { children: [rowView(), also.length > 0 && _jsxs("div", { class: "small muted", style: { padding: '0 0 6px 52px' }, children: ["Also from this bottle: ", also.map((t) => `${t.name} ${fmtAmount(t.amount, t.unit)}`).join(', ')] })] }));
    function rowView() {
        return (_jsxs("div", { class: "supp-row", children: [_jsx("button", { class: `supp-check${r.taken ? ' on' : ''}`, "aria-pressed": r.taken ? 'true' : 'false', "aria-label": `${r.taken ? 'Untick' : 'Take'} ${it.name}`, onClick: onToggle, children: _jsx("span", { children: r.taken && _jsx("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "3", "aria-hidden": "true", children: _jsx("path", { d: "M5 12.5l4.5 4.5L19 7.5" }) }) }) }), _jsxs("a", { href: href(it), class: "supp-name", children: [_jsx("div", { children: it.name }), _jsx("div", { class: "small muted", children: sub })] }), _jsx("button", { class: `supp-amt${differs ? ' differs' : r.taken ? ' on' : ''}`, onClick: onEdit, children: r.taken ? fmtAmount(r.amount, r.unit) : b ? `Due · ${unitWord(b.usual, b.per)}` : `Due · ${fmtAmount(it.usual, it.unit)}` })] }));
    }
}
function AmountSheet({ model, row, onClose }) {
    const { saveSuppSettings, toast } = useApp();
    const { take, takeBottle, untake } = useTicks();
    const it = row.item;
    const all = bottlesFor(model.supps.bottles, it.name);
    const usedName = row.take?.bottle ?? '';
    const choices = all.filter((b) => !b.finished || keyOf(b.name) === keyOf(usedName));
    const start = row.taken ? choices.find((b) => usedName && keyOf(b.name) === keyOf(usedName)) ?? null : currentBottle(model, it);
    const [pick, setPick] = useState(start?.id ?? '');
    const b = choices.find((x) => x.id === pick) ?? null;
    const [count, setCount] = useState(row.taken && start ? row.take?.pills ?? start.usual : start?.usual ?? 1);
    const choose = (x) => { setPick(x?.id ?? ''); if (x)
        setCount(x.usual); };
    const splits = b ? splitTake(b, count, (name) => model.supps.items.find((i) => i.key === keyOf(name))?.unit ?? '') : [];
    const mine = splits.find((p) => keyOf(p.name) === it.key);
    const bCheck = mine ? vsPlan(mine.amount, mine.unit, it.range) : '';
    const [amount, setAmount] = useState(row.amount ?? it.usual ?? 1);
    const [makeUsual, setMakeUsual] = useState(false);
    const step = amountStep(it);
    const unit = row.unit || it.unit;
    const quick = [];
    const add = (v, label) => { if (v != null && v > 0 && !quick.some((q) => Math.abs(q.v - v) < 1e-9))
        quick.push({ v, label }); };
    add(it.usual, `Usual · ${fmtAmount(it.usual, unit)}`);
    if (it.pill) {
        add(it.pill, `1 pill · ${fmtAmount(it.pill, unit)}`);
        add(it.pill * 2, `2 pills · ${fmtAmount(it.pill * 2, unit)}`);
    }
    const check = vsPlan(amount, unit, it.range);
    const planText = it.plan?.dose ? `Plan: ${it.plan.dose}.` : 'Not on the plan.';
    const planLine = check === 'Above' ? `Above the plan (${it.plan?.dose}). It's saved as you took it.` : check === 'Below' ? `Below the plan (${it.plan?.dose}).` : check === 'Within' ? `${planText} Within the plan.` : planText;
    const save = async () => {
        onClose();
        if (b) {
            await takeBottle(it, row.slot, b, count);
            return;
        }
        await take(it, row.slot, amount, unit);
        if (makeUsual) {
            try {
                await saveSuppSettings([{ name: it.name, usual: amount, unit }]);
                toast(`${it.name}: usual amount now ${fmtAmount(amount, unit)}`);
            }
            catch (e) {
                toast(e instanceof Error ? e.message : String(e));
            }
        }
    };
    return (_jsx("div", { class: "supp-sheet", role: "dialog", "aria-modal": "true", "aria-label": `${it.name} amount`, onClick: (e) => { if (e.target === e.currentTarget)
            onClose(); }, children: _jsxs("div", { class: "supp-sheet-body stack", children: [_jsxs("div", { children: [_jsx("div", { style: { fontSize: '18px', fontWeight: 700 }, children: it.name }), _jsx("div", { class: "small muted", children: choices.length ? 'Which bottle, and how many?' : 'How much did you take today?' })] }), choices.length > 0 && (_jsxs("div", { class: "stack", style: { gap: '8px' }, children: [choices.map((x) => (_jsxs("button", { class: "bottle-pick", "aria-pressed": pick === x.id ? 'true' : 'false', onClick: () => choose(x), children: [_jsx("span", { class: "dot" }), _jsxs("span", { style: { minWidth: 0 }, children: [_jsx("span", { style: { display: 'block', fontWeight: 600 }, children: x.name }), _jsxs("span", { class: "small muted", style: { display: 'block' }, children: [x.ings.length > 1 ? `Mixed: ${x.ings.map((g) => g.countsAs).join(', ')}` : `${fmtAmount(x.ings[0]?.amount ?? null, x.ings[0]?.unit ?? '')} per ${x.per}`, (() => { const l = leftIn(model, x); return l ? ` · about ${Math.round(l.left)} left` : ''; })(), (() => { const e = expiryState(x.expires, todayIso()); return e === 'expired' ? ' · expired' : e === 'soon' ? ' · expires soon' : ''; })()] })] })] }, x.id))), _jsxs("button", { class: "bottle-pick", "aria-pressed": pick === '' ? 'true' : 'false', onClick: () => choose(null), children: [_jsx("span", { class: "dot" }), _jsx("span", { children: _jsx("span", { style: { display: 'block', fontWeight: 600 }, children: "No bottle, just an amount" }) })] })] })), _jsx("a", { class: "small", href: `#/supplements/bottles/new/${encodeURIComponent(it.name)}`, onClick: onClose, style: { fontWeight: 600 }, children: "+ New bottle (photo of the label)" }), b && (_jsxs(_Fragment, { children: [_jsxs("div", { class: "supp-stepper", children: [_jsx("button", { class: "btn", "aria-label": `Fewer ${b.per}s`, onClick: () => setCount(Math.max(1, count - 1)), children: "\u2212" }), _jsxs("div", { style: { textAlign: 'center' }, children: [_jsx("div", { class: "supp-amount-big", children: unitWord(count, b.per) }), _jsxs("div", { class: "small muted", children: ["Usual from this bottle: ", unitWord(b.usual, b.per)] })] }), _jsx("button", { class: "btn", "aria-label": `More ${b.per}s`, onClick: () => setCount(count + 1), children: "+" })] }), _jsxs("div", { class: "card", style: { padding: '4px 12px', background: 'var(--bg)' }, children: [_jsx("div", { class: "supp-slot-label", style: { padding: '8px 0 2px' }, children: "This counts as" }), splits.map((p) => _jsxs("div", { class: "bottle-split", children: [_jsx("span", { style: { fontWeight: keyOf(p.name) === it.key ? 700 : 500 }, children: p.name }), _jsx("b", { children: fmtAmount(p.amount, p.unit) })] }, p.name))] }), mine && _jsx("div", { class: `banner small${bCheck === 'Above' || bCheck === 'Below' ? ' warn' : ''}`, children: it.plan?.dose ? `${it.name} ${fmtAmount(mine.amount, mine.unit)}: ${bCheck ? `${bCheck.toLowerCase()} your plan (${it.plan.dose})` : `plan ${it.plan.dose}`}.` : `${it.name} ${fmtAmount(mine.amount, mine.unit)}.` })] })), !b && _jsxs(_Fragment, { children: [_jsxs("div", { class: "supp-stepper", children: [_jsx("button", { class: "btn", "aria-label": "Less", onClick: () => setAmount(Math.max(step, Math.round((amount - step) * 1000) / 1000)), children: "\u2212" }), _jsxs("div", { style: { textAlign: 'center' }, children: [_jsx("div", { class: "supp-amount-big", children: fmtAmount(amount, unit) }), _jsx("div", { class: "small muted", children: it.pill ? `${pills(amount / it.pill)} of ${fmtAmount(it.pill, unit)}` : `Steps of ${fmtAmount(step, unit)}` })] }), _jsx("button", { class: "btn", "aria-label": "More", onClick: () => setAmount(Math.round((amount + step) * 1000) / 1000), children: "+" })] }), quick.length > 1 && _jsx("div", { class: "chips", children: quick.map((q) => _jsx("button", { class: "chip", "aria-pressed": Math.abs(q.v - amount) < 1e-9 ? 'true' : 'false', onClick: () => setAmount(q.v), children: q.label }, q.v)) }), _jsx("div", { class: `banner small${check === 'Above' || check === 'Below' ? ' warn' : ''}`, children: planLine }), _jsxs("label", { class: "row", style: { minHeight: '44px', fontSize: '14px' }, children: [_jsx("input", { type: "checkbox", checked: makeUsual, onChange: (e) => setMakeUsual(e.target.checked), style: { width: '20px', height: '20px' } }), "Make this my usual amount from now on"] })] }), _jsxs("div", { class: "supp-sheet-actions", children: [_jsx("button", { class: "btn", onClick: () => { onClose(); if (row.taken)
                                void untake(it, row.xOnly ? null : row.slot); }, children: row.taken ? 'Not taken' : 'Cancel' }), _jsx("button", { class: "btn primary", onClick: save, children: "Taken" })] })] }) }));
}
// ---------- My supplements ----------
export function SupplementsPage({ sub, rest = [] }) {
    const { model } = useApp();
    if (!model)
        return _jsxs("div", { class: "page", children: [_jsx("h1", { children: "Supplements" }), _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." })] });
    if (sub === 'bottles') {
        if (rest[0] === 'new')
            return _jsx(NewBottlePage, { model: model, forName: rest[1] ? decodeURIComponent(rest[1]) : undefined }, rest[1] ?? '');
        if (rest[0] === 'edit') {
            const b = model.supps.bottles.find((x) => x.id === decodeURIComponent(rest[1] ?? ''));
            if (b)
                return _jsx(NewBottlePage, { model: model, edit: b }, b.id);
        }
        return _jsx(BottlesPage, { model: model });
    }
    if (sub) {
        const it = model.supps.items.find((x) => x.key === keyOf(decodeURIComponent(sub)));
        if (it)
            return _jsx(SuppDetail, { model: model, item: it });
    }
    return _jsx(SuppList, { model: model });
}
const NEXT = {
    taking: { to: 'paused', label: 'Pause' },
    paused: { to: 'taking', label: 'Start taking' },
    needed: { to: 'paused', label: 'Pause' },
};
function SuppList({ model }) {
    const { saveSuppSettings, toast } = useApp();
    const [tab, setTab] = useState('taking');
    const [busy, setBusy] = useState();
    const today = todayIso();
    const items = model.supps.items;
    const count = (s) => items.filter((i) => i.status === s).length;
    const shown = items.filter((i) => i.status === tab);
    const setStatus = async (it, status) => {
        setBusy(it.key);
        try {
            await saveSuppSettings([{ name: it.name, status }]);
            toast(`${it.name}: ${STATUS_LABEL[status]}`);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        setBusy(undefined);
    };
    const notes = {
        taking: 'Shown on Today when due.',
        needed: 'Never due. Shown as quick chips on Today so you can tick them.',
        paused: 'Not shown on Today. Their history is kept. Tap Start taking to bring one back.',
    };
    return (_jsxs("div", { class: "page", children: [_jsxs("div", { children: [_jsx("a", { class: "small", href: "#/today", children: "\u2039 Today" }), _jsx("h1", { children: "Supplements" })] }), _jsx(SuppTodayCard, { model: model }), _jsx(RecentTakesCard, { model: model }), _jsxs("a", { class: "card between", href: "#/supplements/bottles", style: { color: 'inherit' }, children: [_jsxs("span", { children: [_jsx("b", { children: "My bottles" }), _jsx("br", {}), _jsx("span", { class: "small muted", children: model.supps.bottles.filter((b) => !b.finished).length ? `${model.supps.bottles.filter((b) => !b.finished).length} open. Mixed bottles count each ingredient.` : 'Add a bottle from a photo of its label, mixed ones especially.' })] }), _jsx("span", { "aria-hidden": "true", children: "\u203A" })] }), _jsx("h2", { style: { margin: '8px 0 0', fontSize: '18px' }, children: "My list" }), _jsx("div", { class: "seg wide", role: "group", "aria-label": "Show", children: ['taking', 'needed', 'paused'].map((s) => _jsxs("button", { "aria-pressed": tab === s ? 'true' : 'false', onClick: () => setTab(s), children: [STATUS_LABEL[s], " ", count(s)] }, s)) }), _jsx("div", { class: "small muted", children: notes[tab] }), !model.supps.list.length && _jsx("div", { class: "banner small", children: "These start from what you took in the last 30 days. Your first change here creates the Supplement list tab in your sheet." }), _jsxs("div", { class: "card", style: { padding: '4px 14px' }, children: [!shown.length && _jsx("div", { class: "muted", style: { padding: '12px 0' }, children: "None." }), shown.map((it) => {
                        const n30 = it.takenDays.filter((d) => d > addDays(today, -30)).length;
                        const subParts = [ruleLabel(it.rule), it.slots.map((s) => SLOT_LABEL[s]).join(' and '), it.usual != null ? `usual ${fmtAmount(it.usual, it.unit)}` : '', `${n30} of last 30 days`];
                        const flag = flagFor(it);
                        return (_jsxs("div", { class: "supp-list-row", children: [_jsxs("a", { href: href(it), style: { color: 'inherit', minWidth: 0 }, children: [_jsxs("div", { style: { fontWeight: 600 }, children: [it.name, !it.plan && _jsx("span", { class: "status-pill", style: { marginLeft: '6px' }, children: it.viaBottle ? `From ${it.viaBottle}` : 'Not on plan' })] }), _jsx("div", { class: "small muted", children: subParts.filter(Boolean).join(' · ') }), flag && _jsx("div", { class: "small", style: { color: 'var(--warn-ink)' }, children: flag })] }), _jsx("button", { class: `btn small-btn${tab === 'paused' ? ' soft' : ''}`, disabled: busy === it.key, onClick: () => setStatus(it, NEXT[it.status].to), children: NEXT[it.status].label })] }, it.key));
                    })] }), _jsxs("div", { class: "small muted", children: ["To add a supplement, add a row to the ", model.settings.tabs.plan, " tab in your sheet (Frequency, Supplement, Dose, Timing, and My Dose per Pill if you know it). It shows up here as Taking the next time the app loads. Adding a column for it in Tracking is optional: ticks are kept in the Supplement log either way."] })] }));
}
/** A short note when your usual amount sits outside the plan, or the plan has no dose. */
function flagFor(it) {
    if (!it.plan)
        return '';
    if (!it.plan.dose)
        return 'No dose on the plan';
    const c = vsPlan(it.usual, it.unit, it.range);
    if (c === 'Above' || c === 'Below')
        return `Usual ${fmtAmount(it.usual, it.unit)} is ${c.toLowerCase()} the plan's ${it.plan.dose}`;
    return '';
}
// ---------- one supplement ----------
function SuppDetail({ model, item: it }) {
    const { saveSuppSettings, toast } = useApp();
    const today = todayIso();
    const [usual, setUsual] = useState(it.usual);
    const [unit, setUnit] = useState(it.unit);
    const [pill, setPill] = useState(it.pill != null ? String(it.pill) : '');
    const [busy, setBusy] = useState(false);
    const step = amountStep({ pill: Number(pill) || null, unit, usual });
    const stats = suppStats(it, model.supps.log, today, 30);
    const due = dueOn(it, today);
    const dirty = usual !== it.usual || unit !== it.unit || (Number(pill) || null) !== it.pill;
    const recent = model.supps.log.filter((t) => keyOf(t.name) === it.key).slice(-8).reverse();
    const pairs = Object.entries(it.plan?.pairs ?? {});
    const check = vsPlan(usual, unit, it.range);
    const save = async (c) => {
        setBusy(true);
        try {
            await saveSuppSettings([c]);
            toast(`Saved ${it.name}`);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        setBusy(false);
    };
    return (_jsxs("div", { class: "page", children: [_jsxs("div", { children: [_jsx("a", { class: "small", href: "#/supplements", children: "\u2039 My supplements" }), _jsx("h1", { children: it.name }), _jsx("div", { class: "small muted", children: it.plan ? `${it.plan.frequency || 'No frequency'} · ${it.plan.timing || 'no timing'} on your plan` : 'Not on your plan' })] }), _jsx("div", { class: "seg wide", role: "group", "aria-label": "Status", children: ['taking', 'needed', 'paused'].map((s) => _jsx("button", { disabled: busy, "aria-pressed": it.status === s ? 'true' : 'false', onClick: () => it.status !== s && save({ name: it.name, status: s }), children: STATUS_LABEL[s] }, s)) }), _jsxs("div", { class: "card stack", children: [_jsx("h2", { style: { margin: 0, fontSize: '16px' }, children: "My usual amount" }), _jsxs("div", { class: "supp-stepper", children: [_jsx("button", { class: "btn", "aria-label": "Less", onClick: () => setUsual(Math.max(step, Math.round(((usual ?? step) - step) * 1000) / 1000)), children: "\u2212" }), _jsxs("div", { style: { textAlign: 'center' }, children: [_jsx("div", { class: "supp-amount-big", children: fmtAmount(usual, unit) }), Number(pill) > 0 && usual != null && _jsxs("div", { class: "small muted", children: [pills(usual / Number(pill)), " of ", fmtAmount(Number(pill), unit)] })] }), _jsx("button", { class: "btn", "aria-label": "More", onClick: () => setUsual(Math.round(((usual ?? 0) + step) * 1000) / 1000), children: "+" })] }), _jsxs("div", { class: "row", style: { flexWrap: 'wrap' }, children: [_jsxs("label", { class: "small", style: { display: 'flex', flexDirection: 'column', gap: '4px' }, children: ["Unit", _jsx("select", { value: unit, onChange: (e) => setUnit(e.target.value), style: { minHeight: '40px' }, children: ['mg', 'g', 'mcg', 'IU', 'billion CFU', 'capsule', 'tablet', 'serve', ...(['mg', 'g', 'mcg', 'IU', 'billion CFU', 'capsule', 'tablet', 'serve'].includes(unit) ? [] : [unit])].map((u) => _jsx("option", { value: u, children: u || '(none)' }, u)) })] }), _jsxs("label", { class: "small", style: { display: 'flex', flexDirection: 'column', gap: '4px' }, children: ["Pill size (", unit || 'unit', ")", _jsx("input", { inputMode: "decimal", value: pill, onInput: (e) => setPill(e.target.value), placeholder: "optional", style: { minHeight: '40px', width: '110px' } })] })] }), it.plan?.dose && _jsxs("div", { class: `banner small${check === 'Above' || check === 'Below' ? ' warn' : ''}`, children: ["Plan: ", it.plan.dose, it.plan.pill ? ` · your pill on the plan: ${it.plan.pill}` : '', ".", check ? ` Usual is ${check.toLowerCase()} the plan.` : ''] }), _jsx("button", { class: "btn primary", disabled: !dirty || busy, onClick: () => save({ name: it.name, usual, unit, pill: Number(pill) || null }), children: "Save usual amount" }), _jsx("div", { class: "small muted", children: "Days already logged keep their amount. Days with only an x in Tracking count as your usual amount." })] }), (() => {
                const mine = model.supps.bottles.filter((b) => forNames(b).some((n) => keyOf(n) === it.key) || b.ings.some((g) => keyOf(g.countsAs) === it.key));
                return (_jsxs("div", { class: "card stack", children: [_jsx("h2", { style: { margin: 0, fontSize: '16px' }, children: "Bottles" }), !mine.length && _jsx("div", { class: "small muted", children: "None yet. Add one when you open a new bottle; a mixed one logs each of its ingredients too." }), mine.map((b) => {
                            const g = b.ings.find((x) => keyOf(x.countsAs) === it.key);
                            return _jsxs("div", { class: "small", children: [_jsx("b", { children: b.name }), b.finished ? ' (finished)' : '', " \u00B7 ", g ? `${fmtAmount(g.amount, g.unit)} per ${b.per}` : '', !forNames(b).some((n) => keyOf(n) === it.key) ? ` · ticked as ${forNames(b).join(', ')}` : countsForSeveral(b) ? ` · also counts for ${forNames(b).filter((n) => keyOf(n) !== it.key).join(', ')}` : ''] }, b.id);
                        }), _jsx("a", { class: "btn small-btn", href: `#/supplements/bottles/new/${encodeURIComponent(it.name)}`, children: "New bottle" })] }));
            })(), _jsxs("div", { class: "card stack", children: [_jsx("h2", { style: { margin: 0, fontSize: '16px' }, children: "How often" }), _jsxs("div", { children: [_jsx("b", { children: ruleLabel(it.rule) }), it.plan?.cycle && !/^daily$/i.test(it.plan.cycle) ? _jsxs("span", { class: "muted", children: [" \u00B7 plan cycle: ", it.plan.cycle] }) : null] }), _jsxs("div", { class: "small muted", children: [due.state === 'due' ? 'Due today.' : due.state === 'later' ? `Next due ${due.next ? dayShort(due.next) : ''}.` : due.state === 'asNeeded' ? 'As needed: never due.' : 'Paused: not shown on Today.', ' ', "Slot: ", it.slots.map((s) => SLOT_LABEL[s]).join(' and '), it.withFood ? ', with food' : '', ". Change how often or when in the ", model.settings.tabs.plan, " tab."] })] }), it.plan && (_jsxs("div", { class: "card stack", children: [_jsx("h2", { style: { margin: 0, fontSize: '16px' }, children: "From your plan" }), _jsxs("dl", { class: "supp-dl", children: [it.plan.goals.length > 0 && _jsxs(_Fragment, { children: [_jsx("dt", { children: "Goal" }), _jsx("dd", { children: it.plan.goals.join(', ') })] }), it.plan.benefit && _jsxs(_Fragment, { children: [_jsx("dt", { children: "Main benefit" }), _jsx("dd", { children: it.plan.benefit })] }), it.plan.trouble && _jsxs(_Fragment, { children: [_jsx("dt", { children: "Signs of trouble" }), _jsx("dd", { children: it.plan.trouble })] }), it.plan.food && _jsxs(_Fragment, { children: [_jsx("dt", { children: "Food instead" }), _jsx("dd", { children: it.plan.food })] })] }), pairs.length > 0 && (_jsxs(_Fragment, { children: [_jsx("div", { class: "small", style: { fontWeight: 600 }, children: "With other supplements" }), _jsx("div", { class: "chips", children: pairs.map(([o, m]) => _jsxs("span", { class: `status-pill ${m === 'S' ? 'good' : 'bad'}`, children: [o, " \u00B7 ", m === 'S' ? 'works together' : m === '!' ? 'warning' : 'works against'] }, o)) })] }))] })), _jsxs("div", { class: "card stack", children: [_jsx("h2", { style: { margin: 0, fontSize: '16px' }, children: "Taken" }), _jsxs("div", { class: "tiles", children: [_jsx(Tile, { label: "Last 30 days", value: `${stats.taken} days`, sub: stats.planned != null ? `${stats.planned} planned` : 'As needed' }), _jsx(Tile, { label: "Average logged", value: stats.avg != null ? fmtAmount(Math.round(stats.avg * 100) / 100, it.unit) : '–', sub: `${stats.logged} logged ${stats.logged === 1 ? 'day' : 'days'}` })] }), recent.length > 0 && (_jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Day" }), _jsx("th", { children: "Slot" }), _jsx("th", { class: "num", children: "Amount" }), _jsx("th", { children: "vs plan" })] }) }), _jsx("tbody", { children: recent.map((t) => _jsxs("tr", { children: [_jsxs("td", { children: [formatShort(t.date), t.time ? ` ${t.time}` : ''] }), _jsx("td", { children: t.slot }), _jsx("td", { class: "num", children: fmtAmount(t.amount, t.unit) }), _jsx("td", { children: t.vsPlan })] }, `${t.date}${t.slot}${t.row}`)) })] }) }))] })] }));
}
