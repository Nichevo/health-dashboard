import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { isArchived, newTestId } from '../data/tests';
import { IMPORTANCE_LABEL, findingImportance } from '../calc/importance';
import { ImpBars } from '../ui/ImpBars';
import { KIND_LABEL, MAX_ACTIVE_PAIRS, bestCutoff, buildUpWeeks, cutoffs, chanceCount, confounder, doseCurve, habitEffects, habitKey, kindOfKey, mostGainBy, prepare, readPair, starterPairs, suggestPairs } from '../calc/findings';
import { amountText, atLeast, pct, sizeText } from '../calc/effect';
import { thenAndNow } from '../calc/answers';
import { Ladder, SizeHead, TwoChances, helpsHref } from './sizeViews';
import { HABIT_CATS, MEASURE_CATS, habitCat, keyParts, measureCat } from '../calc/categories';
import { OUTCOMES } from '../calc/testEngine';
import { fmt, shortDate, signed } from '../ui/format';
import { AnswerText, historyAnswer, sourceLabel } from './testViews';
import { findingName, habitsFor, useFindings } from './useFindings';
import { EvidenceCard } from './Evidence';
// The Findings tab: natural tests the app runs by itself, combinations you
// watch, history questions, and an archive where nothing is lost.
/** Lower-cases the first letter, but leaves short forms like HRV alone. */
const lc = (s) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** Never shows 100%: there's always some doubt. */
const pctText = (sure) => `${Math.min(99, Math.round(sure * 100))}%`;
export const GROUP_LABEL = { confirmed: 'Worth acting on', building: 'Building', small: 'Real but small', faded: 'Faded', focus: 'Needs a focused test' };
const GROUP_PILL = { confirmed: 'strong', building: 'warn', small: '', faded: '', focus: '' };
const CHANGE_TEXT = { same: 'same as earlier years', stronger: 'stronger lately', weaker: 'weaker lately', reversed: 'flipped lately' };
export function confTone(sure) {
    return sure >= 0.99 ? 'c-high' : sure >= 0.95 ? 'c-good' : sure >= 0.8 ? 'c-some' : 'c-low';
}
export function BigPct({ sure, label = 'sure' }) {
    return (_jsxs("div", { class: `big-pct ${sure != null ? confTone(sure) : 'c-low'}`, "aria-label": sure != null ? `${pctText(sure)} sure` : 'not enough days', children: [_jsx("div", { class: "n", children: sure != null ? pctText(sure) : '–' }), _jsx("div", { class: "l", children: label })] }));
}
export function ConfBar({ sure }) {
    return _jsx("div", { class: "conf-bar", "aria-hidden": "true", children: _jsx("i", { class: confTone(sure), style: { width: `${Math.max(2, Math.round(((sure - 0.5) / 0.5) * 100))}%` } }) });
}
const dpFor = (f) => (Math.abs(f.testMean ?? 0) >= 20 || Math.abs(f.otherMean ?? 0) >= 20 ? 0 : f.testMean != null && Math.abs(f.testMean) < 2 ? 2 : 1);
/** "Sleep score 81 vs 77 on other days, trend-adjusted +4". */
export function findingLine(f) {
    if (f.group === 'focus')
        return f.reason ?? '';
    const dp = dpFor(f);
    const u = f.unit ? ` ${f.unit}` : '';
    if (f.kind === 'event')
        return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> in the 2 weeks after vs <b>${fmt(f.otherMean, dp)}${u}</b> in the 4 weeks before, across ${f.eras.length} ${f.eras.length === 1 ? 'time' : 'times'} (gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
    if (f.kind === 'later')
        return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> when you ${f.habit.phrase} vs <b>${fmt(f.otherMean, dp)}${u}</b> when you didn't (trend-adjusted gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
    if (f.kind === 'buildup')
        return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> while doing it regularly vs <b>${fmt(f.otherMean, dp)}${u}</b> while not, around ${f.eras.length} ${f.eras.length === 1 ? 'start or stop' : 'starts and stops'} (gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
    return `${f.outcomeLabel} <b>${fmt(f.testMean, dp)}${u}</b> on those days vs <b>${fmt(f.otherMean, dp)}${u}</b> on others (trend-adjusted gap ${signed(f.gap, dp === 0 ? 0 : dp)}).`;
}
/** New test, filled in from a finding. */
export function focusLink(h, outcome) {
    const q = new URLSearchParams({ name: h.name, source: h.source, rule: h.rule, value: h.value, outcome });
    return `#/tests/new?${q.toString()}`;
}
export const findingHref = (key) => `#/tests/f~${encodeURIComponent(key)}`;
/** "Also: sleep score +3 (81% noticeable), lowest heart rate −1.2 bpm (70%)" for the same habit's other findings. */
function AlsoLine({ also }) {
    if (!also.length)
        return null;
    const list = [...also].sort((a, b) => b.pNotice - a.pNotice);
    return (_jsxs("div", { class: "also-line", children: [_jsx("b", { children: "Also:" }), ' ', list.slice(0, 3).map((x, i) => (_jsxs("span", { children: [i > 0 && ', ', lc(x.outcomeLabel), " ", _jsx("b", { class: x.group === 'small' ? '' : x.helps ? 'good' : 'bad', children: sizeText(x.gap, x.unit) }), " (", x.group === 'small' ? 'small' : `${pct(x.pNotice)}${i === 0 ? ' noticeable' : ''}`, ")"] }, x.key))), list.length > 3 && `, +${list.length - 3} more`] }));
}
/** "Day to day · 1,240 days, worth about 380 · same as earlier years". */
function metaLine(f) {
    const days = f.kind === 'buildup' ? `${f.eras.length} ${f.eras.length === 1 ? 'start or stop' : 'starts and stops'}` : f.kind === 'event' ? `${f.eras.length} ${f.eras.length === 1 ? 'time' : 'times'}` : `${(f.test + f.other).toLocaleString()} days, worth about ${f.worth.toLocaleString()}`;
    return `${KIND_LABEL[f.kind]} · ${days}${f.change ? ` · ${CHANGE_TEXT[f.change]}` : ''}`;
}
function FindingCard({ f, onArchive, also = [] }) {
    const focus = f.group === 'focus';
    return (_jsxs("div", { class: "card stack finding-card", style: { gap: '8px' }, children: [_jsxs("a", { href: findingHref(f.key), class: "stack", style: { color: 'inherit', gap: '8px' }, children: [_jsxs("div", { class: "between", style: { alignItems: 'flex-start' }, children: [_jsx("b", { children: findingName(f) }), _jsx("span", { class: `status-pill ${GROUP_PILL[f.group]}`, children: f.group === 'confirmed' ? (f.helps ? 'Helps' : 'Worse') : GROUP_LABEL[f.group] })] }), focus
                        ? _jsx("div", { class: "small", children: _jsx(AnswerText, { text: findingLine(f) }) })
                        : _jsxs(_Fragment, { children: [_jsx(SizeHead, { gap: f.gap, lo: f.lo, hi: f.hi, unit: f.unit, helps: f.helps, small: f.group === 'small' || f.group === 'faded' }), _jsx(TwoChances, { sure: f.sure, pNotice: f.pNotice, notice: f.notice, unit: f.unit, gap: f.gap, helps: f.helps })] }), _jsx(AlsoLine, { also: also }), _jsx("div", { class: "small muted", children: focus ? KIND_LABEL[f.kind] : metaLine(f) })] }), _jsxs("div", { class: "row", style: { gap: '8px', flexWrap: 'wrap' }, children: [(focus || f.group === 'building' || f.group === 'faded') && f.kind !== 'event' && _jsx("a", { class: "btn small-btn", href: focusLink(f.habit, f.group === 'focus' ? 'stress_same' : f.outcome), children: "Make it a focused test" }), _jsx("button", { class: "btn small-btn quiet", onClick: () => onArchive(f), children: "Archive" })] })] }));
}
const FILTER_KEY = 'hd.findings.filter';
function loadFilter() {
    try {
        const v = JSON.parse(localStorage.getItem(FILTER_KEY) ?? 'null');
        if (v && typeof v === 'object')
            return { measure: v.measure ?? '', habit: v.habit ?? '', kind: v.kind ?? '', way: v.way ?? 'all', imp: v.imp ?? '' };
    }
    catch { /* none saved */ }
    return { measure: '', habit: '', kind: '', way: 'all' };
}
/** Category chips: only the categories that have something in them. */
function FilterBar({ flt, setFlt, findings, pairs, shown }) {
    const measures = MEASURE_CATS.filter((c) => findings.some((f) => measureCat(f.outcome) === c) || pairs.some((t) => measureCat(t.outcome) === c));
    const habits = HABIT_CATS.filter((c) => findings.some((f) => habitCat(f.habit.source) === c) || pairs.some((t) => habitCat(t.testSource) === c || habitCat(t.andSource ?? '') === c));
    const on = !!(flt.measure || flt.habit || flt.kind || flt.imp || flt.way !== 'all');
    const kinds = Object.keys(KIND_LABEL).filter((k) => findings.some((f) => f.kind === k));
    const chip = (label, pressed, click) => _jsx("button", { class: "chip", "aria-pressed": pressed ? 'true' : 'false', onClick: click, children: label }, label);
    return (_jsxs("div", { class: "card stack filter-bar", style: { gap: '8px' }, children: [kinds.length > 1 && _jsxs("div", { class: "filter-row", children: [_jsx("span", { class: "filter-label", children: "Kind" }), _jsx("div", { class: "chips", children: kinds.map((k) => chip(KIND_LABEL[k], flt.kind === k, () => setFlt({ ...flt, kind: flt.kind === k ? '' : k }))) })] }), _jsxs("div", { class: "filter-row", children: [_jsx("span", { class: "filter-label", children: "Importance" }), _jsx("div", { class: "chips", children: ['high', 'medium', 'low'].map((k) => chip(IMPORTANCE_LABEL[k], flt.imp === k, () => setFlt({ ...flt, imp: flt.imp === k ? '' : k }))) })] }), _jsxs("div", { class: "filter-row", children: [_jsx("span", { class: "filter-label", children: "Measure" }), _jsx("div", { class: "chips", children: measures.map((c) => chip(c, flt.measure === c, () => setFlt({ ...flt, measure: flt.measure === c ? '' : c }))) })] }), _jsxs("div", { class: "filter-row", children: [_jsx("span", { class: "filter-label", children: "Habit" }), _jsx("div", { class: "chips", children: habits.map((c) => chip(c, flt.habit === c, () => setFlt({ ...flt, habit: flt.habit === c ? '' : c }))) })] }), _jsxs("div", { class: "between", style: { gap: '8px', flexWrap: 'wrap' }, children: [_jsx("div", { class: "seg", role: "group", "aria-label": "Direction", children: [['all', 'All'], ['helps', 'Helps'], ['hurts', 'Worse']].map(([k, l]) => _jsx("button", { "aria-pressed": flt.way === k ? 'true' : 'false', onClick: () => setFlt({ ...flt, way: k }), children: l }, k)) }), on && _jsxs("span", { class: "small muted", children: [shown, " shown \u00B7 ", _jsx("button", { class: "link-btn", onClick: () => setFlt({ measure: '', habit: '', kind: '', way: 'all', imp: '' }), children: "Clear" })] })] })] }));
}
export function FindingsTab() {
    const { model, saveFindings, addTests, toast } = useApp();
    const result = useFindings();
    const [more, setMore] = useState(false);
    const [open, setOpen] = useState({});
    const [busy, setBusy] = useState(false);
    const [flt, setFltState] = useState(loadFilter);
    const setFlt = (f) => { setFltState(f); try {
        localStorage.setItem(FILTER_KEY, JSON.stringify(f));
    }
    catch { /* private window */ } };
    const today = todayIso();
    const p = useMemo(() => (model && result ? prepare(model.testByDate, today, undefined, model.settings.raw, result.tau) : null), [model, result, today]);
    if (!model)
        return null;
    if (!result)
        return _jsx("div", { class: "card muted", children: "Working out findings from all your years\u2026 This happens once a day." });
    const archivedAll = model.findings.filter((r) => r.archivedOn);
    const keyOk = (sources, outcome) => (!flt.measure || measureCat(outcome) === flt.measure) && (!flt.habit || sources.some((x) => habitCat(x) === flt.habit));
    const recBy = new Map(model.findings.map((r) => [r.key, r]));
    const impOf = (f) => findingImportance(f.key, f.group === 'focus' ? '' : f.group, recBy.get(f.key)?.importance, model.settings).level;
    const fOk = (f) => (!flt.imp || impOf(f) === flt.imp) && (!flt.kind || f.kind === flt.kind) && keyOk([f.habit.source, ...(f.habit.and ? [f.habit.and.source] : [])], f.outcome) && (flt.way === 'all' || (f.group !== 'focus' && f.helps === (flt.way === 'helps')));
    const archived = new Map(archivedAll.filter((r) => { const k = keyParts(r.key.replace('~build>', '>')); return keyOk(k.sources, k.outcome) && flt.way === 'all' && (!flt.kind || kindOfKey(r.key) === flt.kind); }).map((r) => [r.key, r]));
    const archivedKeys = new Set(archivedAll.map((r) => r.key));
    const liveAll = result.findings.filter((f) => !archivedKeys.has(f.key));
    const live = liveAll.filter(fOk);
    // Other findings for the same habit, for the "Also" line on each card.
    const byHabit = new Map();
    const hk = (f) => `${f.kind}:${habitKey(f.habit)}`;
    for (const f of liveAll)
        if (f.group === 'confirmed' || f.group === 'building' || f.group === 'small')
            byHabit.set(hk(f), [...(byHabit.get(hk(f)) ?? []), f]);
    const alsoFor = (f) => (byHabit.get(hk(f)) ?? []).filter((x) => x.key !== f.key);
    const by = (g) => live.filter((f) => f.group === g);
    const filtered = !!(flt.measure || flt.habit || flt.kind || flt.imp || flt.way !== 'all');
    const building = by('building');
    const shownBuilding = more ? building : building.slice(0, 8);
    const history = model.tests.filter((t) => t.kind === 'history' && !isArchived(t));
    const pairOk = (t) => keyOk([t.testSource, t.andSource ?? ''], t.outcome) && flt.way === 'all' && !flt.kind;
    const pairsAll = model.tests.filter((t) => t.kind === 'pair' && !isArchived(t));
    const pairs = pairsAll.filter(pairOk);
    const archivedPairs = model.tests.filter((t) => t.kind === 'pair' && isArchived(t) && pairOk(t));
    const suggestions = p ? suggestPairs(p, live, model.tests) : [];
    const archive = async (f) => {
        try {
            await saveFindings([{ key: f.key, name: findingName(f), group: f.group, since: model.findings.find((r) => r.key === f.key)?.since, sure: f.group === 'focus' ? null : f.sure, archivedOn: today }]);
            toast('Archived. It keeps its last result and you can restore it below.');
        }
        catch (e) {
            toast(e.message);
        }
    };
    const restore = async (r) => {
        try {
            await saveFindings([{ ...r, archivedOn: undefined }]);
            toast('Restored.');
        }
        catch (e) {
            toast(e.message);
        }
    };
    const addPairs = async (list) => {
        const room = MAX_ACTIVE_PAIRS - pairsAll.length;
        if (room <= 0) {
            toast(`${MAX_ACTIVE_PAIRS} combinations are already being watched. Archive one first.`);
            return;
        }
        setBusy(true);
        try {
            const ids = [...model.tests];
            const rows = list.slice(0, room).map((x) => {
                const id = newTestId(ids);
                const t = { id, name: x.name, category: 'Combinations', kind: 'pair', status: 'Watching', round: 1, testSource: x.a[0], testRule: x.a[1], testValue: x.a[2], andSource: x.b[0], andRule: x.b[1], andValue: x.b[2], compare: 'all other days', outcome: x.outcome, readWhen: '', better: x.better, daysEachSide: 15, notes: '', retestAfterDays: 0 };
                ids.push({ ...t, row: 0 });
                return t;
            });
            await addTests(rows);
            toast(`Watching ${rows.length} combination${rows.length === 1 ? '' : 's'}.`);
        }
        catch (e) {
            toast(e.message);
        }
        finally {
            setBusy(false);
        }
    };
    const section = (title, list, note, cap = 0) => list.length ? (_jsxs("div", { class: "stack", children: [_jsxs("div", { class: "section-label", children: [title, " (", list.length, ")"] }), note && _jsx("div", { class: "small muted", children: note }), (cap && !open[title] ? list.slice(0, cap) : list).map((f) => _jsx(FindingCard, { f: f, onArchive: archive, also: alsoFor(f) }, f.key)), cap > 0 && list.length > cap && _jsx("button", { class: "btn quiet", onClick: () => setOpen({ ...open, [title]: !open[title] }), children: open[title] ? 'Show fewer' : `Show ${list.length - cap} more` })] })) : null;
    return (_jsxs(_Fragment, { children: [_jsx(Glance, { result: result, live: liveAll, model: model, kind: flt.kind, onKind: (k) => setFlt({ ...flt, kind: flt.kind === k ? '' : k }) }), filtered && _jsxs("div", { class: "banner small between", style: { gap: '8px' }, children: [_jsxs("span", { children: ["Filters on: showing ", live.length, " of ", liveAll.length, " findings."] }), _jsx("button", { class: "link-btn", onClick: () => setFlt({ measure: '', habit: '', kind: '', way: 'all', imp: '' }), children: "Show all" })] }), _jsx(MovedNote, { records: model.findings }), _jsxs("div", { class: "small muted", children: ["Natural tests, checked by the app every day over all your years, in three kinds: ", _jsx("b", { children: "Day to day" }), " (a habit on a day vs days without it), ", _jsx("b", { children: "Your body" }), " (starting from last night's sleep, HRV or a stressful day) and ", _jsx("b", { children: "Build-up" }), " (weeks of doing something regularly, read around each time you started or stopped). Each card leads with ", _jsx("b", { children: "how big" }), " the change is, then two chances: that there's ", _jsx("b", { children: "any effect" }), ", and that it's at least the ", _jsx("b", { children: "smallest change you'd notice" }), " (set per measure in Settings). ", _jsx("b", { children: "Worth acting on" }), " needs 80%+ on the second, holding in two separate periods."] }), _jsx(FilterBar, { flt: flt, setFlt: setFlt, findings: liveAll, pairs: pairsAll, shown: live.length }), section('Worth acting on', by('confirmed')), building.length > 0 && (_jsxs("div", { class: "stack", children: [_jsxs("div", { class: "section-label", children: ["Building (", building.length, ")"] }), shownBuilding.map((f) => _jsx(FindingCard, { f: f, onArchive: archive, also: alsoFor(f) }, f.key)), building.length > 8 && _jsx("button", { class: "btn quiet", onClick: () => setMore(!more), children: more ? 'Show fewer' : `Show ${building.length - 8} more` })] })), section('Real but small', by('small'), "Sure there's an effect, but probably too small to notice.", 5), section('Needs a focused test', by('focus'), "Habits you almost always (or almost never) do. Natural days can't tell what they do, so a short on/off test is the only way."), _jsxs("div", { class: "stack", children: [(pairs.length > 0 || !filtered) && _jsxs("div", { class: "section-label", children: ["Combinations (", pairsAll.length, " of ", MAX_ACTIVE_PAIRS, ")"] }), pairs.map((t) => p && _jsx(PairCard, { t: t, p: p }, t.id)), !pairsAll.length && (_jsxs("div", { class: "card stack", style: { gap: '8px' }, children: [_jsx("span", { children: "Watch two habits together, like a long fast with low carbs. A starter set of pairs with a known reason to work together is ready." }), _jsx("button", { class: "btn primary", disabled: busy, onClick: () => addPairs(starterPairs(model.settings, model.cols.supplements.map((c) => c.name))), children: busy ? 'Adding…' : 'Add the starter pairs' })] })), !filtered && suggestions.map((s) => (_jsxs("div", { class: "card stack", style: { gap: '6px' }, children: [_jsxs("b", { children: ["Try them together? ", s.a.name, " and ", lc(s.b.name)] }), _jsxs("span", { class: "small muted", children: ["Both look good for ", lc(OUTCOMES.find((o) => o.id === s.outcome)?.label ?? s.outcome), " on their own, and you've done both on ", s.together, " days."] }), _jsx("button", { class: "btn small-btn", disabled: busy, onClick: () => addPairs([{ name: `${s.a.name} and ${lc(s.b.name)}`, a: [s.a.source, s.a.rule, s.a.value], b: [s.b.source, s.b.rule, s.b.value], outcome: s.outcome, better: OUTCOMES.find((o) => o.id === s.outcome)?.better ?? 'higher' }]), children: "Watch this pair" })] }, `${s.a.source}+${s.b.source}`)))] }), history.length > 0 && !filtered && (_jsxs("div", { class: "stack", children: [_jsxs("div", { class: "section-label", children: ["From your history (", history.length, ")"] }), history.map((t) => {
                        const a = historyAnswer(t, model);
                        return (_jsxs("a", { class: "card stack", href: `#/tests/${t.id}`, style: { color: 'inherit', gap: '4px' }, children: [_jsxs("div", { class: "between", children: [_jsx("b", { children: t.name }), _jsx("span", { class: `status-pill ${a.tone === 'info' ? '' : 'good'}`, children: a.tone === 'info' ? 'No answer yet' : 'Answer' })] }), _jsx("div", { class: "small", children: _jsx(AnswerText, { text: a.short }) })] }, t.id));
                    })] })), section('Faded', by('faded'), 'Used to hold in earlier years, not in the last 12 months.'), (archived.size > 0 || archivedPairs.length > 0) && (_jsxs("div", { class: "stack", children: [_jsxs("div", { class: "section-label", children: ["Archived (", archived.size + archivedPairs.length, ")"] }), [...archived.values()].map((r) => (_jsxs("div", { class: "card between", style: { gap: '10px' }, children: [_jsxs("div", { style: { minWidth: 0 }, children: [_jsx("b", { children: r.name || r.key }), _jsxs("div", { class: "small muted", children: [r.sure != null ? `${pctText(r.sure)} sure` : 'No %', r.group ? ` · was ${GROUP_LABEL[r.group].toLowerCase()}` : '', " \u00B7 archived ", shortDate(r.archivedOn)] })] }), _jsx("button", { class: "btn small-btn", onClick: () => restore(r), children: "Restore" })] }, r.key))), archivedPairs.map((t) => _jsxs("a", { class: "card", href: `#/tests/${t.id}`, style: { color: 'inherit' }, children: [_jsx("b", { children: t.name }), _jsx("div", { class: "small muted", children: "Combination \u00B7 archived" })] }, t.id))] })), filtered && !live.length && !pairs.length && _jsx("div", { class: "card muted", children: "Nothing matches these filters." }), !filtered && !live.length && !pairs.length && _jsx("div", { class: "card muted", children: "No findings yet. They need at least 15 days with and 15 without a habit, with the outcome recorded." })] }));
}
/** At a glance, by kind: how many pairs are checked, how many show some effect, how many are big enough to matter. */
function Glance({ result, live, model, kind, onKind }) {
    const today = todayIso();
    const shows = (f) => f.group === 'confirmed' || f.group === 'building' || f.group === 'small';
    const effect = live.filter(shows);
    const matters = live.filter((f) => f.group === 'confirmed');
    const helps = matters.filter((f) => f.helps).length;
    const focused = model.tests.filter((t) => t.kind === 'compare' && !isArchived(t) && t.start && t.start <= today && !(t.end && t.end < today));
    const fConf = focused.map((t) => thenAndNow(t, model.testByDate, today, model.settings.raw)?.confidence ?? null);
    const fEffect = fConf.filter((c) => c && c.sure >= 0.9);
    const fMatter = fEffect.filter((c) => c.pNotice >= 0.8);
    const history = model.tests.filter((t) => t.kind === 'history' && !isArchived(t));
    const answered = history.filter((t) => historyAnswer(t, model).tone !== 'info').length;
    const outcomes = [...new Set(matters.filter((f) => f.helps).map((f) => f.outcome))];
    const arrows = (list) => {
        const up = list.filter((f) => f.helps).length;
        const down = list.length - up;
        return list.length ? _jsxs("span", { class: "muted", children: [" (", up ? `${up}↑` : '', up && down ? ' ' : '', down ? `${down}↓` : '', ")"] }) : null;
    };
    const chance = chanceCount(effect);
    const kinds = Object.keys(KIND_LABEL).filter((k) => result.checkedBy[k] > 0);
    return (_jsxs("div", { class: "card stack", style: { gap: '12px' }, children: [_jsx("h2", { style: { margin: 0 }, children: "At a glance" }), _jsxs("div", { class: "glance", children: [_jsxs("div", { children: [_jsx("div", { class: "n", children: result.checked.toLocaleString() }), _jsx("div", { class: "l", children: "being checked" })] }), _jsxs("div", { class: "effect", children: [_jsx("div", { class: "n", children: effect.length }), _jsx("div", { class: "l", children: "show some effect" })] }), _jsxs("div", { class: "matters", children: [_jsx("div", { class: "n", children: matters.length }), _jsx("div", { class: "l", children: "big enough to matter" })] })] }), _jsxs("div", { class: "small", children: ["Of the ", matters.length, " that matter, ", _jsxs("b", { class: "good", children: [helps, " help"] }), " and ", _jsxs("b", { class: "bad", children: [matters.length - helps, " make things worse"] }), ".", chance > 0 ? ` With ${result.checked.toLocaleString()} pairs checked, about ${chance} of the ${effect.length} could be chance.` : ''] }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data glance-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Kind" }), _jsx("th", { class: "num", children: "Checking" }), _jsx("th", { class: "num", children: "Effect" }), _jsx("th", { class: "num", children: "Matters" })] }) }), _jsxs("tbody", { children: [kinds.map((k) => {
                                    const e = effect.filter((f) => f.kind === k);
                                    const m = matters.filter((f) => f.kind === k);
                                    return _jsxs("tr", { children: [_jsx("td", { children: _jsx("button", { class: "link-btn", "aria-pressed": kind === k ? 'true' : 'false', style: kind === k ? { textDecoration: 'none', background: 'var(--accent)', color: '#fff', borderRadius: '6px', padding: '2px 6px' } : undefined, onClick: () => onKind(k), children: KIND_LABEL[k] }) }), _jsx("td", { class: "num", children: result.checkedBy[k] }), _jsx("td", { class: "num", children: e.length }), _jsxs("td", { class: "num", children: [_jsx("b", { children: m.length }), arrows(m)] })] }, k);
                                }), focused.length > 0 && _jsxs("tr", { children: [_jsx("td", { children: _jsx("a", { href: "#/tests?focused", children: "Focused tests" }) }), _jsxs("td", { class: "num", children: [focused.length, " running"] }), _jsx("td", { class: "num", children: fEffect.length }), _jsx("td", { class: "num", children: _jsx("b", { children: fMatter.length }) })] }), history.length > 0 && _jsxs("tr", { children: [_jsx("td", { children: "From history" }), _jsxs("td", { class: "num", children: [history.length, " questions"] }), _jsxs("td", { class: "num", colSpan: 2, children: [answered, " answered"] })] })] })] }) }), _jsx("div", { class: "small muted", children: "\u2191 helps \u00B7 \u2193 worse \u00B7 tap a kind to see just those, tap again for all" }), outcomes.length > 0 && (_jsxs("div", { class: "stack", style: { gap: '8px' }, children: [_jsx("b", { children: "What helps\u2026" }), _jsx("div", { class: "chips helps-chips", children: outcomes.map((o) => _jsxs("a", { href: helpsHref(o), children: [OUTCOMES.find((x) => x.id === o)?.label ?? o, _jsx("span", { children: matters.filter((f) => f.helps && f.outcome === o).length })] }, o)) })] }))] }));
}
const MOVED_KEY = 'hd.findings.movedSeen';
/** Once, after the way of working findings out changed: what moved, and its old %. */
function MovedNote({ records }) {
    const today = todayIso();
    const moved = records.filter((r) => r.movedOn && r.before && Date.parse(today) - Date.parse(r.movedOn) < 30 * 86_400_000);
    const [hidden, setHidden] = useState(() => { try {
        return localStorage.getItem(MOVED_KEY) === moved[0]?.movedOn;
    }
    catch {
        return false;
    } });
    const [all, setAll] = useState(false);
    if (!moved.length || hidden)
        return null;
    const was = (b) => {
        const [g, s] = b.split(' ');
        // Before the change, 'confirmed' was called Confirmed.
        const label = g === 'confirmed' ? 'Confirmed' : GROUP_LABEL[g] ?? 'not a finding';
        return `${label}${s ? `, ${pctText(Number(s))}` : ''}`;
    };
    const now = (g) => (g ? GROUP_LABEL[g] : 'no longer a finding');
    const hide = () => { setHidden(true); try {
        localStorage.setItem(MOVED_KEY, moved[0].movedOn);
    }
    catch { /* private window */ } };
    return (_jsxs("div", { class: "banner stack", style: { gap: '8px' }, children: [_jsxs("b", { children: ["How sure is now worked out more carefully (", shortDate(moved[0].movedOn), ")"] }), _jsxs("div", { class: "small", children: ["Neighbouring days are alike, so they now count less, and lucky pairs are pulled back. Each finding also says whether it's big enough to notice. So ", moved.length, " ", moved.length === 1 ? 'finding' : 'findings', " moved. Their old % stays in the Findings tab of your sheet."] }), _jsx("ul", { class: "plain small", children: (all ? moved : moved.slice(0, 5)).map((r) => _jsxs("li", { children: [_jsx("a", { href: findingHref(r.key), children: r.name }), ": was ", was(r.before), ", now ", now(r.group)] }, r.key)) }), _jsxs("div", { class: "row", style: { gap: '8px' }, children: [moved.length > 5 && _jsx("button", { class: "btn small-btn quiet", onClick: () => setAll(!all), children: all ? 'Show fewer' : `Show all ${moved.length}` }), _jsx("button", { class: "btn small-btn", onClick: hide, children: "Got it" })] })] }));
}
function PairCard({ t, p }) {
    const r = readPair(p, t);
    const o = OUTCOMES.find((x) => x.id === t.outcome);
    const waiting = r ? r.cells.filter((c) => c.n < 15).length : 4;
    const sz = r?.ready ? r.size : null;
    const helps = !!sz && (sz.gap > 0) === (r.better === 'higher');
    return (_jsxs("a", { class: "card stack finding-card", href: `#/tests/${t.id}`, style: { color: 'inherit', gap: '8px' }, children: [_jsxs("div", { class: "between", style: { alignItems: 'flex-start' }, children: [_jsx("b", { children: t.name }), _jsx("span", { class: "status-pill", children: "Combination" })] }), sz && _jsx(SizeHead, { gap: sz.gap, lo: sz.lo, hi: sz.hi, unit: r.unit, helps: helps, small: sz.pNotice < 0.2 }), sz && _jsx(TwoChances, { sure: sz.sure, pNotice: sz.pNotice, notice: sz.notice, unit: r.unit, gap: sz.gap, helps: helps }), _jsx("div", { class: "small", children: r?.ready
                    ? _jsx(AnswerText, { text: `${o?.label ?? t.outcome}: <b>${fmt(r.togetherRaw, 1)}</b> on days with both vs <b>${fmt(r.bestAloneRaw, 1)}</b> for the better one alone.` })
                    : `${waiting} of the 4 boxes still need 15 days. ${r ? r.cells.map((c) => c.n).join(' · ') : ''} days so far.` }), sz && _jsxs("div", { class: "small muted", children: ["Both together vs the better one alone \u00B7 worth about ", r.worth, " separate days"] })] }));
}
export function PairView({ t }) {
    const { model, setTestStatus, toast } = useApp();
    const today = todayIso();
    const p = useMemo(() => (model ? prepare(model.testByDate, today, undefined, model.settings.raw) : null), [model, today]);
    if (!model || !p)
        return null;
    const r = readPair(p, t);
    const o = OUTCOMES.find((x) => x.id === t.outcome);
    const a = sourceLabel(t.testSource);
    const b = sourceLabel(t.andSource ?? '');
    const cell = (x, y) => r?.cells.find((c) => c.a === x && c.b === y);
    const dp = o?.unit === 'kg' ? 2 : 1;
    const box = (x, y) => {
        const c = cell(x, y);
        const best = r?.ready && x && y;
        return _jsxs("td", { class: `pair-cell${best ? ' best' : ''}${c && c.n < 15 ? ' few' : ''}`, children: [_jsx("div", { class: "v", children: fmt(c?.raw, dp) }), _jsxs("div", { class: "small muted", children: [c?.n ?? 0, " days"] })] });
    };
    const archived = isArchived(t);
    const toggle = async () => {
        try {
            await setTestStatus(t, archived ? 'Watching' : 'Archived');
            toast(archived ? 'Restored.' : 'Archived. It keeps its result.');
        }
        catch (e) {
            toast(e.message);
        }
    };
    return (_jsxs(_Fragment, { children: [_jsx("div", { class: "card stack", children: r?.ready && r.size
                    ? _jsxs(_Fragment, { children: [_jsxs("div", { class: "small", children: ["Doing both against the better of the two alone, on ", _jsx("b", { children: lc(o?.label ?? t.outcome) }), " (trend-adjusted):"] }), _jsx(SizeHead, { gap: r.size.gap, lo: r.size.lo, hi: r.size.hi, unit: r.unit, helps: (r.size.gap > 0) === (r.better === 'higher'), small: r.size.pNotice < 0.2 }), _jsx(TwoChances, { sure: r.size.sure, pNotice: r.size.pNotice, notice: r.size.notice, unit: r.unit, gap: r.size.gap, helps: (r.size.gap > 0) === (r.better === 'higher') }), _jsxs("div", { class: "small muted", children: ["Similar days count less, so these days are worth about ", r.worth, " separate ones."] })] })
                    : _jsx("div", { class: "small", children: "Each box needs 15 days before the app reads it." }) }), _jsxs("div", { class: "card", children: [_jsx("h2", { children: o?.label ?? t.outcome }), _jsxs("table", { class: "pair-grid", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", {}), _jsxs("th", { children: [b, " ", t.andRule && t.andRule !== 'marked' ? `${t.andRule.replace('_', ' ')} ${t.andValue}` : ''] }), _jsx("th", { children: "Not" })] }) }), _jsxs("tbody", { children: [_jsxs("tr", { children: [_jsxs("th", { children: [a, " ", t.testRule && t.testRule !== 'marked' ? `${t.testRule.replace('_', ' ')} ${t.testValue}` : ''] }), box(true, true), box(true, false)] }), _jsxs("tr", { children: [_jsx("th", { children: "Not" }), box(false, true), box(false, false)] })] })] }), _jsx("div", { class: "small muted", children: "Plain averages in each box. The % compares the trend-adjusted values, so slow drifts over the years don't count. Greyed boxes have under 15 days." })] }), _jsx("button", { class: "btn", onClick: toggle, children: archived ? 'Restore' : 'Archive' })] }));
}
/** How much this matters, worked out, with your own say (saved in the Findings tab). */
function ImportanceCard({ model, f, rec }) {
    const { saveFindings, toast } = useApp();
    const [busy, setBusy] = useState(false);
    const own = rec?.importance ?? '';
    const imp = findingImportance(f.key, f.group, own, model.settings);
    const auto = findingImportance(f.key, f.group, '', model.settings);
    const set = async (v) => {
        setBusy(true);
        try {
            await saveFindings([{ key: f.key, name: rec?.name || findingName(f), group: rec?.group ?? f.group, since: rec?.since, sure: rec?.sure ?? f.sure, archivedOn: rec?.archivedOn, method: rec?.method, before: rec?.before, movedOn: rec?.movedOn, importance: v }]);
            toast(v === 'mine' ? 'Marked as mattering to you' : v === 'low' ? 'Marked not important' : 'Back to automatic');
        }
        catch (e) {
            toast(e.message);
        }
        setBusy(false);
    };
    const chip = (v, label) => _jsx("button", { type: "button", class: "chip", disabled: busy, "aria-pressed": own === v ? 'true' : 'false', onClick: () => set(v), children: label });
    return (_jsxs("div", { class: "card stack", style: { gap: '8px' }, children: [_jsxs("div", { class: "between", children: [_jsx("h2", { style: { margin: 0 }, children: "Importance" }), _jsxs("span", { class: "row", style: { gap: '8px' }, children: [_jsx(ImpBars, { level: imp.level }), _jsx("b", { children: IMPORTANCE_LABEL[imp.level] })] })] }), _jsxs("div", { class: "imp-why small", children: [_jsx("span", { children: "How sure and how big" }), _jsx("b", { children: auto.why.sureBig }), _jsx("span", { children: "About a goal or a main measure" }), _jsx("b", { children: auto.why.main ? 'Yes' : 'No' }), _jsx("span", { children: "Something you can change" }), _jsx("b", { children: auto.why.change ? 'Yes' : 'No' })] }), _jsxs("div", { class: "chips", role: "group", "aria-label": "Your say", children: [chip('', `Automatic (${IMPORTANCE_LABEL[auto.level].toLowerCase()})`), chip('mine', 'Matters to me'), chip('low', 'Not important')] }), _jsx("div", { class: "small muted", children: "High ones show on Today and at the top of Insights. \"Not important\" keeps it here, just off Today and the top of Insights." })] }));
}
export function FindingDetail({ k }) {
    const { model, saveFindings, toast } = useApp();
    const result = useFindings();
    const today = todayIso();
    const tau = result?.tau;
    const p = useMemo(() => (model ? prepare(model.testByDate, today, undefined, model.settings.raw, tau) : null), [model, today, tau]);
    const key = decodeURIComponent(k);
    // Every measure the app knows, not just the finding ones, for the "what else changes" table.
    const effects = useMemo(() => {
        const f = result?.findings.find((x) => x.key === key);
        if (!model || !f || f.group === 'focus' || (f.kind !== 'daily' && f.kind !== 'body'))
            return [];
        return habitEffects(prepare(model.testByDate, today, OUTCOMES.map((o) => o.id), model.settings.raw, result?.tau), f.habit, model.tests);
    }, [model, result, key, today]);
    const back = _jsx("a", { href: "#/tests", style: { fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }, children: "\u2039 Findings" });
    if (!model || !result || !p)
        return _jsxs("div", { class: "page", children: [back, _jsx("div", { class: "card muted", children: "Working out findings\u2026" })] });
    const f = result.findings.find((x) => x.key === key);
    const rec = model.findings.find((r) => r.key === key);
    if (!f)
        return _jsxs("div", { class: "page", children: [back, _jsx("div", { class: "card muted", children: rec ? `${rec.name}: no longer a finding with today's data.` : 'Finding not found.' })] });
    const build = f.kind === 'buildup' || f.kind === 'event';
    const event = f.kind === 'event';
    const focus = f.group === 'focus';
    // Same-day reads only: a delayed or event read isn't about the habit on the day.
    const plain = f.kind === 'daily' || f.kind === 'body';
    const conf = plain ? confounder(p, f, habitsFor(model)) : null;
    const dose = plain && !focus ? doseCurve(p, f.habit, f.outcome) : null;
    const cuts = plain && !focus ? cutoffs(p, f.habit, f.outcome) : [];
    const dp = dpFor(f);
    const archive = async () => {
        try {
            await saveFindings([{ key: f.key, name: findingName(f), group: f.group, since: rec?.since, sure: f.sure, archivedOn: rec?.archivedOn ? undefined : today }]);
            toast(rec?.archivedOn ? 'Restored.' : 'Archived.');
        }
        catch (e) {
            toast(e.message);
        }
    };
    const notice = amountText(f.notice, f.unit);
    const shrunk = Math.abs(f.rawGap - f.gap) > Math.abs(f.rawGap) * 0.05;
    return (_jsxs("div", { class: "page", style: { maxWidth: '900px' }, children: [back, _jsx("h1", { style: { fontSize: '22px' }, children: findingName(f) }), _jsxs("div", { class: `answer ${f.group === 'confirmed' ? 'clear' : f.group === 'building' ? 'lean' : 'info'}`, children: [_jsxs("div", { class: "tag", children: [f.group === 'confirmed' ? `Worth acting on · ${f.helps ? 'helps' : 'worse'}` : GROUP_LABEL[f.group], " \u00B7 ", KIND_LABEL[f.kind]] }), _jsx("div", { class: "title", children: focus ? 'Natural days can’t tell' : `${sizeText(f.gap, f.unit)} ${lc(f.outcomeLabel)}` }), _jsxs("div", { class: "line", children: [_jsx(AnswerText, { text: findingLine(f) }), !focus && _jsxs(_Fragment, { children: [" Most likely between ", _jsx("b", { children: sizeText(f.lo, f.unit) }), " and ", _jsx("b", { children: sizeText(f.hi, f.unit) }), "."] })] })] }), _jsx(ImportanceCard, { model: model, f: f, rec: rec }), !focus && (_jsxs("div", { class: "card stack", children: [_jsx("h2", { style: { margin: 0 }, children: "How sure, by size" }), _jsx("div", { class: "small", children: "Chance the change is at least\u2026" }), _jsx(Ladder, { gap: f.gap, se: f.se, notice: f.notice, unit: f.unit, helps: f.helps }), _jsxs("div", { class: "small muted", children: ["Bold row: the smallest change in ", lc(f.outcomeLabel), " you'd notice, ", _jsx("b", { children: notice }), ". ", _jsx("a", { href: "#/setup", children: "Change it in Settings" }), "."] })] })), _jsxs("div", { class: "card", children: [_jsx("h2", { children: event ? 'Each time' : build ? 'Each start and stop' : 'Then and now' }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Period" }), _jsx("th", { class: "opt", children: "Dates" }), _jsx("th", { class: "num", children: "Gap" }), !focus && _jsxs("th", { class: "num", children: ["\u2265 ", notice] }), _jsx("th", { class: "num", children: "Days" }), _jsx("th", { class: "num opt", children: "Worth" })] }) }), _jsx("tbody", { children: f.eras.map((e) => (_jsxs("tr", { children: [_jsx("td", { children: e.label }), _jsxs("td", { class: "opt muted", children: [shortDate(e.from), " ", e.from.slice(2, 4), " \u2013 ", shortDate(e.to), " ", e.to.slice(2, 4)] }), _jsx("td", { class: "num", children: sizeText(e.gap, f.unit) }), !focus && _jsx("td", { class: "num", children: e.gap != null && e.se ? pct(atLeast({ gap: e.gap, se: e.se }, f.notice)) : '–' }), _jsxs("td", { class: "num", children: [e.test, " vs ", e.other] }), _jsx("td", { class: "num opt", children: e.worth })] }, e.label))) })] }) }), event
                        ? _jsx("div", { class: "small muted", children: "Each row compares the 4 weeks before it started with the 2 weeks after it ended. Plain values, not trend-adjusted, so a season or something else at the same time could also explain one row. Rows that agree are what count. Add events in Log." })
                        : build
                            ? _jsx("div", { class: "small muted", children: "Each row compares the 4 weeks before a start or stop with weeks 3 to 6 after, as the gap while doing it regularly. Plain values, not trend-adjusted, because a slow effect is what trend adjustment removes; so a season or another change at the same time could also explain one row. Rows that agree are what count." })
                            : _jsxs(_Fragment, { children: [_jsx("div", { class: "small", children: f.change ? `Lately the effect is ${CHANGE_TEXT[f.change]}.` : 'Not enough days in both periods to compare them yet.' }), _jsxs("div", { class: "small muted", children: ["Gap is trend-adjusted: each day against your own 28 days before. Worth is how many separate days they count as.", f.kind === 'later' ? ' Only days with nothing done since count, so a habit done in runs doesn’t just repeat its same-day effect.' : ' A focused test on this habit and outcome adds its own row.'] })] })] }), !focus && (plain || f.kind === 'later') && _jsx(EvidenceCard, { f: f, p: p }), f.kind === 'buildup' && _jsx(BuildUpChart, { f: f, p: p }), dose && _jsx(DoseCard, { f: f, bins: dose }), cuts.length >= 3 && _jsx(CutoffCard, { f: f, cuts: cuts }), !focus && plain && _jsx(EffectsCard, { effects: effects, main: f.outcome, findingKeys: new Set(result.findings.map((x) => x.key)) }), conf && (_jsxs("div", { class: "card stack", children: [_jsx("h2", { children: "Could something else explain it?" }), _jsxs("div", { class: "small", children: ["On these days you also more often had ", _jsx("b", { children: lc(conf.name) }), " (", Math.round(conf.rateOn * 100), "% vs ", Math.round(conf.rateOff * 100), "% of other days). With that held level, the gap is ", _jsx("b", { children: signed(conf.adjusted, dp) }), conf.adjusted != null && Math.abs(conf.adjusted) < Math.abs(f.rawGap) / 2 ? ', much smaller, so a focused test would help.' : ', so it still holds.'] })] })), !focus && (_jsxs("div", { class: "card stack", children: [_jsx("h2", { style: { margin: 0 }, children: "Why it isn't simply 99%" }), _jsxs("div", { class: "small", children: [_jsx("b", { children: "Similar days count less." }), " ", event ? 'Weeks around each event are alike' : build ? 'Weeks around each start or stop are alike' : 'Neighbouring days are alike (habits come in runs, and one night is a lot like the last)', ", so ", (f.test + f.other).toLocaleString(), " days are worth about ", _jsx("b", { children: f.worth.toLocaleString() }), " separate ones."] }), _jsxs("div", { class: "small", children: [_jsx("b", { children: "Lucky pairs get pulled back." }), " ", result.checked.toLocaleString(), " pairs are checked, so the biggest gaps are partly luck.", shrunk ? _jsxs(_Fragment, { children: [" The raw gap of ", sizeText(f.rawGap, f.unit), " is pulled back to ", _jsx("b", { children: sizeText(f.gap, f.unit) }), "."] }) : ' This one barely moves.'] }), _jsxs("div", { class: "small", children: [_jsx("b", { children: "Size, not just direction." }), " ", pct(f.sure), " sure there's some effect; ", pct(f.pNotice), " sure it's at least ", notice, "."] })] })), !focus && _jsxs("a", { class: "card between", href: helpsHref(f.outcome), style: { color: 'inherit' }, children: [_jsxs("b", { children: ["Everything that changes ", lc(f.outcomeLabel)] }), _jsx("span", { "aria-hidden": "true", children: "\u203A" })] }), _jsxs("div", { class: "row", style: { gap: '8px', flexWrap: 'wrap' }, children: [!event && _jsx("a", { class: "btn primary", href: focusLink(f.habit, f.group === 'focus' ? 'stress_same' : f.outcome), children: "Make it a focused test" }), !event && !f.habit.and && f.kind !== 'body' && _jsx("a", { class: "btn", href: focusLink(f.habit, f.outcome).replace('#/tests/new?', '#/tests/exp-new?'), children: "Plan an experiment" }), _jsx("button", { class: "btn", onClick: archive, children: rec?.archivedOn ? 'Restore' : 'Archive' })] })] }));
}
const effectWord = (e) => (e.group === 'confirmed' ? (e.helps ? 'Better' : 'Worse') : e.sure >= 0.95 && e.pNotice < 0.2 ? 'Real but small' : e.sure >= 0.8 ? (e.helps ? 'Leaning better' : 'Leaning worse') : 'No clear change');
/** Every measure the app has, on days with the habit vs without: the old "what else changed" table, each measure linked to everything that changes it. */
function EffectsCard({ effects, main, findingKeys }) {
    const [all, setAll] = useState(false);
    if (!effects.length)
        return null;
    const rows = [...effects].sort((a, b) => (a.outcome === main ? -1 : b.outcome === main ? 1 : b.pNotice - a.pNotice || b.sure - a.sure));
    const clear = rows.filter((e) => e.outcome === main || e.sure >= 0.8);
    const shown = all ? rows : clear;
    return (_jsxs("div", { class: "card", children: [_jsx("h2", { children: "What else changes on those days" }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data effects", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Measure" }), _jsx("th", { class: "num", children: "Those days" }), _jsx("th", { class: "num opt", children: "Others" }), _jsx("th", { class: "num", children: "Gain" }), _jsx("th", { class: "num", children: "Notice" }), _jsx("th", { class: "opt", children: "Read" })] }) }), _jsx("tbody", { children: shown.map((e) => {
                                const dp = dpFor(e);
                                const tone = e.sure >= 0.8 && !(e.sure >= 0.95 && e.pNotice < 0.2) ? (e.helps ? 'better' : 'worse') : '';
                                return (_jsxs("tr", { class: e.outcome === main ? 'main' : '', children: [_jsxs("td", { children: [_jsxs("a", { href: helpsHref(e.outcome), children: [e.outcomeLabel, " \u203A"] }), e.outcome === main && _jsx("span", { class: "main-tag", children: "this" }), findingKeys.has(e.key) && e.outcome !== main && _jsxs(_Fragment, { children: [" \u00B7 ", _jsx("a", { class: "small", href: findingHref(e.key), children: "finding" })] })] }), _jsx("td", { class: "num", children: fmt(e.testMean, dp) }), _jsx("td", { class: "num muted opt", children: fmt(e.otherMean, dp) }), _jsx("td", { class: `num read ${tone}`, children: sizeText(e.gap, e.unit) }), _jsx("td", { class: "num", children: e.sure >= 0.8 ? pct(e.pNotice) : '–' }), _jsx("td", { class: `read opt ${tone}`, children: effectWord(e) })] }, e.outcome));
                            }) })] }) }), clear.length <= 1 && !all && _jsx("div", { class: "small", children: "Nothing else clearly changes on those days." }), rows.length > clear.length && _jsx("button", { class: "btn quiet small-btn", onClick: () => setAll(!all), children: all ? 'Only the clear ones' : `Show all ${rows.length} measures` }), _jsx("div", { class: "small muted", children: "Tap a measure to see everything that changes it. Gain is trend-adjusted and pulled back for luck like the main finding; Notice is how sure it's at least the smallest change you'd notice. With this many measures a couple of leanings will be chance, so treat them as leads." })] }));
}
/** For an amount habit: the outcome by how much you did, and where most of the gain is reached. */
function DoseCard({ f, bins }) {
    const most = mostGainBy(bins, f.better);
    const key = f.habit.source.slice(6);
    const label = sourceLabelShort(key);
    const W = 600, H = 170, L = 8, R = 8, T = 18, B = 34;
    const max = Math.max(...bins.map((b) => Math.abs(b.gain)), 1e-9);
    const bw = (W - L - R) / bins.length;
    const mid = T + (H - T - B) / 2;
    const hh = (H - T - B) / 2;
    const n = (x) => (Math.abs(x) >= 100 ? Math.round(x).toLocaleString() : Math.abs(x) >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
    return (_jsxs("div", { class: "card", children: [_jsxs("h2", { children: [f.outcomeLabel, " by ", label] }), _jsxs("svg", { viewBox: `0 0 ${W} ${H}`, class: "dose", role: "img", "aria-label": `${f.outcomeLabel} by ${label}, as the change from the lowest amounts`, children: [_jsx("line", { x1: L, x2: W - R, y1: mid, y2: mid, class: "base" }), bins.map((b, i) => {
                        const h = (Math.abs(b.gain) / max) * hh;
                        const good = (b.gain > 0) === (f.better === 'higher');
                        return (_jsxs("g", { children: [_jsx("rect", { x: L + i * bw + 8, width: bw - 16, y: b.gain >= 0 ? mid - h : mid, height: Math.max(1, h), rx: "3", class: `bar${good || b.gain === 0 ? '' : ' neg'}` }), _jsx("text", { x: L + i * bw + bw / 2, y: b.gain >= 0 ? mid - h - 4 : mid + h + 12, "text-anchor": "middle", class: "tick", children: i === 0 ? 'base' : sizeText(b.gain, f.unit) }), _jsx("text", { x: L + i * bw + bw / 2, y: H - 16, "text-anchor": "middle", class: "tick", children: b.from === b.to ? n(b.from) : `${n(b.from)}–${n(b.to)}` }), _jsxs("text", { x: L + i * bw + bw / 2, y: H - 3, "text-anchor": "middle", class: "tick", children: [b.days, " days"] })] }, i));
                    })] }), _jsx("div", { class: "small", children: most && most !== bins[0] ? _jsxs(_Fragment, { children: ["Most of the gain is reached by about ", _jsx("b", { children: n(most.from) }), "; more than that adds little."] }) : 'No clear pattern by amount.' }), _jsxs("div", { class: "small muted", children: ["Days split into five groups of about the same size by ", label, ", each shown as the change from the lowest group (trend-adjusted)."] })] }));
}
/** The same read at several cut-offs, with the one most likely to be noticeable marked. */
function CutoffCard({ f, cuts }) {
    const best = bestCutoff(cuts, f.better);
    const label = sourceLabelShort(f.habit.source.slice(6));
    const word = f.habit.rule === 'below' ? 'under' : 'at least';
    const n = (x) => (Math.abs(x) >= 1000 ? x.toLocaleString('en-NZ') : String(x));
    const now = Number(f.habit.value);
    return (_jsxs("div", { class: "card", children: [_jsx("h2", { children: "Best cut-off" }), _jsx("div", { class: "small", children: best ? _jsxs(_Fragment, { children: ["Drawing the line at ", _jsxs("b", { children: [word, " ", n(best.value)] }), " gives the best chance of a change you'd notice (", pct(best.pNotice), ")", best.value === now ? ', the cut-off used here.' : _jsxs(_Fragment, { children: ["; this finding uses ", n(now), "."] })] }) : 'No cut-off gives a change in the better direction.' }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsxs("th", { children: [label[0].toUpperCase() + label.slice(1), " ", word] }), _jsx("th", { class: "num", children: "Gain" }), _jsxs("th", { class: "num", children: ["\u2265 ", amountText(f.notice, f.unit)] }), _jsx("th", { class: "num opt", children: "Days" })] }) }), _jsx("tbody", { children: cuts.map((c) => (_jsxs("tr", { class: best && c.value === best.value ? 'main' : '', children: [_jsxs("td", { children: [n(c.value), c.value === now && _jsx("span", { class: "main-tag", children: "this" })] }), _jsx("td", { class: "num", children: sizeText(c.gap, f.unit) }), _jsx("td", { class: "num", children: pct(c.pNotice) }), _jsxs("td", { class: "num opt", children: [c.test, " vs ", c.other] })] }, c.value))) })] }) }), _jsx("div", { class: "small muted", children: "Each row is the same trend-adjusted read with a different line between yes and no days. Picking the best of several flatters it a little, so a focused test at that amount is the real check." })] }));
}
const sourceLabelShort = (key) => lc(sourceLabel(`field:${key}`).replace(/\s*\(.*\)$/, ''));
/** Weekly averages over the years, with the weeks you were doing it regularly shaded. */
function BuildUpChart({ f, p }) {
    const base = { ...f.habit, name: f.habit.name, phrase: f.habit.phrase };
    const all = buildUpWeeks(p, base, f.outcome);
    const first = all.findIndex((w) => w.v != null);
    const weeks = first < 0 ? [] : all.slice(first);
    const vals = weeks.map((w) => w.v).filter((v) => v != null);
    if (vals.length < 8)
        return null;
    const W = 600, H = 170, L = 34, R = 6, T = 8, B = 22;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 1e-9) {
        lo -= 1;
        hi += 1;
    }
    const x = (i) => L + (i / Math.max(1, weeks.length - 1)) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const bw = (W - L - R) / Math.max(1, weeks.length - 1);
    let path = '';
    weeks.forEach((w, i) => { if (w.v != null)
        path += `${path && weeks[i - 1]?.v != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(w.v).toFixed(1)}`; });
    const years = [];
    weeks.forEach((w, i) => { const yr = w.start.slice(0, 4); if (!years.length || years[years.length - 1].y !== yr)
        years.push({ i, y: yr }); });
    const dp = Math.abs(hi) >= 20 ? 0 : 1;
    return (_jsxs("div", { class: "card", children: [_jsxs("h2", { children: [f.outcomeLabel, ", week by week"] }), _jsxs("svg", { viewBox: `0 0 ${W} ${H}`, class: "buildup-chart", role: "img", "aria-label": `Weekly ${lc(f.outcomeLabel)} with regular weeks shaded`, children: [weeks.map((w, i) => w.regular ? _jsx("rect", { x: x(i) - bw / 2, y: T, width: bw, height: H - T - B, class: "reg" }, i) : null), [lo, (lo + hi) / 2, hi].map((v) => _jsxs("g", { children: [_jsx("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }), _jsx("text", { x: L - 4, y: y(v) + 4, "text-anchor": "end", class: "tick", children: fmt(v, dp) })] }, v)), _jsx("path", { d: path, class: "line" }), years.filter((_, k) => years.length <= 8 || k % 2 === 0).map((t) => _jsx("text", { x: x(t.i), y: H - 6, class: "tick", children: t.y }, t.y))] }), _jsxs("div", { class: "small muted", children: [_jsx("span", { class: "swatch reg" }), " Weeks you were ", f.habit.source.startsWith('supp:') ? 'taking it' : 'doing it', " on most days. Look for the line settling higher or lower a few weeks into each shaded stretch."] })] }));
}
