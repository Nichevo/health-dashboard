import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { ALLERGY_SYMPTOMS, PART_LABEL, answerText, checkItemsFrom, itemsFor, parseWhen, partKey, partNow, tagsFrom } from '../data/checkins';
import { keyOf } from '../calc/supplements';
import { useTicks } from './Supplements';
import { STOOL_TYPES, StoolPic } from '../ui/StoolPics';
// The check-in (wake up, mid-morning, midday, evening): every item optional, tap what you feel like and save.
// Saved to the Check-ins tab; once saved the card folds to one line.
const scale = (it) => {
    const out = [];
    for (let v = it.min; v <= it.max; v++)
        out.push(v);
    return out;
};
function ItemRow({ it, value, onPick }) {
    if (it.key === 'stool')
        return _jsx(StoolRow, { it: it, value: value, onPick: onPick });
    if (it.words) {
        return (_jsxs("div", { class: "check-item", children: [_jsxs("div", { class: "between small", children: [_jsx("b", { children: it.label }), value != null && _jsx("span", { class: "muted", children: it.words[value - it.min] })] }), _jsx("div", { class: "check-scale words", role: "group", "aria-label": it.label, children: scale(it).map((v) => (_jsx("button", { type: "button", class: "chip", "aria-pressed": value === v ? 'true' : 'false', onClick: () => onPick(value === v ? undefined : v), children: it.words[v - it.min] }, v))) })] }));
    }
    return (_jsxs("div", { class: "check-item", children: [_jsxs("div", { class: "between small", children: [_jsx("b", { children: it.label }), _jsxs("span", { class: "muted", children: [it.min, " ", it.low, " \u00B7 ", it.max, " ", it.high] })] }), _jsxs("div", { class: "check-scale", role: "group", "aria-label": it.label, children: [it.skip && _jsx("button", { type: "button", class: "chip", "aria-pressed": value === 0 ? 'true' : 'false', onClick: () => onPick(value === 0 ? undefined : 0), children: it.skip }), scale(it).map((v) => (_jsx("button", { type: "button", class: "chip", "aria-pressed": value === v ? 'true' : 'false', onClick: () => onPick(value === v ? undefined : v), children: v }, v)))] })] }));
}
// Stool: plain numbers by default; "Show pictures" opens the seven Bristol
// drawings with names, a hard/normal/loose band and a one-line description.
function StoolRow({ it, value, onPick }) {
    const [pics, setPics] = useState(false);
    const toggle = (v) => onPick(value === v ? undefined : v);
    const picked = value != null && value > 0 ? STOOL_TYPES[value] : undefined;
    return (_jsxs("div", { class: "check-item", children: [_jsxs("div", { class: "between small", children: [_jsx("b", { children: "Stool" }), _jsx("button", { type: "button", class: "btn stool-pics-btn", "aria-pressed": pics ? 'true' : 'false', onClick: () => setPics(!pics), children: pics ? 'Hide pictures' : 'Show pictures' })] }), pics ? (_jsxs(_Fragment, { children: [_jsxs("div", { class: "stool-grid", role: "group", "aria-label": it.label, children: [[1, 2, 3, 4, 5, 6, 7].map((v) => (_jsxs("button", { type: "button", class: "stool-tile", "aria-pressed": value === v ? 'true' : 'false', "aria-label": `Type ${v}, ${STOOL_TYPES[v].name.toLowerCase()}`, onClick: () => toggle(v), children: [_jsx(StoolPic, { type: v }), _jsx("b", { children: v }), _jsx("span", { children: STOOL_TYPES[v].name })] }, v))), it.skip && _jsxs("button", { type: "button", class: "stool-tile stool-none", "aria-pressed": value === 0 ? 'true' : 'false', onClick: () => toggle(0), children: [it.skip, " today"] })] }), _jsxs("div", { class: "stool-bands small", "aria-hidden": "true", children: [_jsx("span", { class: "hard", children: "1\u20132 hard" }), _jsx("span", { class: "normal", children: "3\u20134 normal" }), _jsx("span", { class: "loose", children: "5\u20137 loose" })] }), _jsx("div", { class: `stool-info small ${picked ? picked.group : ''}`, children: picked ? `Type ${value} · ${picked.desc}` : value === 0 ? 'None today. Saved as none, not counted as a type.' : 'Tap the picture that looks closest. Skip it if you like.' })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { class: "check-scale", role: "group", "aria-label": it.label, children: [it.skip && _jsx("button", { type: "button", class: "chip", "aria-pressed": value === 0 ? 'true' : 'false', onClick: () => toggle(0), children: it.skip }), scale(it).map((v) => (_jsx("button", { type: "button", class: "chip", "aria-pressed": value === v ? 'true' : 'false', onClick: () => toggle(v), children: v }, v)))] }), _jsx("div", { class: "small muted", children: picked ? `Type ${value} · ${picked.name}` : '1 hard · 4 ideal · 7 watery' })] }))] }));
}
// Allergy, Mild or worse: what's going on (symptom chips) and an antihistamine
// tick that goes to the supplements like any other tick.
function AllergyExtras({ model, date, symptoms, setSymptoms }) {
    const ticks = useTicks();
    const item = model.supps.items.find((i) => /antihist/i.test(i.name));
    const taken = !!item && (model.supps.log.some((t) => t.date === date && keyOf(t.name) === item.key) || !!(item.column && model.byDate.get(date)?.supps[item.column.name]));
    const [busy, setBusy] = useState(false);
    const toggle = async () => {
        if (!item)
            return;
        setBusy(true);
        try {
            await (taken ? ticks.untake(item, null) : ticks.takeUsual(item, 'any'));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { class: "stack", style: { gap: '8px' }, children: [_jsx("div", { class: "small muted", children: "What's going on? (tap any)" }), _jsx("div", { class: "chips", children: ALLERGY_SYMPTOMS.map((t) => {
                    const on = symptoms.includes(t);
                    return _jsx("button", { type: "button", class: "chip", "aria-pressed": on ? 'true' : 'false', onClick: () => setSymptoms(on ? symptoms.filter((x) => x !== t) : [...symptoms, t]), children: t }, t);
                }) }), item && date === todayIso() ? (_jsx("button", { type: "button", class: "chip", "aria-pressed": taken ? 'true' : 'false', disabled: busy, onClick: toggle, style: { justifyContent: 'flex-start' }, children: taken ? 'Antihistamine taken today' : 'Took an antihistamine' })) : !item ? _jsx("div", { class: "small muted", children: "Add Antihistamine to My supplements to tick it here." }) : null] }));
}
export function CheckInForm({ model, date, part: part0, onSaved }) {
    const { saveCheckIn, toast } = useApp();
    const all = checkItemsFrom(model.settings.checkinItems);
    const when = parseWhen(model.settings.checkinWhen);
    const part = part0 ?? partNow(all, when, new Date().getHours());
    const items = itemsFor(all, when, part);
    const withTags = when.tags === part;
    const saved = model.checkins.find((c) => c.date === date);
    const [values, setValues] = useState(() => {
        const out = {};
        for (const it of items) {
            const v = saved?.values[partKey(it.key, part)];
            if (v != null)
                out[it.key] = v;
        }
        return out;
    });
    const [tags, setTags] = useState(saved?.tags ?? []);
    const [symptoms, setSymptoms] = useState(saved?.symptoms ?? []);
    const asksAllergy = items.some((it) => it.key === 'allergy');
    const [note, setNote] = useState(saved?.note ?? '');
    const [busy, setBusy] = useState(false);
    const offered = [...new Set([...tagsFrom(model.settings.checkinTags), ...tags])];
    const answered = Object.keys(values).length + (withTags ? tags.length + (note.trim() ? 1 : 0) : 0);
    const partSaved = !!saved && (items.some((it) => saved.values[partKey(it.key, part)] != null) || (withTags && (saved.tags.length > 0 || !!saved.note)));
    const pick = (k) => (v) => {
        const next = { ...values };
        if (v == null)
            delete next[k];
        else
            next[k] = v;
        setValues(next);
    };
    const save = async () => {
        setBusy(true);
        try {
            const now = new Date();
            const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
            // Keep the other parts' answers; replace this part's.
            const merged = { ...(saved?.values ?? {}) };
            for (const it of items)
                delete merged[partKey(it.key, part)];
            for (const [k, v] of Object.entries(values))
                merged[partKey(k, part)] = v;
            await saveCheckIn({
                date,
                time: part === 'morning' ? saved?.time || hm : saved?.time ?? '',
                ...(part === 'mid_morning' ? { mmTime: saved?.mmTime || hm } : saved?.mmTime ? { mmTime: saved.mmTime } : {}),
                ...(part === 'midday' ? { midTime: saved?.midTime || hm } : saved?.midTime ? { midTime: saved.midTime } : {}),
                ...(part === 'evening' ? { eveTime: saved?.eveTime || hm } : saved?.eveTime ? { eveTime: saved.eveTime } : {}),
                values: merged,
                tags: withTags ? tags : saved?.tags ?? [],
                symptoms: asksAllergy ? ((values.allergy ?? 0) > 0 ? symptoms : []) : saved?.symptoms ?? [],
                note: withTags ? note.trim() : saved?.note ?? '',
            });
            toast(`${PART_LABEL[part]} check-in saved`);
            onSaved?.();
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { class: "stack", style: { gap: '12px' }, children: [items.map((it) => (_jsxs("div", { class: "stack", style: { gap: '8px' }, children: [_jsx(ItemRow, { it: it, value: values[it.key], onPick: pick(it.key) }), it.key === 'allergy' && (values.allergy ?? 0) > 0 && _jsx(AllergyExtras, { model: model, date: date, symptoms: symptoms, setSymptoms: setSymptoms })] }, it.key))), withTags && (_jsxs(_Fragment, { children: [_jsxs("div", { class: "small", children: [_jsx("b", { children: "Today is" }), " ", _jsx("span", { class: "muted", children: "(tap any)" })] }), _jsx("div", { class: "chips", children: offered.map((t) => {
                            const on = tags.includes(t);
                            return _jsx("button", { type: "button", class: "chip", "aria-pressed": on ? 'true' : 'false', onClick: () => setTags(on ? tags.filter((x) => x !== t) : [...tags, t]), children: t }, t);
                        }) }), _jsxs("label", { class: "field", children: ["Note (optional)", _jsx("input", { type: "text", value: note, onInput: (e) => setNote(e.target.value), placeholder: "e.g. busy day, slept badly" })] })] })), _jsx("button", { class: "btn primary block", type: "button", disabled: busy || !answered, onClick: save, children: busy ? 'Saving…' : partSaved ? `Update ${PART_LABEL[part].toLowerCase()} check-in` : `Save ${PART_LABEL[part].toLowerCase()} check-in` }), _jsxs("div", { class: "small muted", children: ["Skip anything you like. Blanks are left blank. Which questions come when is in ", _jsx("a", { href: "#/setup", children: "Settings" }), ", under Check-in."] })] }));
}
/** One-line summary of what was answered in a part. */
export function partSummary(model, date, part) {
    const saved = model.checkins.find((c) => c.date === date);
    if (!saved)
        return '';
    const when = parseWhen(model.settings.checkinWhen);
    const items = itemsFor(checkItemsFrom(model.settings.checkinItems), when, part);
    const bits = items.filter((it) => saved.values[partKey(it.key, part)] != null).slice(0, 4).map((it) => {
        const v = saved.values[partKey(it.key, part)];
        return `${it.label.replace(' (Bristol)', '')} ${answerText(it, v)}${it.key === 'allergy' && v > 0 && saved.symptoms?.length ? ` (${saved.symptoms.join(', ').toLowerCase()})` : ''}`;
    });
    if (when.tags === part)
        bits.push(...saved.tags);
    return bits.join(' · ');
}
/** On Today: a one-line prompt that opens the form, or a one-line summary once saved. */
export function CheckInCard({ model }) {
    const today = todayIso();
    const [open, setOpen] = useState(false);
    const part = partNow(checkItemsFrom(model.settings.checkinItems), parseWhen(model.settings.checkinWhen), new Date().getHours());
    if (open) {
        return (_jsxs("div", { class: "card stack", children: [_jsxs("div", { class: "between", children: [_jsxs("div", { class: "section-label", children: [PART_LABEL[part], " check-in"] }), _jsx("button", { class: "btn", type: "button", onClick: () => setOpen(false), children: "Close" })] }), _jsx(CheckInForm, { model: model, date: today, part: part, onSaved: () => setOpen(false) })] }));
    }
    const summary = partSummary(model, today, part);
    const saved = !!summary;
    return (_jsxs("button", { type: "button", class: "card between check-line", onClick: () => setOpen(true), style: { textAlign: 'left', width: '100%' }, children: [_jsxs("span", { style: { minWidth: 0 }, children: [_jsx("b", { children: saved ? `${PART_LABEL[part]} check-in done` : `${PART_LABEL[part]} check-in` }), _jsx("span", { class: "small muted", style: { display: 'block' }, children: saved ? summary : 'All optional.' })] }), _jsx("span", { "aria-hidden": "true", children: saved ? 'Edit' : '›' })] }));
}
