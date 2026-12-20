import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import { caffeineOf, kindOf, sizesFor, suggestDrinks, groupOfDrink, keyOf, paceShare, stdDrinksOf, balanceOf } from '../data/drinks';
import { dayDrinks } from '../calc/drinks';
// Logging drinks in the app: one-tap buttons, any other drink, today's list
// (tap to change or remove), the goal and caffeine. Rows go to the drinks tab.
const DOT = { Water: 'var(--accent)', Coffee: 'var(--goal)', Tea: 'var(--accent-faint)', Alcohol: 'var(--sleep)', Other: 'var(--muted)' };
export const Dot = ({ name }) => _jsx("span", { "aria-hidden": "true", style: { width: '10px', height: '10px', borderRadius: '5px', flex: 'none', background: DOT[groupOfDrink(name)] } });
export const litres = (ml) => (ml >= 1000 ? `${(ml / 1000).toFixed(1)} L` : `${Math.round(ml)} ml`);
const pad = (n) => String(n).padStart(2, '0');
const nowTime = (minusMin = 0) => {
    const d = new Date(Date.now() - minusMin * 60_000);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const asNew = (d) => ({ date: d.date, time: d.time ?? '', name: d.name, ml: d.ml });
/** Drinks you've had in the last 60 days, most used first (at most 6), as the phone app shows them. */
function yourDrinks(model) {
    const count = new Map();
    const today = todayIso();
    const from = addDays(today, -60);
    for (const d of model.food.drinks) {
        if (d.date < from || d.date > today || !d.name)
            continue;
        const k = keyOf(d.name);
        count.set(k, { name: kindOf(d.name)?.name ?? d.name, n: (count.get(k)?.n ?? 0) + 1 });
    }
    const used = [...count.values()].sort((a, b) => b.n - a.n).map((x) => x.name).slice(0, 6);
    return used.length ? used : ['Water', 'Coffee', 'Tea'];
}
/** Where a drink's size starts: your one-tap size for it, else the usual one. */
function startSize(name, buttons) {
    const { sizes, start } = sizesFor(name);
    const tap = buttons.find((b) => keyOf(b.name) === keyOf(name))?.ml;
    return sizes.find((x) => x.ml === tap)?.ml ?? sizes[start].ml;
}
function DrinkForm({ model, start, onDone, title }) {
    const { drink, saveSettings, toast } = useApp();
    const rules = model.settings.drinks;
    const mine = yourDrinks(model);
    if (start && !mine.some((n) => keyOf(n) === keyOf(start.name)))
        mine.push(start.name);
    const [name, setName] = useState(start?.name ?? mine[0]);
    const [custom, setCustom] = useState('');
    const [picked, setPicked] = useState(null);
    const [ml, setMl] = useState(String(start?.ml ?? startSize(mine[0], rules.buttons)));
    const choose = (n) => {
        if (keyOf(n) !== keyOf(name))
            setMl(String(startSize(n, rules.buttons)));
        setName(n);
    };
    const typeDrink = (v) => {
        setCustom(v);
        const t = v.trim();
        if (!t)
            return choose(mine[0]);
        const best = suggestDrinks(t, mine).find((n) => keyOf(n).startsWith(keyOf(t))) ?? null;
        setPicked(best);
        choose(best ?? t);
    };
    const suggestions = custom.trim() ? suggestDrinks(custom, mine) : [];
    const { sizes } = sizesFor(name);
    const [time, setTime] = useState(start?.time ?? nowTime());
    const [keep, setKeep] = useState(false);
    const [busy, setBusy] = useState(false);
    const real = name.trim().replace(/^./, (c) => c.toUpperCase());
    const vol = Number(ml);
    const okVol = Number.isFinite(vol) && vol > 0 && vol <= 3000;
    const caf = okVol ? caffeineOf(real, vol, rules) : 0;
    const alc = okVol ? stdDrinksOf(real, vol, rules) : 0;
    const bal = okVol ? balanceOf(real, vol) : 0;
    const save = async () => {
        if (!okVol || !/^\d{1,2}:\d{2}$/.test(time))
            return toast('Check the size and time.');
        setBusy(true);
        try {
            const d = { date: start?.date ?? todayIso(), time: time.padStart(5, '0'), name: real, ml: Math.round(vol) };
            await drink(start ? { kind: 'edit', old: asNew(start), drink: d } : { kind: 'add', drink: d });
            if (keep && !rules.buttons.some((b) => keyOf(b.name) === keyOf(real) && b.ml === d.ml)) {
                const list = [...rules.buttons.map((b) => `${b.name} ${b.ml}`), `${real} ${d.ml}`].slice(-6);
                await saveSettings({ drink_buttons: list.join(', ') });
            }
            toast(start ? 'Drink changed' : `Added ${real} ${d.ml} ml`);
            onDone();
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    const remove = async () => {
        if (!start)
            return;
        setBusy(true);
        try {
            await drink({ kind: 'remove', drink: asNew(start) });
            toast(`Removed ${start.name} ${start.ml} ml`);
            onDone();
        }
        finally {
            setBusy(false);
        }
    };
    const when = [['Now', 0], ['30 min ago', 30], ['1 h ago', 60]];
    return (_jsxs("div", { class: "stack", style: { gap: '12px', borderTop: '1px solid var(--line)', paddingTop: '12px' }, children: [_jsxs("div", { class: "between", children: [_jsx("b", { children: title }), _jsx("button", { type: "button", class: "btn small-btn soft", onClick: onDone, children: "Close" })] }), _jsxs("div", { class: "stack", style: { gap: '6px' }, children: [_jsx("div", { class: "section-label", children: "Your drinks" }), _jsx("div", { class: "chips", children: mine.map((n) => _jsx("button", { type: "button", class: "chip", "aria-pressed": !custom.trim() && keyOf(n) === keyOf(name) ? 'true' : 'false', onClick: () => { setCustom(''); setPicked(null); choose(n); }, children: n }, n)) }), _jsxs("label", { class: "field", children: ["Something else", _jsx("input", { type: "text", value: custom, placeholder: "Type a drink", onInput: (e) => typeDrink(e.target.value) })] }), suggestions.length > 0 || custom.trim() ? (_jsxs("div", { class: "chips", children: [suggestions.map((n) => _jsx("button", { type: "button", class: "chip", "aria-pressed": picked && keyOf(picked) === keyOf(n) ? 'true' : 'false', onClick: () => { setPicked(n); choose(n); }, children: n }, n)), !suggestions.some((n) => keyOf(n) === keyOf(custom)) && _jsxs("button", { type: "button", class: "chip", "aria-pressed": picked ? 'false' : 'true', onClick: () => { setPicked(null); choose(custom.trim()); }, children: ["Use \"", custom.trim(), "\""] })] })) : null] }), _jsxs("div", { class: "stack", style: { gap: '6px' }, children: [_jsx("div", { class: "section-label", children: "How much (ml)" }), _jsxs("div", { class: "chips", children: [sizes.map((x) => _jsx("button", { type: "button", class: "chip", "aria-pressed": String(x.ml) === ml ? 'true' : 'false', onClick: () => setMl(String(x.ml)), children: x.label }, x.ml)), _jsx("input", { type: "text", inputMode: "numeric", "aria-label": "Millilitres", value: ml, onInput: (e) => setMl(e.target.value), style: { width: '80px', minHeight: '40px' } })] })] }), _jsxs("div", { class: "stack", style: { gap: '6px' }, children: [_jsx("div", { class: "section-label", children: "When" }), _jsxs("div", { class: "chips", children: [!start && when.map(([label, m]) => _jsx("button", { type: "button", class: "chip", "aria-pressed": time === nowTime(m) ? 'true' : 'false', onClick: () => setTime(nowTime(m)), children: label }, label)), _jsx("input", { type: "time", "aria-label": "Time", value: time, onInput: (e) => setTime(e.target.value), style: { minHeight: '40px' } })] })] }), _jsxs("div", { class: "small", style: { background: 'var(--bg)', borderRadius: '10px', padding: '10px 12px' }, children: [_jsxs("b", { children: [real, ", ", okVol ? `${Math.round(vol)} ml` : '–', ", at ", time] }), _jsxs("div", { class: "muted", children: ["Counts as ", bal, " ml of water", caf ? ` · caffeine about ${caf} mg` : '', alc ? ` · ${alc} standard ${alc === 1 ? 'drink' : 'drinks'}` : ''] })] }), !start && (_jsxs("label", { class: "row", style: { alignItems: 'center', gap: '10px', minHeight: '44px' }, children: [_jsx("input", { type: "checkbox", checked: keep, onChange: (e) => setKeep(e.target.checked), style: { width: '22px', height: '22px' } }), "Also make this a quick button"] })), _jsxs("div", { class: start ? 'grid2' : '', children: [start && _jsx("button", { type: "button", class: "btn", disabled: busy, onClick: remove, children: "Remove" }), _jsx("button", { type: "button", class: "btn primary block", disabled: busy, onClick: save, children: busy ? 'Saving…' : start ? 'Save' : 'Add' })] })] }));
}
/** The drinks card on Track: buttons, goal pace, caffeine and today's list. */
export function DrinksCard({ model }) {
    const { drink, toast } = useApp();
    const today = todayIso();
    const rules = model.settings.drinks;
    const day = dayDrinks(model, today);
    const [open, setOpen] = useState(null);
    const [undo, setUndo] = useState(null);
    useEffect(() => {
        if (!undo)
            return;
        const id = setTimeout(() => setUndo(null), 6000);
        return () => clearTimeout(id);
    }, [undo]);
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const pace = paceShare(nowMin);
    const share = Math.min(1, day.total / day.goal);
    const behind = Math.round(pace * day.goal - day.total);
    const add = async (name, ml) => {
        const d = { date: today, time: nowTime(), name, ml };
        try {
            await drink({ kind: 'add', drink: d });
            setUndo(d);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
    };
    const doUndo = async () => {
        if (!undo)
            return;
        const d = undo;
        setUndo(null);
        await drink({ kind: 'remove', drink: d }).catch(() => toast('Could not undo'));
    };
    const list = [...day.list].reverse();
    return (_jsxs("div", { class: "card stack", style: { gap: '10px' }, id: "drinks", children: [_jsxs("div", { class: "between", style: { alignItems: 'baseline' }, children: [_jsx("b", { children: "Drinks" }), _jsxs("span", { class: "small muted", children: [_jsxs("b", { style: { color: 'var(--ink)', fontSize: '17px' }, children: [(day.total / 1000).toFixed(1), " L"] }), " of ", (day.goal / 1000).toFixed(1), " L"] })] }), _jsxs("div", { style: { position: 'relative', height: '12px', background: 'var(--grid)', borderRadius: '6px' }, role: "img", "aria-label": `${Math.round(share * 100)}% of your goal`, children: [_jsx("div", { style: { position: 'absolute', left: 0, top: 0, height: '12px', borderRadius: '6px', background: 'var(--accent)', width: `${share * 100}%` } }), pace > 0 && pace < 1 && _jsx("div", { style: { position: 'absolute', left: `${pace * 100}%`, top: '-4px', width: '2px', height: '20px', background: 'var(--ink)' } })] }), _jsxs("div", { class: "small", style: { fontWeight: 600, color: day.total >= day.goal ? 'var(--good)' : behind > 150 ? 'var(--bad)' : 'var(--good)' }, children: [day.total >= day.goal ? 'Goal reached' : behind > 150 ? `About ${litres(behind)} behind where you'd usually be by now` : 'On pace', _jsx("span", { class: "muted", style: { fontWeight: 400 }, children: " \u00B7 the line is where you'd be by now on an even day (07:00 to 21:00)" })] }), _jsx("div", { style: { display: 'grid', gridTemplateColumns: `repeat(${Math.min(4, rules.buttons.length || 1)}, minmax(0, 1fr))`, gap: '8px' }, children: rules.buttons.map((b) => (_jsxs("button", { type: "button", class: "btn", "aria-label": `Add ${b.name.toLowerCase()} ${b.ml} ml`, onClick: () => add(b.name, b.ml), style: { minHeight: '72px', flexDirection: 'column', gap: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center' }, children: [_jsx(Dot, { name: b.name }), _jsx("span", { style: { fontWeight: 600 }, children: b.label }), _jsxs("span", { class: "small muted", children: [b.ml, " ml"] })] }, `${b.name}${b.ml}`))) }), open === 'add'
                ? _jsx(DrinkForm, { model: model, title: "Add a drink", onDone: () => setOpen(null) })
                : _jsx("button", { type: "button", class: "btn block", style: { borderStyle: 'dashed', minHeight: '44px', fontSize: '14px' }, onClick: () => setOpen('add'), children: "+ Other drink or size" }), undo && (_jsxs("div", { class: "between", role: "status", style: { background: 'var(--ink)', color: 'var(--bg)', borderRadius: '10px', padding: '6px 6px 6px 12px' }, children: [_jsxs("span", { class: "small", children: ["Added ", undo.name, " ", undo.ml, " ml"] }), _jsx("button", { type: "button", class: "btn small-btn", onClick: doUndo, children: "Undo" })] })), (day.caffeine > 0 || day.alcohol > 0) && (_jsxs("div", { class: "small", style: { background: 'var(--warn-bg)', color: 'var(--warn-ink)', borderRadius: '10px', padding: '8px 12px', lineHeight: 1.45 }, children: [day.caffeine > 0 && _jsxs(_Fragment, { children: ["Caffeine ", _jsxs("b", { children: [Math.round(day.caffeine / 10) * 10, " mg"] }), " today", day.atBed > 0 ? _jsxs(_Fragment, { children: [", about ", _jsxs("b", { children: [Math.round(day.atBed / 10) * 10, " mg"] }), " still active at bedtime (", rules.bedtime, ")"] }) : '', "."] }), day.alcohol > 0 && _jsxs(_Fragment, { children: [" Alcohol ", _jsxs("b", { children: [day.alcohol, " standard ", day.alcohol === 1 ? 'drink' : 'drinks'] }), "."] })] })), list.length > 0 && (_jsxs("div", { children: [_jsxs("div", { class: "between small muted", style: { fontWeight: 600, paddingBottom: '4px' }, children: [_jsx("span", { children: "Today" }), _jsx("span", { children: "tap one to change or remove it" })] }), _jsx("ul", { class: "plain", children: list.map((d, i) => (_jsxs("li", { style: { borderTop: '1px solid var(--grid)' }, children: [open !== d && (_jsxs("button", { type: "button", onClick: () => setOpen(d), style: { all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', width: '100%', minHeight: '40px', fontSize: '14px' }, children: [_jsx("span", { class: "muted", style: { width: '44px', fontVariantNumeric: 'tabular-nums' }, children: d.time ?? '–' }), _jsx(Dot, { name: d.name }), _jsxs("span", { style: { flex: 1 }, children: [d.name, d.row === 0 ? _jsx("span", { class: "small muted", children: " \u00B7 saving" }) : ''] }), _jsxs("b", { style: { fontVariantNumeric: 'tabular-nums' }, children: [d.ml, " ml"] })] })), open === d && _jsx(DrinkForm, { model: model, start: d, title: `${d.name} at ${d.time ?? ''}`, onDone: () => setOpen(null) })] }, `${d.time}${d.name}${d.ml}${i}`))) })] }))] }));
}
/** One-tap "+ Water" for Today and the side menu: the first water button. */
export function quickWater(model, app) {
    const b = model.settings.drinks.buttons.find((x) => keyOf(x.name) === 'water') ?? { name: 'Water', ml: 300, label: 'Water' };
    const add = async () => {
        try {
            await app.drink({ kind: 'add', drink: { date: todayIso(), time: nowTime(), name: b.name, ml: b.ml } });
            app.toast(`Added ${b.name.toLowerCase()} ${b.ml} ml`);
        }
        catch (e) {
            app.toast(e instanceof Error ? e.message : String(e));
        }
    };
    return { button: b, add };
}
