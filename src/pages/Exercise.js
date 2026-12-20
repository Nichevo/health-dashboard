import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, formatWithDay, todayIso, weekStart } from '../data/dates';
import { StatusBar } from '../ui/StatusBar';
import { Card, Meter } from './trends/common';
import { BUILT_IN, MOVES, MUSCLES, WEEKS_TO_STEP, extraMoves, levelKey, moveInfo, parseWeights } from '../calc/exercises';
import { levelText, stepUp } from '../calc/levels';
import { gapMoves, muscleDays } from '../calc/exerciseModel';
import { BodyMap, dayShade, highlightShade } from '../ui/BodyMap';
import { MovePictures, MoveThumb } from '../ui/MovePictures';
import { shortDate } from '../ui/format';
const r2 = (x) => Math.round(x * 100) / 100;
export function ExercisePage({ sub, arg }) {
    const { model } = useApp();
    if (!model)
        return _jsxs("div", { class: "page", children: [_jsx("h1", { children: "Exercise" }), _jsx(StatusBar, {})] });
    if (sub === 'level' && arg)
        return _jsx(LevelDetail, { model: model, k: arg });
    if (sub === 'timer')
        return _jsx(TimerPage, { model: model, k: arg ?? 'plank' });
    if (sub === 'move' && arg)
        return _jsx(MovePage, { model: model, k: arg });
    if (sub === 'map')
        return _jsx(MapPage, { model: model });
    if (sub === 'rules')
        return _jsx(RulesPage, {});
    const tab = sub === 'levels' ? 'levels' : sub === 'guide' ? 'guide' : 'session';
    return (_jsxs("div", { class: "page", children: [_jsx("h1", { children: "Exercise" }), _jsx(StatusBar, {}), _jsx("div", { class: "seg wide", role: "group", "aria-label": "Exercise", children: ['session', 'levels', 'guide'].map((t) => (_jsx("button", { type: "button", "aria-pressed": tab === t ? 'true' : 'false', onClick: () => { location.hash = t === 'session' ? '#/exercise' : `#/exercise/${t}`; }, children: t === 'session' ? 'Session' : t === 'levels' ? 'Levels' : 'Guide' }, t))) }), tab === 'session' && _jsx(Session, { model: model }), tab === 'levels' && _jsx(Levels, { model: model }), tab === 'guide' && _jsx(Guide, { model: model })] }));
}
const strengthConfigs = (model) => model.exercise.configs.filter((c) => c.key !== 'walk' && c.key !== 'steps');
// ---------- session ----------
function Session({ model }) {
    const { saveLog, addExLog, toast } = useApp();
    const today = todayIso();
    const cfgs = strengthConfigs(model);
    // What was just saved counts as today's amount until the fresh copy of the
    // sheet arrives (it loads in the background), so a second tap can't add it twice.
    const [justSaved, setJustSaved] = useState(null);
    const recent = justSaved && justSaved.at > model.snapshot.loadedAt ? justSaved : null;
    const had = (k) => recent && k in recent.v ? recent.v[k] : model.exercise.amounts.get(k)?.get(today)?.v ?? 0;
    // The weight to compare against: today's if one is logged, else the level's.
    const hadKg = (k) => recent && k in recent.kg ? recent.kg[k] : model.exercise.amounts.get(k)?.get(today)?.kg ?? model.exercise.levels.get(k)?.kg ?? null;
    const [vals, setVals] = useState(() => Object.fromEntries(cfgs.map((c) => [c.key, had(c.key)])));
    const [kgs, setKgs] = useState(() => Object.fromEntries(cfgs.map((c) => [c.key, hadKg(c.key)])));
    const [busy, setBusy] = useState(false);
    const week = weekStart(today);
    const strengthDays = new Set();
    for (const c of cfgs)
        for (const d of model.exercise.amounts.get(c.key)?.keys() ?? [])
            if (d >= week)
                strengthDays.add(d);
    const kgChanged = (k) => (kgs[k] ?? null) !== hadKg(k);
    const changed = cfgs.filter((c) => (vals[c.key] ?? 0) !== had(c.key) || (kgChanged(c.key) && (vals[c.key] ?? 0) > 0));
    // A weight picked on a move with no reps yet has nothing to attach to.
    const kgNoReps = cfgs.filter((c) => kgChanged(c.key) && kgs[c.key] != null && (vals[c.key] ?? 0) === 0);
    const save = async () => {
        setBusy(true);
        try {
            const builtIn = changed.filter((c) => BUILT_IN.includes(c.key));
            const extra = changed.filter((c) => !BUILT_IN.includes(c.key));
            let queued = false;
            if (builtIn.length) {
                const r = await saveLog({
                    date: today, fields: {}, supps: {},
                    exercises: Object.fromEntries(builtIn.map((c) => [c.key, String(vals[c.key] ?? 0)])),
                    targets: Object.fromEntries(builtIn.map((c) => [c.key, model.exercise.levels.get(c.key)?.level ?? 0]).filter(([, v]) => v)),
                    kg: Object.fromEntries(builtIn.filter((c) => kgs[c.key] != null && (vals[c.key] ?? 0) > 0).map((c) => [c.key, kgs[c.key]])),
                });
                queued = r.queued;
                // Tracking only has a weight column for dumbbells: other moves keep the day's kg in the Exercise log.
                const kgRows = builtIn
                    .filter((c) => kgs[c.key] != null && (vals[c.key] ?? 0) > 0 && !model.cols.exercises.find((e) => e.def.key === c.key)?.weight)
                    .map((c) => ({ date: today, exercise: c.key, amount: 0, unit: c.unit, kg: kgs[c.key] }));
                if (kgRows.length)
                    await addExLog(kgRows);
            }
            // Added moves: a row for the extra reps, or a weight-only row when only the weight changed.
            const extraRows = extra
                .map((c) => {
                const more = r2((vals[c.key] ?? 0) - had(c.key));
                if (more > 0)
                    return { date: today, exercise: c.key, amount: more, unit: c.unit, kg: kgs[c.key] ?? null };
                if (more === 0 && kgChanged(c.key) && kgs[c.key] != null && (vals[c.key] ?? 0) > 0)
                    return { date: today, exercise: c.key, amount: 0, unit: c.unit, kg: kgs[c.key] };
                return null;
            })
                .filter((r) => r != null);
            if (extraRows.length)
                await addExLog(extraRows);
            setJustSaved({
                at: Date.now(),
                v: Object.fromEntries(changed.map((c) => [c.key, Math.max(vals[c.key] ?? 0, BUILT_IN.includes(c.key) ? 0 : had(c.key))])),
                kg: Object.fromEntries(changed.map((c) => [c.key, kgs[c.key] ?? null])),
            });
            toast(queued ? 'Saved on this device; it goes to your sheet when you are back online' : 'Session saved');
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    const walk = model.exercise.levels.get('walk');
    const steps = model.exercise.levels.get('steps');
    const walkNow = model.exercise.amounts.get('walk')?.get(today)?.v ?? null;
    const stepsNow = model.exercise.amounts.get('steps')?.get(today)?.v ?? null;
    const tip = cfgs.find((c) => (vals[c.key] ?? 0) === 0) ?? cfgs[0];
    const tipInfo = tip && moveInfo(tip.key);
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "card stack", style: { gap: '4px' }, children: [_jsxs("div", { class: "between", children: [_jsx("h2", { style: { margin: 0 }, children: "Today's session" }), _jsxs("span", { class: "small muted", children: ["strength day ", strengthDays.size, " of ", model.settings.strengthGoodDays, " this week"] })] }), cfgs.map((c) => {
                        const lv = model.exercise.levels.get(c.key);
                        const v = vals[c.key] ?? 0;
                        const step = c.unit === 'min' ? 0.25 : 1;
                        const hit = lv != null && v >= lv.level;
                        const info = moveInfo(c.key);
                        return (_jsxs("div", { class: "ex-row", children: [_jsxs("div", { class: "ex-row-top", children: [_jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [_jsx("a", { href: `#/exercise/move/${c.key}`, class: "ex-name", children: c.name }), _jsxs("div", { class: "small muted", children: ["level ", lv ? levelText(lv.level, c, lv.kg) : '–'] })] }), info?.timed && _jsx("a", { class: "btn small-btn", href: `#/exercise/timer/${c.key}`, children: "Timer" }), _jsxs("div", { class: "quick-row", children: [_jsx("button", { class: "btn", type: "button", "aria-label": `Less ${c.name}`, onClick: () => setVals({ ...vals, [c.key]: Math.max(0, r2(v - step)) }), children: "\u2212" }), _jsx("div", { class: `quick-val${hit ? ' good' : ''}`, children: v }), _jsx("button", { class: "btn", type: "button", "aria-label": `More ${c.name}`, onClick: () => setVals({ ...vals, [c.key]: v === 0 && lv ? lv.level : r2(v + step) }), children: "+" })] })] }), c.weights.length > 0 ? (_jsxs("div", { class: "ex-kg", role: "group", "aria-label": `${c.name} weight`, children: [_jsx("span", { class: "small muted", children: "Weight" }), _jsx("button", { type: "button", class: "chip", "aria-pressed": kgs[c.key] == null ? 'true' : 'false', onClick: () => setKgs({ ...kgs, [c.key]: null }), children: "None" }), c.weights.map((w) => _jsxs("button", { type: "button", class: "chip", "aria-pressed": kgs[c.key] === w ? 'true' : 'false', onClick: () => setKgs({ ...kgs, [c.key]: w }), children: [w, " kg"] }, w)), _jsx("a", { class: "chip ex-kg-add", href: `#/exercise/level/${c.key}`, "aria-label": `Add a weight for ${c.name}`, children: "+" })] })) : !info?.timed && (_jsx("a", { class: "small ex-kg-link", href: `#/exercise/level/${c.key}`, children: "+ Use a weight" }))] }, c.key));
                    }), kgNoReps.length > 0 && (_jsxs("div", { class: "small muted", style: { marginTop: '8px' }, children: ["Add reps to ", kgNoReps.map((c) => c.name).join(' and '), " to save ", kgNoReps.length === 1 ? 'its' : 'their', " weight."] })), _jsx("button", { class: "btn primary block", type: "button", disabled: busy || !changed.length, onClick: save, style: { marginTop: '8px' }, children: busy ? 'Saving…' : 'Save session' }), _jsx("div", { class: "small muted", children: "The first + fills in your level; then adjust. Saves to the same Actual columns as the Log." })] }), (walk || steps) && (_jsx(Card, { title: "Walking today", note: "So far today, up to the last Oura sync.", children: _jsxs("div", { class: "stack", children: [walk && _jsx(Meter, { label: "Walking", source: "Oura", value: walkNow, target: walk.level, unit: "min" }), steps && _jsx(Meter, { label: "Steps", source: "Oura", value: stepsNow, target: steps.level, unit: "" })] }) })), tipInfo && (_jsxs("a", { class: "card ex-tip", href: `#/exercise/move/${tipInfo.key}`, children: [_jsxs("div", { style: { flex: 1 }, children: [_jsxs("b", { children: ["Form tip: ", tipInfo.name.toLowerCase()] }), _jsx("div", { class: "small muted", children: tipInfo.cues[1] ?? tipInfo.cues[0] })] }), _jsx("span", { "aria-hidden": "true", children: "\u203A" })] }))] }));
}
// ---------- levels ----------
function WeekDots({ l }) {
    const last = l.weeks.slice(-WEEKS_TO_STEP);
    const pad = Array.from({ length: WEEKS_TO_STEP - last.length });
    return (_jsxs("span", { class: "ex-dots", "aria-hidden": "true", children: [pad.map((_, i) => _jsx("span", { class: "ex-dot" }, `p${i}`)), last.map((w) => _jsx("span", { class: `ex-dot ${w.result === 'good' ? 'full' : w.hit > 0 ? 'half' : ''}` }, w.week))] }));
}
function Levels({ model }) {
    const { saveLevels, toast } = useApp();
    const today = todayIso();
    const monday = weekStart(today);
    const all = model.exercise.configs.map((c) => ({ c, l: model.exercise.levels.get(c.key) })).filter((x) => x.l);
    const recent = all.filter((x) => (x.l.why === 'Step up' || x.l.why === 'Heavier') && x.l.since >= monday);
    const hold = async (c, l) => {
        const prev = [...l.history].reverse().find((h) => h.date < l.since);
        if (!prev)
            return;
        try {
            await saveLevels([{ date: today, exercise: c.key, level: prev.level, unit: c.unit, kg: prev.kg, why: 'Set by hand' }]);
            toast(`${c.name} held at ${levelText(prev.level, c, prev.kg)}`);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
    };
    return (_jsxs(_Fragment, { children: [recent.map(({ c, l }) => {
                const prev = [...l.history].reverse().find((h) => h.date < l.since);
                return (_jsxs("div", { class: "card ex-stepped", children: [_jsxs("div", { class: "small", style: { fontWeight: 700, letterSpacing: '.04em' }, children: ["STEPPED UP ", shortDate(l.since).toUpperCase()] }), _jsxs("b", { style: { fontSize: '16px' }, children: [c.name, ": ", prev ? levelText(prev.level, c, prev.kg) : '', " \u2192 ", levelText(l.level, c, l.kg)] }), _jsxs("div", { class: "small", children: [l.why === 'Heavier' ? 'You reached the most reps at the lighter weight, so it moved up a weight and the reps start lower.' : `You hit your level on ${c.goodDays}+ days for ${WEEKS_TO_STEP} weeks running.`, " Too much?"] }), prev && _jsx("div", { class: "row", style: { marginTop: '6px' }, children: _jsxs("button", { class: "btn small-btn", type: "button", onClick: () => hold(c, l), children: ["Hold at ", levelText(prev.level, c, prev.kg)] }) })] }, c.key));
            }), _jsxs("div", { class: "card", children: [_jsxs("div", { class: "card-title", children: [_jsx("h2", { children: "Your levels" }), _jsx("a", { class: "small", href: "#/exercise/rules", children: "How it works" })] }), _jsxs("div", { class: "small muted", children: ["Each one started from what you actually did lately. Hit it on enough days a week for ", WEEKS_TO_STEP, " weeks in a row and it steps up."] }), all.map(({ c, l }) => {
                        const up = stepUp(c, l.level, l.kg);
                        return (_jsxs("a", { class: "ex-level", href: `#/exercise/level/${c.key}`, children: [_jsx("span", { style: { fontWeight: 600 }, children: c.name }), _jsx("span", { style: { fontWeight: 700, textAlign: 'right' }, children: levelText(l.level, c, l.kg) }), _jsxs("span", { class: "small muted row", children: [_jsx(WeekDots, { l: l }), l.good ? `${l.good} of ${WEEKS_TO_STEP} good weeks` : l.weeks.length ? 'counting from this week' : 'new level'] }), _jsx("span", { class: "small muted", style: { textAlign: 'right' }, children: up ? `next ${levelText(up.level, c, up.kg)}` : 'at your max' })] }, c.key));
                    }), _jsxs("div", { class: "small muted", style: { marginTop: '8px' }, children: ["Dots are the last ", WEEKS_TO_STEP, " weeks: filled = a good week, half = some days at the level, empty = none."] })] })] }));
}
function LevelChart({ model, c, l }) {
    const today = todayIso();
    const from = addDays(weekStart(today), -7 * 11);
    const amounts = [...(model.exercise.amounts.get(c.key) ?? new Map())].filter(([d]) => d >= from && d <= today);
    const levels = l.history;
    const lvAt = (d) => { let v = null; for (const h of levels) {
        if (h.date <= d)
            v = h.level;
    } return v; };
    const days = [];
    for (let d = from; d <= today; d = addDays(d, 1))
        days.push(d);
    const maxV = Math.max(c.max * 0.5, ...amounts.map(([, a]) => a.v), ...days.map((d) => lvAt(d) ?? 0)) * 1.1 || 1;
    const W = 340, H = 150, x0 = 28;
    const x = (i) => x0 + (i / Math.max(1, days.length - 1)) * (W - x0 - 4);
    const y = (v) => H - 18 - (v / maxV) * (H - 28);
    let path = '';
    days.forEach((d, i) => { const v = lvAt(d); if (v == null)
        return; path += `${path ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `; });
    const idx = new Map(days.map((d, i) => [d, i]));
    return (_jsxs("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${c.name}: level over the last 12 weeks with each logged day`, style: { width: '100%', height: 'auto' }, children: [_jsx("line", { x1: x0, x2: W, y1: H - 18, y2: H - 18, stroke: "var(--line)" }), _jsx("text", { x: 0, y: y(l.level) + 4, "font-size": 10, fill: "var(--muted)", children: c.unit === 'steps' ? `${Math.round(l.level / 1000)}k` : l.level }), _jsx("path", { d: path, fill: "none", stroke: "var(--accent)", "stroke-width": 2.5 }), amounts.map(([d, a]) => {
                const lv = lvAt(d);
                return _jsx("circle", { cx: x(idx.get(d)), cy: y(a.v), r: 3.2, fill: lv == null ? 'var(--accent-faint)' : a.v >= lv ? 'var(--good)' : 'var(--goal)', children: _jsx("title", { children: `${formatWithDay(d)}: ${a.v}` }) }, d);
            }), _jsx("text", { x: x0, y: H - 4, "font-size": 10, fill: "var(--muted)", children: shortDate(from) }), _jsx("text", { x: W - 4, y: H - 4, "font-size": 10, fill: "var(--muted)", "text-anchor": "end", children: "today" })] }));
}
function LevelDetail({ model, k }) {
    const { saveLevels, saveSettings, toast } = useApp();
    const c = model.exercise.configs.find((x) => x.key === k);
    const l = model.exercise.levels.get(k);
    const raw = model.settings.raw;
    const [setTo, setSetTo] = useState('');
    const [rules, setRules] = useState(() => ({
        step: raw[levelKey(k, 'step')] ?? '', max: raw[levelKey(k, 'max')] ?? '', weights: raw[levelKey(k, 'weights')] ?? '', reset: raw[levelKey(k, 'reset')] ?? '',
    }));
    const [busy, setBusy] = useState(false);
    if (!c || !l)
        return _jsxs("div", { class: "page", children: [_jsx("a", { href: "#/exercise/levels", children: "\u2039 Levels" }), _jsx("div", { class: "card muted", children: "No level for that exercise." })] });
    const info = moveInfo(k);
    const today = todayIso();
    const write = async (level, kg) => {
        setBusy(true);
        try {
            await saveLevels([{ date: today, exercise: k, level: r2(level), unit: c.unit, kg, why: 'Set by hand' }]);
            toast(`${c.name} set to ${levelText(level, c, kg)}`);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    const saveRules = async () => {
        setBusy(true);
        try {
            const out = { [levelKey(k, 'step')]: rules.step.trim(), [levelKey(k, 'max')]: rules.max.trim() };
            out[levelKey(k, 'weights')] = parseWeights(rules.weights).join(', ');
            if (info?.weighted || parseWeights(rules.weights).length)
                out[levelKey(k, 'reset')] = rules.reset.trim();
            await saveSettings(out);
            toast('Rules saved');
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    const resultText = (w) => w.result === 'away' ? 'Nothing logged' : w.result === 'good' ? (w.change ? `Good week · ${w.change.toLowerCase()}` : 'Good week') : (w.change ? `Short · ${w.change.toLowerCase()}` : 'Short week');
    const kgSeen = [...new Set([...(model.exercise.amounts.get(k)?.values() ?? [])].map((a) => a.kg).filter((x) => !!x))].sort((a, b) => a - b);
    return (_jsxs("div", { class: "page", children: [_jsx("a", { href: "#/exercise/levels", children: "\u2039 Levels" }), _jsx("h1", { children: c.name }), _jsxs("div", { class: "card", children: [_jsxs("div", { class: "between", children: [_jsx("h2", { style: { margin: 0 }, children: "Level now" }), _jsx("b", { style: { fontSize: '22px' }, children: levelText(l.level, c, l.kg) })] }), _jsxs("div", { class: "small muted", children: ["Since ", formatWithDay(l.since), " (", l.why.toLowerCase(), "). This week: ", l.thisWeek.hit, " of ", l.thisWeek.need, " days at the level. ", l.atMax ? 'At your max.' : `Next: ${l.next}.`] }), _jsx(LevelChart, { model: model, c: c, l: l }), _jsx("div", { class: "small muted", children: "Blue line: your level. Dots: days logged, green at or over the level, orange under, pale before levels started." })] }), l.weeks.length > 0 && (_jsx(Card, { title: "Week by week", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Week of" }), _jsx("th", { class: "num", children: "Days at level" }), _jsx("th", { children: "Result" })] }) }), _jsx("tbody", { children: [...l.weeks].reverse().slice(0, 12).map((w) => _jsxs("tr", { children: [_jsx("td", { children: shortDate(w.week) }), _jsxs("td", { class: "num", children: [w.hit, " of ", w.logged] }), _jsx("td", { children: resultText(w) })] }, w.week)) })] }) }) })), _jsx(Card, { title: "Change it yourself", note: "Every change, yours or automatic, is a row in the Exercise levels tab with the reason.", children: _jsxs("div", { class: "row", style: { flexWrap: 'wrap' }, children: [_jsx("button", { class: "btn small-btn", type: "button", disabled: busy || l.level - c.step < c.min - 1e-9, onClick: () => write(l.level - c.step, l.kg), children: "Step down" }), !l.atMax && _jsx("button", { class: "btn small-btn", type: "button", disabled: busy, onClick: () => { const u = stepUp(c, l.level, l.kg); if (u)
                                void write(u.level, u.kg); }, children: "Step up now" }), _jsxs("label", { class: "field", style: { width: '110px' }, children: [_jsx("span", { class: "sr-only", children: "New level" }), _jsx("input", { type: "text", inputMode: "decimal", placeholder: "number", value: setTo, onInput: (e) => setSetTo(e.target.value) })] }), _jsx("button", { class: "btn small-btn", type: "button", disabled: busy || !(Number(setTo) > 0), onClick: () => write(Number(setTo), l.kg), children: "Set" })] }) }), _jsxs(Card, { title: "Rules for this one", note: info?.weighted || c.weights.length ? 'With weights listed, reaching the max reps moves you up to the next weight and the reps go back to the reset number.' : 'At the max the level stops going up. Add weights (kg) if you hold a dumbbell or plate for this one.', children: [_jsxs("div", { class: "form-grid", children: [_jsxs("label", { class: "field", children: ["Step", _jsx("input", { type: "text", inputMode: "decimal", placeholder: String(c.step), value: rules.step, onInput: (e) => setRules({ ...rules, step: e.target.value }) })] }), _jsxs("label", { class: "field", children: ["Max", _jsx("input", { type: "text", inputMode: "decimal", placeholder: String(c.max), value: rules.max, onInput: (e) => setRules({ ...rules, max: e.target.value }) })] }), _jsxs("label", { class: "field", children: ["Weights (kg)", !info?.weighted && _jsx("span", { class: "small muted", children: " \u00B7 optional" }), _jsx("input", { type: "text", placeholder: kgSeen.length ? kgSeen.join(', ') : 'e.g. 12, 17', value: rules.weights, onInput: (e) => setRules({ ...rules, weights: e.target.value }) })] }), (info?.weighted || !!rules.weights.trim()) && _jsxs("label", { class: "field", children: ["Reps after a heavier weight", _jsx("input", { type: "text", inputMode: "numeric", placeholder: String(c.resetReps), value: rules.reset, onInput: (e) => setRules({ ...rules, reset: e.target.value }) })] })] }), kgSeen.length > 0 && !rules.weights && _jsxs("div", { class: "small muted", style: { marginTop: '6px' }, children: ["Weights you've logged: ", kgSeen.join(', '), " kg."] }), _jsx("button", { class: "btn primary", type: "button", disabled: busy, onClick: saveRules, style: { marginTop: '10px' }, children: "Save rules" })] })] }));
}
function RulesPage() {
    const rules = [
        ['Starting level', 'What you did on a typical day you logged in the last 4 weeks, rounded down to a step. Nothing logged: the lowest level.'],
        ['Good week', 'The level reached on enough days, Monday to Sunday: 3 for strength (Settings › Exercise levels), 5 for walking and steps.'],
        ['Step up', `After ${WEEKS_TO_STEP} good weeks in a row, up one step, to the max you set.`],
        ['Heavier weight', 'For dumbbell moves with weights listed: past the max reps it moves to the next weight and the reps start again lower.'],
        ['Short week', 'The count starts again; the level stays.'],
        ['Ease back', `${WEEKS_TO_STEP} weeks in a row well under the level (fewer than half the days needed): down one step.`],
        ['Back from a break', '2+ weeks with nothing logged (a trip, being sick): restarts from what you do in your first week back, if that is lower.'],
        ['Your say', 'Hold, step down, step up or set any number on an exercise\'s page. Every change is a row in the Exercise levels tab.'],
    ];
    return (_jsxs("div", { class: "page", children: [_jsx("a", { href: "#/exercise/levels", children: "\u2039 Levels" }), _jsx("h1", { children: "How levels step up" }), _jsx("div", { class: "card", children: rules.map(([a, b]) => _jsxs("div", { class: "ex-rule", children: [_jsx("b", { children: a }), _jsx("div", { class: "small", children: b })] }, a)) }), _jsx("div", { class: "small muted", children: "Step, max and weights are set per exercise on its Levels page. The Target cell in Tracking is written with that day's level when you save a session." })] }));
}
function beep(freq = 880, ms = 160) {
    try {
        const Ctx = (window.AudioContext ?? window.webkitAudioContext);
        if (!Ctx)
            return;
        const ctx = new Ctx();
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = freq;
        o.connect(g);
        g.connect(ctx.destination);
        g.gain.value = 0.15;
        o.start();
        o.stop(ctx.currentTime + ms / 1000);
        o.onended = () => ctx.close();
    }
    catch { /* no audio */ }
    try {
        navigator.vibrate?.(ms);
    }
    catch { /* no vibration */ }
}
function TimerPage({ model, k }) {
    const { saveLog, addExLog, toast } = useApp();
    const c = model.exercise.configs.find((x) => x.key === k) ?? model.exercise.configs.find((x) => x.key === 'plank');
    const l = c ? model.exercise.levels.get(c.key) : undefined;
    const target = Math.round((l?.level ?? 0.5) * 60);
    const [mode, setMode] = useState('hold');
    const [started, setStarted] = useState(null);
    const [acc, setAcc] = useState(0);
    const [, tick] = useState(0);
    const [saving, setSaving] = useState(false);
    const fired = useRef(new Set());
    const lock = useRef(null);
    const ready = mode === 'hold' ? 5 : 0;
    const goal = mode === 'rest' ? 60 : target;
    const running = started != null;
    const t = acc + (running ? (Date.now() - started) / 1000 : 0);
    const el = Math.max(0, t - ready);
    const inReady = (running || t > 0) && t < ready;
    useEffect(() => {
        if (!running)
            return;
        const id = setInterval(() => tick((n) => n + 1), 200);
        return () => clearInterval(id);
    }, [running]);
    useEffect(() => {
        if (!running)
            return;
        const nav = navigator;
        nav.wakeLock?.request('screen').then((w) => { lock.current = w; }).catch(() => { });
        return () => { lock.current?.release().catch(() => { }); lock.current = null; };
    }, [running]);
    useEffect(() => {
        if (!running || mode === 'stopwatch')
            return;
        const marks = [
            ['go', ready > 0 && t >= ready, 1320],
            ['half', el >= goal / 2, 660],
            ['ten', goal > 20 && el >= goal - 10, 660],
            ['done', el >= goal, 1320],
        ];
        for (const [id, now, f] of marks)
            if (now && !fired.current.has(id)) {
                fired.current.add(id);
                beep(f, id === 'done' ? 500 : 160);
            }
    });
    const reset = () => { setStarted(null); setAcc(0); fired.current.clear(); };
    const toggle = () => {
        if (running) {
            setAcc(t);
            setStarted(null);
        }
        else
            setStarted(Date.now());
    };
    const save = async () => {
        if (!c)
            return;
        setSaving(true);
        try {
            const mins = Math.round((el / 60) * 20) / 20;
            const had = model.exercise.amounts.get(c.key)?.get(todayIso())?.v ?? 0;
            if (BUILT_IN.includes(c.key)) {
                const r = await saveLog({ date: todayIso(), fields: {}, supps: {}, exercises: { [c.key]: String(r2(had + mins)) }, targets: l ? { [c.key]: l.level } : {} });
                toast(r.queued ? 'Saved on this device' : `${c.name}: ${mins} min saved`);
            }
            else {
                await addExLog([{ date: todayIso(), exercise: c.key, amount: mins, unit: 'min', kg: null }]);
                toast(`${c.name}: ${mins} min saved`);
            }
            reset();
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setSaving(false);
        }
    };
    const left = mode === 'stopwatch' ? el : goal - el;
    const over = mode !== 'stopwatch' && left < 0;
    const secs = Math.floor(Math.abs(inReady ? ready - t : left));
    const clock = `${over ? '+' : ''}${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const frac = inReady ? 0 : mode === 'stopwatch' ? (el % 60) / 60 : Math.min(1, el / Math.max(1, goal));
    const R = 112, C = 2 * Math.PI * R;
    const timed = model.exercise.configs.filter((x) => moveInfo(x.key)?.timed);
    return (_jsxs("div", { class: "page", children: [_jsx("a", { href: "#/exercise", children: "\u2039 Session" }), _jsx("h1", { children: "Timer" }), _jsx("div", { class: "seg wide", role: "group", "aria-label": "Timer mode", children: ['hold', 'rest', 'stopwatch'].map((m) => _jsx("button", { type: "button", "aria-pressed": mode === m ? 'true' : 'false', onClick: () => { reset(); setMode(m); }, children: m === 'hold' ? 'Hold' : m === 'rest' ? 'Rest' : 'Stopwatch' }, m)) }), mode === 'hold' && timed.length > 1 && (_jsx("div", { class: "chips", children: timed.map((x) => _jsx("a", { class: "chip", "aria-pressed": x.key === c?.key ? 'true' : 'false', href: `#/exercise/timer/${x.key}`, style: { display: 'inline-flex', alignItems: 'center' }, children: x.name }, x.key)) })), _jsxs("div", { class: "ex-timer", children: [_jsxs("svg", { viewBox: "0 0 260 260", role: "img", "aria-label": `Timer ${clock}`, children: [_jsx("circle", { cx: 130, cy: 130, r: R, fill: "none", stroke: "var(--grid)", "stroke-width": 16 }), _jsx("circle", { cx: 130, cy: 130, r: R, fill: "none", stroke: over ? 'var(--good)' : inReady ? 'var(--fast-light)' : 'var(--accent)', "stroke-width": 16, "stroke-linecap": "round", "stroke-dasharray": C, "stroke-dashoffset": C * (1 - frac), transform: "rotate(-90 130 130)" })] }), _jsxs("div", { class: "ex-timer-mid", children: [_jsx("div", { class: "small muted", style: { fontWeight: 700, letterSpacing: '.06em' }, children: inReady && running ? 'GET READY' : over ? 'DONE · KEEP GOING?' : mode === 'hold' ? (c?.name ?? 'HOLD').toUpperCase() : mode.toUpperCase() }), _jsx("div", { class: "ex-clock", children: clock }), _jsx("div", { class: "small muted", children: mode === 'hold' ? `level ${Math.floor(goal / 60)}:${String(goal % 60).padStart(2, '0')}` : mode === 'rest' ? 'between sets' : '' })] })] }), _jsxs("div", { class: "row", style: { justifyContent: 'center' }, children: [_jsx("button", { class: "btn", type: "button", onClick: reset, style: { width: '96px' }, children: "Reset" }), _jsx("button", { class: "btn primary", type: "button", onClick: toggle, style: { width: '150px' }, children: running ? 'Pause' : t > 0 ? 'Resume' : 'Start' })] }), mode === 'hold' && el > 0 && !running && _jsx("button", { class: "btn primary block", type: "button", disabled: saving, onClick: save, children: saving ? 'Saving…' : `Save ${Math.round((el / 60) * 20) / 20} min to ${c?.name ?? 'today'}` }), _jsx("div", { class: "small muted", children: "Hold starts with 5 seconds to get ready, then counts down your level with a beep and buzz at halfway, 10 seconds left and done. Keep going past zero and it counts up. The screen stays on while it runs." })] }));
}
// ---------- guide ----------
function Guide({ model }) {
    const [area, setArea] = useState('All');
    const mine = new Set(model.exercise.configs.map((c) => c.key));
    const today = todayIso();
    const worked = muscleDays(model.exercise, addDays(today, -6), today);
    const gaps = Object.keys(MUSCLES).filter((m) => !worked.get(m));
    const list = MOVES.filter((m) => area === 'All' || (area === 'Dumbbells' ? m.weighted : m.area === area)).sort((a, b) => Number(mine.has(b.key)) - Number(mine.has(a.key)));
    return (_jsxs(_Fragment, { children: [_jsxs("a", { class: "card ex-tip", href: "#/exercise/map", children: [_jsx("div", { style: { width: '64px', flex: 'none' }, children: _jsx(BodyMap, { shade: dayShade(worked), label: "Small muscle map", height: 70 }) }), _jsxs("div", { style: { flex: 1 }, children: [_jsx("b", { children: "Muscle map" }), _jsx("div", { class: "small muted", children: gaps.length ? `${gaps.length} areas not worked in the last 7 days. See what fills them.` : 'Everything worked in the last 7 days.' })] }), _jsx("span", { "aria-hidden": "true", children: "\u203A" })] }), _jsx("div", { class: "chips", children: ['All', 'Dumbbells', 'Chest', 'Core', 'Legs', 'Arms', 'Back'].map((a) => _jsx("button", { class: "chip", type: "button", "aria-pressed": area === a ? 'true' : 'false', onClick: () => setArea(a), children: a }, a)) }), _jsx("div", { class: "card", style: { paddingTop: '6px', paddingBottom: '6px' }, children: list.map((m) => (_jsxs("a", { class: "ex-move", href: `#/exercise/move/${m.key}`, children: [_jsx(MoveThumb, { k: m.key }), _jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [_jsx("b", { children: m.name }), _jsx("div", { class: "small muted", children: m.works })] }), _jsx("span", { class: `ex-tag ${mine.has(m.key) ? 'mine' : ''}`, children: mine.has(m.key) ? 'in routine' : 'suggested' }), _jsx("span", { "aria-hidden": "true", children: "\u203A" })] }, m.key))) }), _jsx("div", { class: "small muted", children: "General guidance, not medical advice. Sharp or joint pain means stop." })] }));
}
function useAddMove() {
    const { model, saveSettings, toast } = useApp();
    const [busy, setBusy] = useState(false);
    const change = async (key, add) => {
        if (!model)
            return;
        setBusy(true);
        try {
            const cur = extraMoves(model.settings.raw);
            const next = add ? [...new Set([...cur, key])] : cur.filter((k) => k !== key);
            await saveSettings({ exercise_extra: next.join(', ') });
            toast(add ? `${moveInfo(key)?.name} added. Its level starts low.` : `${moveInfo(key)?.name} taken out of your routine`);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setBusy(false);
        }
    };
    return { busy, change };
}
function MovePage({ model, k }) {
    const m = moveInfo(k);
    const { busy, change } = useAddMove();
    if (!m)
        return _jsxs("div", { class: "page", children: [_jsx("a", { href: "#/exercise/guide", children: "\u2039 Guide" }), _jsx("div", { class: "card muted", children: "Not in the guide." })] });
    const inRoutine = model.exercise.configs.some((c) => c.key === k);
    const c = model.exercise.configs.find((x) => x.key === k);
    const l = model.exercise.levels.get(k);
    return (_jsxs("div", { class: "page", children: [_jsx("a", { href: "#/exercise/guide", children: "\u2039 Guide" }), _jsx("h1", { children: m.name }), _jsx(Card, { title: "How to do it", children: _jsx(MovePictures, { k: k, name: m.name }) }), _jsxs("div", { class: "card", children: [_jsx(BodyMap, { shade: highlightShade(m.muscles), label: `Muscles ${m.name} works: ${m.muscles.map((x) => MUSCLES[x]).join(', ')}`, height: 220 }), _jsxs("div", { class: "small", style: { textAlign: 'center', marginTop: '4px' }, children: [_jsx("b", { children: "Works:" }), " ", m.works] })] }), _jsxs(Card, { title: "Good form", children: [_jsx("ul", { class: "ex-list good", children: m.cues.map((x) => _jsx("li", { children: x }, x)) }), _jsx("h2", { style: { marginTop: '10px' }, children: "Watch for" }), _jsx("ul", { class: "ex-list warn", children: m.watch.map((x) => _jsx("li", { children: x }, x)) })] }), _jsxs(Card, { title: "Easier or harder", children: [_jsxs("div", { class: "small", children: [_jsx("b", { children: "Easier:" }), " ", m.easier] }), _jsxs("div", { class: "small", style: { marginTop: '4px' }, children: [_jsx("b", { children: "Harder:" }), " ", m.harder] })] }), c && l && c.weights.length > 0 && _jsx(Ladder, { c: c, l: l }), c && l && _jsxs("a", { class: "btn", href: `#/exercise/level/${k}`, children: ["Level: ", levelText(l.level, c, l.kg), " \u203A"] }), !BUILT_IN.includes(k) && (_jsx("button", { class: `btn ${inRoutine ? '' : 'primary'} block`, type: "button", disabled: busy, onClick: () => change(k, !inRoutine), children: inRoutine ? 'Take out of my routine' : 'Add to my routine' })), _jsx("div", { class: "small muted", children: "General guidance, not medical advice. Sharp or joint pain means stop, not push through." })] }));
}
function Ladder({ c, l }) {
    const steps = [];
    let cur = { level: l.level, kg: l.kg };
    for (let i = 0; i < 6 && cur; i++) {
        steps.push(cur);
        const u = stepUp(c, cur.level, cur.kg);
        cur = u ? { level: u.level, kg: u.kg } : null;
    }
    return (_jsx(Card, { title: "Your ladder: reps first, then kg", note: `Past ${c.max} reps it moves up to the next weight and back to ${c.resetReps} reps.`, children: steps.map((s, i) => (_jsxs("div", { class: "row", style: { padding: '5px 0' }, children: [_jsx("span", { class: `ex-dot ${i === 0 ? 'full' : ''}` }), _jsx("span", { style: { fontWeight: i === 0 ? 700 : 500 }, children: levelText(s.level, c, s.kg) }), _jsx("span", { class: "small muted", children: i === 0 ? 'now' : i > 0 && s.kg !== steps[i - 1].kg ? 'heavier, reps reset' : '' })] }, i))) }));
}
function MapPage({ model }) {
    const today = todayIso();
    const [range, setRange] = useState(7);
    const worked = useMemo(() => muscleDays(model.exercise, addDays(today, -(range - 1)), today), [model, range]);
    const gaps = gapMoves(model.exercise, worked);
    const { busy, change } = useAddMove();
    const none = Object.keys(MUSCLES).filter((m) => !worked.get(m));
    const full = range === 7 ? 3 : 10;
    return (_jsxs("div", { class: "page", children: [_jsx("a", { href: "#/exercise/guide", children: "\u2039 Guide" }), _jsx("h1", { children: "Muscle map" }), _jsxs("div", { class: "card", children: [_jsxs("div", { class: "between", children: [_jsx("h2", { style: { margin: 0 }, children: "What you worked" }), _jsx("div", { class: "seg", role: "group", "aria-label": "Range", children: [7, 28].map((r) => _jsx("button", { type: "button", "aria-pressed": range === r ? 'true' : 'false', onClick: () => setRange(r), children: r === 7 ? '7 days' : '4 weeks' }, r)) })] }), _jsx(BodyMap, { shade: dayShade(worked, full), label: `Muscle map for the last ${range} days. Not worked: ${none.map((m) => MUSCLES[m]).join(', ') || 'none'}.` }), _jsxs("div", { class: "row small", style: { flexWrap: 'wrap', gap: '6px 12px' }, children: [_jsxs("span", { class: "row", children: [_jsx("span", { class: "ex-key", style: { background: 'var(--grid)', border: '1.5px solid var(--goal)' } }), "none"] }), _jsxs("span", { class: "row", children: [_jsx("span", { class: "ex-key", style: { background: 'var(--good)', opacity: 0.3 } }), "1 day"] }), _jsxs("span", { class: "row", children: [_jsx("span", { class: "ex-key", style: { background: 'var(--good)' } }), full, "+ days"] })] }), none.length > 0 && _jsxs("div", { class: "small muted", style: { marginTop: '6px' }, children: ["Not worked: ", none.map((m) => MUSCLES[m].toLowerCase()).join(', '), "."] })] }), _jsxs(Card, { title: "Fill the gaps", note: "Moves for dumbbells and the floor. Adding one gives it a level that starts low; it logs in the Exercise log tab.", children: [!gaps.length && _jsx("div", { class: "small muted", children: "Nothing missing in this range." }), gaps.slice(0, 6).map((g) => {
                        const m = moveInfo(g.key);
                        return (_jsxs("div", { class: "ex-move", children: [_jsxs("a", { href: `#/exercise/move/${g.key}`, style: { flex: 1, minWidth: 0, color: 'inherit' }, children: [_jsx("b", { children: m.name }), _jsxs("div", { class: "small muted", children: ["Fills: ", g.covers.map((x) => MUSCLES[x].toLowerCase()).join(', ')] })] }), _jsx("button", { class: "btn small-btn primary", type: "button", disabled: busy, onClick: () => change(g.key, true), children: "Add" })] }, g.key));
                    })] })] }));
}
