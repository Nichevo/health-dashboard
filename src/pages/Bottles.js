import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, daysBetween, formatShort, todayIso } from '../data/dates';
import { fmtAmount, normUnit } from '../data/supplements';
import { bottleCost, bottleId, expiryState, forNames, money, unitWord } from '../data/bottles';
import { allowDrivePhotos, canReadPhotos, driveState, onDriveState, photoStore, readPhotoText, shrinkPhoto } from '../data/bottlePhotos';
import { parseLabel } from '../calc/label';
import { aiRead, aiReadingOn, aiToFill } from '../data/bottleAi';
import { keyOf } from '../calc/supplements';
// My bottles: the bottles you've opened, mixed ones included, with what one
// capsule holds and roughly how many are left. New bottle: two photos (kept on
// this device), the label read into ingredients, then checked before saving.
const dayShort = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });
const errText = (e) => (e instanceof Error ? e.message : String(e));
/** Units taken from a bottle since it was opened (from the log's Bottle column). */
export function usedFrom(model, b) {
    return model.supps.log
        .filter((t) => t.bottle && keyOf(t.bottle) === keyOf(b.name) && keyOf(t.name) === keyOf(forNames(b)[0] ?? '') && (!b.opened || t.date >= b.opened) && (!b.finished || t.date <= b.finished))
        .reduce((s, t) => s + (t.pills ?? b.usual), 0);
}
export function leftIn(model, b) {
    if (b.size == null)
        return null;
    const left = Math.max(0, b.size - usedFrom(model, b));
    return { left, runsOut: b.usual > 0 ? addDays(todayIso(), Math.floor(left / b.usual)) : null };
}
export function BottlesPage({ model }) {
    const open = model.supps.bottles.filter((b) => !b.finished).sort((a, b) => (b.opened ?? '').localeCompare(a.opened ?? ''));
    const done = model.supps.bottles.filter((b) => b.finished).sort((a, b) => (b.finished ?? '').localeCompare(a.finished ?? ''));
    const { toast } = useApp();
    const [need, setNeed] = useState(driveState.need);
    const [waiting, setWaiting] = useState(0);
    const [round, setRound] = useState(0);
    const [asking, setAsking] = useState(false);
    const [moving, setMoving] = useState(null);
    useEffect(() => onDriveState(() => setNeed(driveState.need)), []);
    // Photos only on this device (taken before Drive, or offline) upload here.
    const ids = model.supps.bottles.map((b) => b.id);
    useEffect(() => {
        let live = true;
        void photoStore.sync(ids, (done, of) => { if (live)
            setMoving(of > 0 && done < of ? { done, of } : null); }).then((r) => {
            if (!live)
                return;
            setMoving(null);
            setWaiting(r.waiting);
            if (r.uploaded)
                toast(`${r.uploaded} photo${r.uploaded === 1 ? '' : 's'} saved to your Google Drive`);
        });
        return () => { live = false; };
    }, [ids.join('\n'), round]);
    const allow = async () => {
        setAsking(true);
        try {
            await allowDrivePhotos();
            setRound((r) => r + 1);
        }
        catch (e) {
            toast(errText(e));
        }
        setAsking(false);
    };
    return (_jsxs("div", { class: "page", children: [_jsxs("div", { children: [_jsx("a", { class: "small", href: "#/supplements", children: "\u2039 My supplements" }), _jsx("h1", { children: "My bottles" })] }), (need || waiting > 0) && (_jsxs("div", { class: "card stack", style: { gap: '8px' }, children: [_jsx("b", { children: "Keep bottle photos in your Google Drive" }), _jsxs("div", { class: "small muted", children: ["Photos go in a private folder in your Drive, so they show on every device and browser. The app can only see the files it makes there, nothing else in your Drive.", waiting > 0 ? ` ${waiting} photo${waiting === 1 ? '' : 's'} on this device still to upload.` : ''] }), _jsx("button", { class: "btn primary", disabled: asking, onClick: allow, children: asking ? 'Opening Google…' : need ? 'Allow Google Drive' : 'Upload now' })] })), moving && _jsxs("div", { class: "banner small", children: ["Saving photos to your Google Drive: ", moving.done, " of ", moving.of, ". Keep this screen open until it's done."] }), _jsx("a", { class: "btn primary", href: "#/supplements/bottles/new", style: { textAlign: 'center' }, children: "New bottle" }), !model.supps.bottles.length && (_jsx("div", { class: "card small muted", children: "No bottles yet. Add one when you open a new bottle, mixed ones especially: each capsule's ingredients are then counted as their own supplements when you tick it on Today. Bottles are optional, a supplement with no bottle keeps your usual amount." })), open.length > 0 && _jsx("div", { class: "supp-slot-label", children: "Open" }), open.map((b) => _jsx(BottleCard, { model: model, b: b }, `${b.id}#${round}`)), done.length > 0 && _jsx("div", { class: "supp-slot-label", children: "Finished" }), done.map((b) => _jsx(BottleCard, { model: model, b: b }, `${b.id}#${round}`)), _jsxs("div", { class: "small muted", children: ["Bottles are kept in the ", model.settings.tabs.suppBottles, " tab of your sheet. Label photos are kept in a private \"Health dashboard bottle photos\" folder in your Google Drive, with a copy on this device."] })] }));
}
function BottleCard({ model, b }) {
    const { finishBottle, toast } = useApp();
    const [photo, setPhoto] = useState({ front: null, label: null });
    const [view, setView] = useState(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        let live = true;
        void Promise.all([photoStore.get(b.id, 'front'), photoStore.get(b.id, 'label')]).then(([front, label]) => { if (live)
            setPhoto({ front, label }); });
        return () => { live = false; };
    }, [b.id]);
    const left = !b.finished ? leftIn(model, b) : null;
    const exp = !b.finished ? expiryState(b.expires, todayIso()) : '';
    const cost = bottleCost(b);
    const low = left && left.left <= b.usual * 7;
    const addPhoto = async (side, file) => {
        if (!file)
            return;
        try {
            const url = await shrinkPhoto(file);
            await photoStore.put(b.id, side, url);
            setPhoto((p) => ({ ...p, [side]: url }));
        }
        catch (e) {
            toast(errText(e));
        }
    };
    const finish = async (date) => {
        setBusy(true);
        try {
            await finishBottle(b, date);
            toast(date ? `${b.name}: finished` : `${b.name}: open again`);
        }
        catch (e) {
            toast(errText(e));
        }
        setBusy(false);
    };
    return (_jsxs("div", { class: "card stack", children: [_jsxs("div", { class: "bottle-head", children: [photo.front || photo.label
                        ? _jsx("button", { class: "bottle-thumb", "aria-label": `Show the ${b.name} label photo`, onClick: () => setView(photo.label ?? photo.front), children: _jsx("img", { src: photo.front ?? photo.label ?? '', alt: "" }) })
                        : _jsxs("label", { class: "bottle-thumb empty", children: [_jsx("span", { class: "small", children: "Add photo" }), _jsx("input", { type: "file", accept: "image/*", capture: "environment", class: "sr-only", onChange: (e) => void addPhoto('label', e.target.files?.[0]) })] }), _jsxs("div", { style: { minWidth: 0 }, children: [_jsxs("div", { style: { fontWeight: 700 }, children: [b.name, low && _jsx("span", { class: "status-pill bad", style: { marginLeft: '6px' }, children: "Running low" }), exp === 'expired' && _jsx("span", { class: "status-pill bad", style: { marginLeft: '6px' }, children: "Expired" }), exp === 'soon' && _jsx("span", { class: "status-pill bad", style: { marginLeft: '6px' }, children: "Expires soon" }), !b.ings.length && _jsx("span", { class: "status-pill", style: { marginLeft: '6px' }, children: "Needs details" })] }), _jsxs("div", { class: "small muted", children: ["For ", forNames(b).join(', '), " \u00B7 ", unitWord(b.usual, b.per), " usually", b.opened ? ` · opened ${formatShort(b.opened)}` : '', b.finished ? ` · finished ${formatShort(b.finished)}${b.opened ? `, ${daysBetween(b.opened, b.finished) + 1} days` : ''}` : ''] })] })] }), left && (_jsxs("div", { children: [_jsxs("div", { class: "between small", style: { marginBottom: '4px' }, children: [_jsxs("span", { children: [_jsxs("b", { children: ["About ", Math.round(left.left), " of ", b.size] }), " left"] }), left.runsOut && _jsxs("span", { class: "muted", children: ["Runs out about ", dayShort(left.runsOut)] })] }), _jsx("div", { class: "supp-bar", role: "img", "aria-label": `About ${Math.round(left.left)} of ${b.size} left`, children: _jsx("div", { style: { width: `${(left.left / (b.size || 1)) * 100}%` } }) })] })), _jsx("div", { class: "chips", children: b.ings.map((g) => _jsxs("span", { class: "status-pill", children: [g.countsAs, " ", fmtAmount(g.amount, g.unit)] }, g.ingredient)) }), _jsxs("div", { class: "small muted", children: ["Per ", b.per, ".", b.expires ? ` Expires ${formatShort(b.expires)}.` : '', photo.front || photo.label ? ` ${photoStore.where}.` : ''] }), cost && _jsxs("div", { class: "small", children: [money(b.cost), " a bottle \u00B7 ", money(cost.perUnit), " a ", b.per, " \u00B7 about ", money(cost.perMonth), " a month at ", unitWord(b.usual, b.per), " a day"] }), b.link && /^https:\/\//.test(b.link) && _jsx("a", { class: "small", href: b.link, target: "_blank", rel: "noopener noreferrer", style: { fontWeight: 600 }, children: "Product page \u203A" }), (photo.front || photo.label) && (_jsxs("div", { class: "row", style: { gap: '8px' }, children: [photo.front && _jsx("button", { class: "btn small-btn", onClick: () => setView(photo.front), children: "Front photo" }), photo.label && _jsx("button", { class: "btn small-btn", onClick: () => setView(photo.label), children: "Label photo" })] })), _jsxs("div", { class: "row", style: { gap: '8px' }, children: [_jsx("a", { class: `btn${b.ings.length ? '' : ' primary'}`, href: `#/supplements/bottles/edit/${encodeURIComponent(b.id)}`, style: { flex: 1, textAlign: 'center' }, children: b.ings.length ? 'Edit' : 'Add the details' }), _jsx("button", { class: "btn", disabled: busy, onClick: () => finish(b.finished ? null : todayIso()), style: { flex: 1 }, children: b.finished ? 'Open again' : 'Finished' })] }), view && (_jsx("div", { class: "supp-sheet", role: "dialog", "aria-modal": "true", "aria-label": `${b.name} photo`, onClick: () => setView(null), children: _jsxs("div", { class: "supp-sheet-body stack", children: [_jsx("img", { src: view, alt: `${b.name} label`, style: { width: '100%', borderRadius: '12px' } }), _jsx("button", { class: "btn", onClick: () => setView(null), children: "Close" })] }) }))] }));
}
const PER = ['capsule', 'tablet', 'softgel', 'scoop', 'serve', 'gummy', 'sachet'];
const UNITS = ['mg', 'g', 'mcg', 'IU', 'billion CFU'];
export function NewBottlePage({ model, forName, edit }) {
    const { saveBottle, toast } = useApp();
    const known = model.supps.items.map((i) => i.name);
    const [front, setFront] = useState(null);
    const [label, setLabel] = useState(null);
    useEffect(() => {
        if (!edit)
            return;
        let live = true;
        void Promise.all([photoStore.get(edit.id, 'front'), photoStore.get(edit.id, 'label')]).then(([f, l]) => { if (live) {
            setFront(f);
            setLabel(l);
        } });
        return () => { live = false; };
    }, [edit?.id]);
    const [text, setText] = useState('');
    const [showText, setShowText] = useState(false);
    const [reading, setReading] = useState(false);
    const [name, setName] = useState(edit?.name ?? '');
    const [per, setPer] = useState(edit?.per ?? 'capsule');
    const [size, setSize] = useState(edit?.size != null ? String(edit.size) : '');
    const [usual, setUsual] = useState(edit?.usual ?? 1);
    // Supplements on your plan (or that you take) are ticked to count on Today; the rest are just logged.
    const onPlan = new Set(model.supps.items.filter((i) => i.plan || i.status === 'taking').map((i) => i.key));
    const [forSel, setForSel] = useState(edit?.ings.length ? forNames(edit) : forName ? [forName] : []);
    // A plan supplement named in the product name (say "Electrolytes") is the combined one this bottle is for.
    const stem = (s) => keyOf(s).replace(/s\b/g, '');
    // Every supplement you track (plan, Tracking columns like Electrolytes, your list), not ones that only come from a bottle.
    const planNames = model.supps.items.filter((i) => !i.viaBottle).map((i) => i.name);
    const namedIn = (product) => planNames.filter((n) => stem(n).length > 2 && stem(product).includes(stem(n)));
    /** Pre-ticks what a reading found: ingredients on your plan, plus a combined plan supplement named in the product name. Nothing else. */
    const addFor = (names, product = name) => {
        const add = [...namedIn(product), ...names.filter((n) => onPlan.has(keyOf(n)))];
        setForSel((s) => [...s, ...add.filter((n) => !s.some((x) => keyOf(x) === keyOf(n)))]);
    };
    const toggleFor = (n) => setForSel((s) => (s.some((x) => keyOf(x) === keyOf(n)) ? s.filter((x) => keyOf(x) !== keyOf(n)) : [...s, n]));
    const [opened, setOpened] = useState(edit?.opened ?? todayIso());
    const [expires, setExpires] = useState(edit?.expires ?? '');
    const [costText, setCostText] = useState(edit?.cost != null ? String(edit.cost) : '');
    const [link, setLink] = useState(edit?.link ?? '');
    const [rows, setRows] = useState(() => (edit?.ings ?? []).map((g) => ({ ...g, amountText: String(g.amount) })));
    const [busy, setBusy] = useState(false);
    const [aiOn, setAiOn] = useState(false);
    const [aiBusy, setAiBusy] = useState(null);
    const [aiDone, setAiDone] = useState(null);
    useEffect(() => { let live = true; void aiReadingOn().then((on) => { if (live)
        setAiOn(on); }); return () => { live = false; }; }, []);
    /** Puts an AI reading into the form. Ingredients are replaced; other fields are only filled when empty. */
    const applyAi = (f, from) => {
        if (f.name && !name.trim())
            setName(f.name);
        if (f.ings.length) {
            setRows(f.ings.map((g) => ({ ...g, amountText: String(g.amount) })));
            setPer(f.per);
            addFor(f.ings.filter((g) => !g.part).map((g) => g.countsAs), name.trim() || f.name);
        }
        if (f.size && !size)
            setSize(String(f.size));
        if (f.expires && !expires)
            setExpires(f.expires);
        if (f.cost && !costText)
            setCostText(String(f.cost));
        setAiDone({ from, unsure: f.unsure });
    };
    const aiPhoto = async () => {
        if (!label && !front)
            return;
        setAiBusy('photo');
        try {
            applyAi(aiToFill(await aiRead({ image: label ?? undefined, front: front ?? undefined }), known), 'your photos');
        }
        catch (e) {
            toast(errText(e));
        }
        setAiBusy(null);
    };
    const aiPage = async () => {
        const u = link.trim();
        if (!/^https:\/\//.test(u)) {
            toast('Paste the full product page link, starting https://');
            return;
        }
        setAiBusy('page');
        try {
            applyAi(aiToFill(await aiRead({ url: u }), known), 'the product page');
        }
        catch (e) {
            toast(errText(e));
        }
        setAiBusy(null);
    };
    const snap = async (side, file) => {
        if (!file)
            return;
        try {
            const url = await shrinkPhoto(file);
            if (side === 'front')
                setFront(url);
            else
                setLabel(url);
        }
        catch (e) {
            toast(errText(e));
        }
    };
    const fill = (t) => {
        const r = parseLabel(t, known);
        if (!r.ings.length) {
            toast('No amounts found in that text. Check it, or add the ingredients below.');
            return;
        }
        setRows(r.ings.map((g) => ({ ...g, amountText: String(g.amount) })));
        if (r.size && !size)
            setSize(String(r.size));
        if (r.expires && !expires)
            setExpires(r.expires);
        if (r.per)
            setPer(r.per);
        addFor(r.ings.filter((g) => !g.part).map((g) => g.countsAs), name.trim() || r.name);
    };
    const read = async () => {
        if (!label) {
            setShowText(true);
            return;
        }
        setReading(true);
        try {
            const t = await readPhotoText(label);
            if (t) {
                setText(t);
                fill(t);
                setShowText(true);
            }
            else
                setShowText(true);
        }
        catch (e) {
            toast(`Couldn't read the photo here (${errText(e)}). Paste or type the label instead.`);
            setShowText(true);
        }
        setReading(false);
    };
    const setRow = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    const counted = rows.filter((r) => !r.part && r.ingredient.trim() && Number(r.amountText) > 0);
    const forOptions = [...namedIn(name), ...counted.map((r) => r.countsAs.trim()).filter(Boolean), ...forSel].filter((n, i, a) => a.findIndex((x) => keyOf(x) === keyOf(n)) === i);
    const otherPlan = planNames.filter((n) => !forOptions.some((x) => keyOf(x) === keyOf(n)));
    const ingKeys = new Set(counted.map((r) => keyOf(r.countsAs)));
    const forChosen = forOptions.filter((n) => forSel.some((x) => keyOf(x) === keyOf(n)));
    const complete = !!name.trim() && counted.length > 0 && forChosen.length > 0;
    const canSave = !!name.trim();
    const save = async () => {
        if (!canSave)
            return;
        setBusy(true);
        try {
            const b = {
                name: name.trim(), per, usual, size: Number(size) || null, opened, finished: edit?.finished ?? null, forName: forChosen.join('; ') || counted[0]?.countsAs.trim() || name.trim(),
                expires: (expires || null), cost: Number(costText.replace(/[$,\s]/g, '')) || null, link: /^https:\/\//.test(link.trim()) ? link.trim() : '',
                ings: counted.map((r) => ({ ingredient: r.ingredient.trim(), amount: Number(r.amountText), unit: normUnit(r.unit) || 'mg', countsAs: r.countsAs.trim() || r.ingredient.trim() })),
            };
            const id = bottleId(b.name, b.opened);
            if (front)
                await photoStore.put(id, 'front', front);
            if (label)
                await photoStore.put(id, 'label', label);
            if (edit && edit.id !== id)
                await photoStore.remove(edit.id);
            await saveBottle(b, edit);
            toast(complete ? `${b.name} saved` : `${b.name} saved. Add the details any time from My bottles.`);
            location.hash = '#/supplements/bottles';
        }
        catch (e) {
            toast(errText(e));
        }
        setBusy(false);
    };
    return (_jsxs("div", { class: "page", children: [_jsxs("div", { children: [_jsx("a", { class: "small", href: "#/supplements/bottles", children: "\u2039 My bottles" }), _jsx("h1", { children: edit ? `Edit ${edit.name}` : "New bottle" })] }), _jsxs("div", { class: "card stack", children: [_jsx("h2", { style: { margin: 0, fontSize: '16px' }, children: "1. Photos" }), _jsxs("div", { class: "small muted", children: ["The front, and the ingredients panel. ", photoStore.where, ": they're not put in your sheet."] }), _jsxs("div", { class: "bottle-shots", children: [_jsx(PhotoSlot, { title: "Front", url: front, onPick: (f) => snap('front', f) }), _jsx(PhotoSlot, { title: "Ingredients", url: label, onPick: (f) => snap('label', f) })] }), aiOn && _jsxs(_Fragment, { children: [_jsx("button", { class: "btn primary", disabled: (!label && !front) || !!aiBusy, onClick: aiPhoto, children: aiBusy === 'photo' ? 'Reading…' : 'Fill in with AI' }), _jsx("div", { class: "small muted", children: label || front ? 'Sends only these photos to the AI, through your own Cloudflare helper. Nothing about you, and they aren’t kept there.' : 'Add a photo of the ingredients panel first.' }), _jsxs("label", { class: "small field", children: ["Or paste the shop's page for this product", _jsx("input", { type: "url", value: link, onInput: (e) => setLink(e.target.value), placeholder: "https://" })] }), _jsx("button", { class: "btn", disabled: !/^https:\/\//.test(link.trim()) || !!aiBusy, onClick: aiPage, children: aiBusy === 'page' ? 'Reading the page…' : 'Fill in from the page' })] }), _jsx("button", { class: `btn${aiOn ? '' : ' primary'}`, disabled: reading, onClick: read, children: reading ? 'Reading…' : aiOn ? 'Type or paste the label instead' : label && canReadPhotos() ? 'Read the label' : 'Enter the label' })] }), aiDone && (_jsxs("div", { class: "card stack", style: { gap: '8px' }, children: [_jsxs("div", { class: "small", style: { background: 'var(--good-soft)', borderRadius: '10px', padding: '8px 10px' }, children: ["Filled in from ", aiDone.from, ". Check it below, then save."] }), aiDone.unsure.map((u, i) => _jsx("div", { class: "small", style: { background: 'var(--warn-bg)', borderRadius: '10px', padding: '8px 10px' }, children: u }, i))] })), showText && (_jsxs("div", { class: "card stack", children: [_jsx("h2", { style: { margin: 0, fontSize: '16px' }, children: "2. Label text" }), !canReadPhotos() && _jsx("div", { class: "small muted", children: "This browser can't read photos by itself yet. Quickest way: open the photo in Google Photos, tap Lens, Copy text, and paste it here. Or type the ingredients." }), _jsx("textarea", { rows: 7, value: text, onInput: (e) => setText(e.target.value), placeholder: 'Total elemental zinc: 20 mg\nGlycine 200 mg\n…', style: { width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: '14px' }, "aria-label": "Label text" }), _jsx("button", { class: "btn", disabled: !text.trim(), onClick: () => fill(text), children: "Fill in the ingredients" }), label && _jsx("img", { src: label, alt: "Ingredients photo", style: { width: '100%', borderRadius: '12px' } })] })), _jsxs("div", { class: "card stack", children: [_jsxs("h2", { style: { margin: 0, fontSize: '16px' }, children: [showText ? '3' : '2', ". Check and save"] }), _jsxs("label", { class: "small field", children: ["Product", _jsx("input", { value: name, onInput: (e) => setName(e.target.value), placeholder: "Brand and product name" })] }), _jsxs("div", { class: "row", style: { flexWrap: 'wrap', gap: '10px' }, children: [_jsxs("label", { class: "small field", children: ["Amounts are per", _jsx("select", { value: per, onChange: (e) => setPer(e.target.value), children: PER.map((p) => _jsx("option", { value: p, children: p }, p)) })] }), _jsxs("label", { class: "small field", children: ["Bottle size", _jsx("input", { inputMode: "numeric", value: size, onInput: (e) => setSize(e.target.value), placeholder: "60", style: { width: '80px' } })] }), _jsxs("label", { class: "small field", children: ["Opened", _jsx("input", { type: "date", value: opened, onInput: (e) => setOpened(e.target.value) })] }), _jsxs("label", { class: "small field", children: ["Expires", _jsx("input", { type: "date", value: expires, onInput: (e) => setExpires(e.target.value) })] }), _jsxs("label", { class: "small field", children: ["Cost", _jsx("input", { inputMode: "decimal", value: costText, onInput: (e) => setCostText(e.target.value), placeholder: "$", style: { width: '90px' } })] })] }), !aiOn && _jsxs("label", { class: "small field", children: ["Product page (optional)", _jsx("input", { type: "url", value: link, onInput: (e) => setLink(e.target.value), placeholder: "https://" })] }), (() => { const c = bottleCost({ cost: Number(costText.replace(/[$,\s]/g, '')) || null, size: Number(size) || null, usual }); return c ? _jsxs("div", { class: "small muted", children: [money(c.perUnit), " a ", per, ", about ", money(c.perMonth), " a month at ", unitWord(usual, per), " a day."] }) : null; })(), _jsxs("div", { class: "supp-slot-label", children: ["Per ", per, ", and what each counts as"] }), !rows.length && _jsx("div", { class: "small muted", children: "Read or enter the label above, or add the ingredients yourself." }), rows.map((r, i) => (_jsxs("div", { class: `bottle-ing${r.part ? ' part' : ''}`, children: [_jsx("input", { "aria-label": "Ingredient", value: r.ingredient, onInput: (e) => setRow(i, { ingredient: e.target.value }) }), _jsx("input", { "aria-label": "Amount", inputMode: "decimal", value: r.amountText, onInput: (e) => setRow(i, { amountText: e.target.value }), style: { width: '70px' } }), _jsx("select", { "aria-label": "Unit", value: r.unit, onChange: (e) => setRow(i, { unit: e.target.value }), children: [...new Set([...UNITS, r.unit])].map((u) => _jsx("option", { value: u, children: u }, u)) }), _jsxs("label", { class: "small", style: { gridColumn: '1 / -1' }, children: [r.part ? 'Part of a total above, not counted twice. ' : 'Counts as ', !r.part && _jsx("input", { list: "supp-names", "aria-label": "Counts as", value: r.countsAs, onInput: (e) => setRow(i, { countsAs: e.target.value }), style: { width: '150px' } }), _jsx("button", { class: "btn small-btn", style: { marginLeft: '6px' }, onClick: () => setRow(i, { part: !r.part }), children: r.part ? 'Count it' : 'Don’t count' }), _jsx("button", { class: "btn small-btn", style: { marginLeft: '6px' }, "aria-label": `Remove ${r.ingredient}`, onClick: () => setRows((rs) => rs.filter((_, j) => j !== i)), children: "Remove" })] })] }, i))), _jsx("datalist", { id: "supp-names", children: known.map((n) => _jsx("option", { value: n }, n)) }), _jsx("button", { class: "btn small-btn", onClick: () => setRows((rs) => [...rs, { ingredient: '', amount: 0, amountText: '', unit: 'mg', countsAs: '' }]), children: "+ Add an ingredient" }), _jsxs("div", { class: "small field", children: [_jsx("span", { children: "Counts on Today for" }), !forOptions.length && _jsx("span", { class: "muted", children: "Add the ingredients first, or pick a supplement below." }), forOptions.map((n) => (_jsxs("label", { class: "bottle-for", children: [_jsx("input", { type: "checkbox", checked: forChosen.includes(n), onChange: () => toggleFor(n) }), _jsxs("span", { children: [n, !ingKeys.has(keyOf(n)) ? _jsxs("span", { class: "muted", children: [" \u00B7 the whole ", per] }) : !onPlan.has(keyOf(n)) && _jsx("span", { class: "muted", children: " \u00B7 not on your plan" })] })] }, n))), otherPlan.length > 0 && (_jsxs("select", { "aria-label": "Add a supplement from your plan", value: "", onChange: (e) => { const v = e.target.value; if (v)
                                    toggleFor(v); }, children: [_jsx("option", { value: "", children: "+ Counts as another supplement you track\u2026" }), otherPlan.map((n) => _jsx("option", { value: n, children: n }, n))] })), counted.length > 0 && !forChosen.length && _jsx("span", { class: "muted", children: "Tick what this counts as on Today. If your plan treats the mix as one supplement (like electrolytes), pick that one." }), forChosen.length > 1 && _jsxs("span", { class: "muted", children: ["One tap on Today ticks all ", forChosen.length, ", each with its own amount and its own x in Tracking."] }), forOptions.length > forChosen.length && forChosen.length > 0 && _jsx("span", { class: "muted", children: "Unticked ones are still logged with their amounts, without their own x in Tracking." })] }), _jsxs("div", { class: "between", children: [_jsxs("span", { class: "small", children: [_jsx("b", { children: "Usual take" }), _jsx("br", {}), _jsxs("span", { class: "muted", children: ["How many ", per, "s at once"] })] }), _jsxs("div", { class: "row", style: { gap: '6px' }, children: [_jsx("button", { class: "btn", "aria-label": `Fewer ${per}s`, onClick: () => setUsual(Math.max(1, usual - 1)), children: "\u2212" }), _jsx("b", { style: { minWidth: '90px', textAlign: 'center' }, children: unitWord(usual, per) }), _jsx("button", { class: "btn", "aria-label": `More ${per}s`, onClick: () => setUsual(usual + 1), children: "+" })] })] }), counted.length > 0 && (_jsxs("div", { class: "banner small", children: [unitWord(usual, per), " counts as ", counted.map((r) => `${r.countsAs || r.ingredient} ${fmtAmount(Math.round(Number(r.amountText) * usual * 1000) / 1000, normUnit(r.unit) || 'mg')}`).join(', '), "."] })), _jsx("button", { class: "btn primary", disabled: !canSave || busy, onClick: save, children: busy ? 'Saving…' : complete ? 'Save bottle' : 'Save, finish later' }), !canSave && _jsx("div", { class: "small muted", children: "Give it a name to save it. Everything else can be added later from My bottles." }), canSave && !complete && _jsx("div", { class: "small muted", children: "It won't be used on Today until it has at least one ingredient and at least one supplement it counts for." })] })] }));
}
function PhotoSlot({ title, url, onPick }) {
    return (_jsxs("label", { class: `bottle-shot${url ? ' has' : ''}`, children: [url ? _jsx("img", { src: url, alt: `${title} photo` }) : _jsx("span", { children: title }), _jsx("span", { class: "small", children: url ? 'Retake' : 'Take photo' }), _jsx("input", { type: "file", accept: "image/*", capture: "environment", class: "sr-only", onChange: (e) => onPick(e.target.files?.[0]) })] }));
}
