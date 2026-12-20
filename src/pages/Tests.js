import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { suppHabitNames } from '../data/store';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp } from '../state';
import { addDays, todayIso } from '../data/dates';
import { CATEGORIES, READ_WHEN_LABELS, RULE_LABELS, isArchived, newTestId } from '../data/tests';
import { COMING_OUTCOMES, OUTCOMES, VERDICT_LABEL, evaluate, matches, sourceOptions } from '../calc/testEngine';
import { StatusBar } from '../ui/StatusBar';
import { LineChart } from '../ui/LineChart';
import { shortDate, signed } from '../ui/format';
import { IconPlus } from '../ui/icons';
import { AlertView, AnswerBanner, AnswerText, EffectsTable, alsoEffects, alsoText, EventLines, EventView, HistoryView, cardInfo, historyAnswer, ruleText, sourceLabel } from './testViews';
import { answerFor, otherEffects, pooledConfidence, thenAndNow } from '../calc/answers';
import { FindingDetail, FindingsTab, PairView } from './Findings';
import { SizeHead, TwoChances } from './sizeViews';
import { amountText, sizeText } from '../calc/effect';
import { MAX_ACTIVE_PAIRS } from '../calc/findings';
import { eventsBetween } from '../data/lifeEvents';
import { isWarning } from './Warnings';
import { WhatChanges } from './WhatChanges';
import { ExperimentDetail, ExperimentNew, ExperimentsTab } from './Experiments';
const pillClass = (r) => (r.verdict === 'clear' ? 'strong' : r.verdict === 'leaning' ? 'good' : r.verdict === 'early' ? 'warn' : '');
export function TestsPage({ sub }) {
    if (sub === 'new')
        return _jsx(NewTest, {});
    if (sub === 'exp-new')
        return _jsx(ExperimentNew, {});
    if (sub?.startsWith('exp~'))
        return _jsx(ExperimentDetail, { id: sub.slice(4) });
    if (sub?.startsWith('f~'))
        return _jsx(FindingDetail, { k: sub.slice(2) });
    if (sub?.startsWith('helps~'))
        return _jsx(WhatChanges, { outcome: decodeURIComponent(sub.slice(6)) });
    if (sub)
        return _jsx(TestDetail, { id: sub });
    return _jsx(TestList, {});
}
function bucket(t, today) {
    if (isArchived(t))
        return 'Archived';
    if (/done|answered/i.test(t.status) || (t.end && t.end < today))
        return 'Done';
    if (t.kind === 'planned')
        return 'Planned';
    if (t.kind === 'alert' || t.kind === 'history')
        return 'Active';
    if (!t.start || t.start > today)
        return 'Planned';
    return 'Active';
}
const FOCUS_SECTIONS = [['Active', 'Running'], ['Planned', 'Planned'], ['Done', 'Done'], ['Archived', 'Archived']];
function TestList() {
    const { model } = useApp();
    const [tabSel, setTab] = useState(location.hash.includes('focused') ? 'Focused tests' : location.hash.includes('experiments') ? 'Experiments' : 'Findings');
    const [cat, setCat] = useState('');
    const today = todayIso();
    // Early warnings live on Today and Trends; history questions and combinations sit with Findings.
    const focusedAll = (model?.tests ?? []).filter((t) => !isWarning(t) && t.kind !== 'history' && t.kind !== 'pair');
    const cats = [...new Set(focusedAll.map((t) => t.category || 'Other'))].sort();
    const tests = cat ? focusedAll.filter((t) => (t.category || 'Other') === cat) : focusedAll;
    // Warn when two active tests overlap: one change at a time keeps both readable.
    const active = focusedAll.filter((t) => bucket(t, today) === 'Active' && t.kind === 'compare' && !!t.end && !/always/i.test(t.notes));
    return (_jsxs("div", { class: "page", style: { maxWidth: '900px' }, children: [_jsxs("div", { class: "between", children: [_jsx("h1", { children: "Tests" }), _jsxs("a", { class: "btn primary", href: "#/tests/new", children: [_jsx(IconPlus, {}), "New test"] })] }), _jsx(StatusBar, {}), _jsx("div", { class: "seg", role: "group", "aria-label": "Section", children: ['Findings', 'Experiments', 'Focused tests'].map((f) => _jsx("button", { "aria-pressed": tabSel === f ? 'true' : 'false', onClick: () => setTab(f), children: f }, f)) }), tabSel === 'Findings' && _jsx(FindingsTab, {}), tabSel === 'Experiments' && _jsx(ExperimentsTab, {}), tabSel === 'Focused tests' && _jsx("div", { class: "small muted", children: "Things you change on purpose to check a finding. Test days add to what your history already showed, so the % keeps building." }), tabSel === 'Focused tests' && cats.length > 1 && (_jsx("div", { class: "chips", role: "group", "aria-label": "Category", children: ['', ...cats].map((c) => _jsx("button", { class: "chip", "aria-pressed": cat === c ? 'true' : 'false', onClick: () => setCat(c), children: c || 'All' }, c || 'all')) })), tabSel === 'Focused tests' && active.length > 1 && _jsxs("div", { class: "alert", children: [_jsx("b", { children: "Overlap" }), _jsxs("p", { children: [active.length, " tests are running at once. One change at a time keeps each result readable."] })] }), tabSel === 'Focused tests' && !focusedAll.length && _jsx("div", { class: "card muted", children: "No focused tests yet. Tap New test, or Make it a focused test on any finding." }), tabSel === 'Focused tests' && FOCUS_SECTIONS.map(([b, title]) => {
                const shown = tests.filter((t) => bucket(t, today) === b);
                if (!shown.length)
                    return null;
                return (_jsxs("div", { class: "stack", children: [_jsxs("div", { class: "section-label", children: [title, " (", shown.length, ")"] }), shown.map((t) => _jsx(FocusedCard, { t: t }, t.id))] }, b));
            })] }));
}
// Side effects read every measure over all your history, so they're worked
// out after the list shows, one card at a time, and kept until the data changes.
const alsoCache = new WeakMap();
let alsoQueue = Promise.resolve();
function useAlso(t) {
    const { model } = useApp();
    const today = todayIso();
    const key = t ? JSON.stringify([t, today]) : '';
    const cached = model && t ? alsoCache.get(model.testByDate)?.get(key) : undefined;
    const [list, setList] = useState(cached ?? []);
    useEffect(() => {
        if (!model || !t) {
            setList([]);
            return;
        }
        let cache = alsoCache.get(model.testByDate);
        if (!cache) {
            cache = new Map();
            alsoCache.set(model.testByDate, cache);
        }
        const have = cache.get(key);
        if (have) {
            setList(have);
            return;
        }
        let live = true;
        const store = cache;
        alsoQueue = alsoQueue.then(() => new Promise((done) => setTimeout(() => {
            if (live) {
                const got = alsoEffects(otherEffects(t, model.testByDate, today, model.settings.raw));
                store.set(key, got);
                setList(got);
            }
            done();
        }, 0)));
        return () => { live = false; };
    }, [model, key]);
    return list;
}
function FocusedCard({ t }) {
    const { model } = useApp();
    const today = todayIso();
    const started = t.kind === 'compare' && !!t.start && t.start <= today;
    const alsoList = useAlso(started ? t : null);
    if (!model)
        return null;
    const a = answerFor(t, model.tests, model.testByDate, sourceLabel, today);
    const tn = t.kind === 'compare' ? thenAndNow(t, model.testByDate, today, model.settings.raw) : null;
    const conf = tn?.confidence ?? null;
    const unit = OUTCOMES.find((o) => o.id === t.outcome)?.unit ?? '';
    const c = t.kind === 'compare' ? null : cardInfo(t, model, today);
    const r = t.kind === 'compare' ? evaluate(t, model.testByDate, today) : null;
    const need = t.daysEachSide || 7;
    const outcome = OUTCOMES.find((o) => o.id === t.outcome)?.label ?? t.outcome;
    const progress = c?.progress ?? (r && r.verdict !== 'not_started' && r.verdict !== 'clear' && r.verdict !== 'leaning' && r.verdict !== 'none' ? { pct: Math.min(1, Math.min(r.test.length, r.comparison.length) / need), label: `${r.test.length} vs ${r.comparison.length} days` } : undefined);
    const pill = c ? { text: c.pill, cls: c.pillClass } : r ? { text: bucket(t, today) === 'Planned' && t.start ? `Starts ${shortDate(t.start)}` : VERDICT_LABEL[r.verdict], cls: pillClass(r) } : null;
    const history = tn?.rows.filter((x) => x.label !== 'This test') ?? [];
    const histConf = history.length ? pooledConfidence(history, (t.better || OUTCOMES.find((o) => o.id === t.outcome)?.better || 'higher')) : null;
    return (_jsx("a", { class: `card stack test-card ${a.tone}`, href: `#/tests/${t.id}`, style: { color: 'inherit', gap: '6px' }, children: _jsx("div", { class: "finding-main", children: _jsxs("div", { class: "stack", style: { gap: '6px', minWidth: 0, flex: 1 }, children: [_jsxs("div", { class: "between", style: { alignItems: 'flex-start' }, children: [_jsx("b", { children: t.name }), pill && _jsx("span", { class: `status-pill ${pill.cls}`, children: pill.text })] }), _jsx("div", { class: "answer-short", children: _jsx(AnswerText, { text: a.tone === 'clear' || a.tone === 'lean' || a.tone === 'watch' || a.tone === 'none' ? `<b>${a.short.split(' · ')[0]}</b>${a.short.includes(' · ') ? ` · ${a.short.split(' · ').slice(1).join(' · ')}` : ''}` : a.short }) }), conf && _jsx(SizeHead, { gap: conf.gap, lo: conf.lo, hi: conf.hi, unit: unit, helps: conf.better === 'test', small: conf.pNotice < 0.2 }), conf && _jsx(TwoChances, { sure: conf.sure, pNotice: conf.pNotice, notice: conf.notice, unit: unit, gap: conf.gap, helps: conf.better === 'test' }), histConf && tn?.rows.some((x) => x.label === 'This test') && _jsxs("div", { class: "small muted", children: ["Was ", Math.min(99, Math.round(histConf.sure * 100)), "% from your history alone"] }), _jsx("div", { class: "small muted", children: c ? c.sub : outcome }), alsoList.length > 0 && (_jsxs("div", { class: "also-chips", children: [_jsx("span", { class: "small muted", children: "Also:" }), alsoList.map((e) => _jsx("span", { class: `also-chip ${e.verdict}`, children: alsoText(e) }, e.id))] })), progress && _jsxs("div", { class: "row", children: [_jsx("div", { class: "progress", style: { flex: 1 }, children: _jsx("div", { style: { width: `${progress.pct * 100}%` } }) }), _jsx("span", { class: "small muted", children: progress.label })] })] }) }) }));
}
const lcFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
function TestDetail({ id }) {
    const { model: full } = useApp();
    const [keepAll, setKeepAll] = useState(false);
    // With the switch off, every day counts, life events included.
    const model = full && keepAll ? { ...full, testByDate: full.byDate } : full;
    const t = model?.tests.find((x) => x.id === id);
    if (!model || !t)
        return _jsxs("div", { class: "page", children: [_jsx("a", { href: "#/tests", children: "\u2039 Tests" }), _jsx("div", { class: "card muted", children: "Test not found." })] });
    const today = todayIso();
    const back = _jsx("a", { href: t.kind === 'compare' || t.kind === 'event' || t.kind === 'planned' ? '#/tests?focused' : '#/tests', style: { fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }, children: "\u2039 Tests" });
    if (t.kind === 'pair') {
        return (_jsxs("div", { class: "page", style: { maxWidth: '900px' }, children: [back, _jsx("h1", { style: { fontSize: '22px' }, children: t.name }), _jsx(PairView, { t: t })] }));
    }
    if (t.kind !== 'compare') {
        const View = t.kind === 'event' ? EventView : t.kind === 'alert' ? AlertView : t.kind === 'history' ? HistoryView : null;
        return (_jsxs("div", { class: "page", style: { maxWidth: '900px' }, children: [_jsx("a", { href: "#/tests", style: { fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }, children: "\u2039 Tests" }), _jsx("h1", { style: { fontSize: '22px' }, children: t.name }), _jsx(AnswerBanner, { a: t.kind === 'history' ? historyAnswer(t, model) : answerFor(t, model.tests, model.testByDate, sourceLabel, today) }), View ? _jsx(View, { t: t, model: model }) : _jsxs("div", { class: "card stack", style: { gap: '6px' }, children: [_jsx("b", { children: t.status || 'Planned' }), _jsx("span", { class: "muted", children: t.notes || 'Nothing to read yet.' })] }), t.kind === 'event' && _jsx(EventLines, { t: t, model: model }), t.kind !== 'history' && _jsx(LeftOut, { t: t, model: full, keepAll: keepAll, setKeepAll: setKeepAll }), t.kind === 'event' && _jsx(ArchiveButton, { t: t }), t.notes && View && _jsxs("div", { class: "small muted", children: ["Notes: ", t.notes] })] }));
    }
    const outcome = OUTCOMES.find((o) => o.id === t.outcome);
    const r = evaluate(t, model.testByDate, today);
    const rounds = model.tests.filter((x) => x.name === t.name).sort((a, b) => a.round - b.round).map((x) => ({ t: x, r: evaluate(x, model.testByDate, today) }));
    const rule = ruleText(t);
    const source = sourceLabel(t.testSource);
    return (_jsxs("div", { class: "page", style: { maxWidth: '900px' }, children: [back, _jsxs("div", { children: [_jsx("h1", { style: { fontSize: '22px' }, children: t.name }), _jsxs("div", { class: "muted small", style: { marginTop: '4px' }, children: ["Test days: ", source, " ", rule, " \u00B7 vs ", t.compare, " \u00B7 outcome: ", outcome?.label ?? t.outcome, " (", (t.better || outcome?.better) === 'lower' ? 'lower' : 'higher', " is better)", t.readWhen ? ` · read ${READ_WHEN_LABELS[t.readWhen]}` : ''] })] }), _jsx(AnswerBanner, { a: answerFor(t, model.tests, model.testByDate, sourceLabel, today) }), _jsx(ThenNowCard, { tn: thenAndNow(t, model.testByDate, today, model.settings.raw), name: t.name, outcome: outcome?.label ?? t.outcome, unit: outcome?.unit ?? '' }), _jsx(LeftOut, { t: t, model: full, keepAll: keepAll, setKeepAll: setKeepAll }), _jsx(EffectsTable, { t: t, model: model }), r.running.length > 1 && (_jsxs("div", { class: "card", children: [_jsx("h2", { children: "How the answer firmed up" }), _jsx("div", { class: "small muted", children: "Gap between test and comparison days as days were added" }), _jsx(LineChart, { label: "Running gap between test and comparison days", points: r.running.flatMap((p) => [{ date: p.date, line: p.gap, dot: null }]), goal: 0, format: (n) => n.toFixed(2), height: 170 }), _jsxs("div", { class: "small muted", children: ["Dashed line = no difference. Latest likely range: ", signed(r.running[r.running.length - 1].lo, 2), " to ", signed(r.running[r.running.length - 1].hi, 2), "."] })] })), rounds.length > 1 && (_jsxs("div", { class: "card", children: [_jsx("h2", { children: "Your response over time" }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Round" }), _jsx("th", { children: "Started" }), _jsx("th", { children: "Gap" }), _jsx("th", { children: "Days" }), _jsx("th", { children: "Result" })] }) }), _jsx("tbody", { children: rounds.map(({ t: x, r: rr }) => (_jsxs("tr", { children: [_jsx("td", { children: x.round }), _jsx("td", { children: shortDate(x.start) }), _jsx("td", { children: signed(rr.gap, 2) }), _jsxs("td", { children: [rr.test.length, " vs ", rr.comparison.length] }), _jsx("td", { children: VERDICT_LABEL[rr.verdict] })] }, x.id))) })] }) })] })), _jsx(ArchiveButton, { t: t }), t.notes && _jsxs("div", { class: "small muted", children: ["Notes: ", t.notes] })] }));
}
/** Archive keeps the row and its result; restore puts it back where it was. */
function ArchiveButton({ t }) {
    const { setTestStatus, toast } = useApp();
    const [busy, setBusy] = useState(false);
    const archived = isArchived(t);
    const go = async () => {
        setBusy(true);
        try {
            await setTestStatus(t, archived ? 'Planned' : 'Archived');
            toast(archived ? 'Restored.' : 'Archived. It keeps its result and you can restore it.');
        }
        catch (e) {
            toast(e.message);
        }
        finally {
            setBusy(false);
        }
    };
    return _jsx("button", { class: "btn", style: { alignSelf: 'flex-start' }, disabled: busy, onClick: go, children: archived ? 'Restore' : 'Archive' });
}
const READ_TEXT = { clear: 'Clear', leaning: 'Leaning', none: 'No clear gap', few: 'Too few days' };
export function confidenceText(tn, name) {
    const c = tn?.confidence;
    if (!c)
        return null;
    if (c.word === 'Low')
        return `Confidence low: no clear direction yet (${c.days} days)`;
    return `Confidence ${c.word.toLowerCase()}, ${Math.min(99, Math.round(c.sure * 100))}%: ${c.better === 'test' ? lcFirst(name) + ' helps' : 'better without ' + lcFirst(name)}`;
}
/** Earlier years, the last 12 months and this test, pooled: how big, and how sure. */
function ThenNowCard({ tn, name, outcome, unit }) {
    if (!tn || !tn.rows.length)
        return null;
    const c = tn.confidence;
    const helps = c?.better === 'test';
    return (_jsxs("div", { class: "card stack", children: [_jsxs("div", { class: "card-title", children: [_jsx("h2", { children: "What all your data says" }), c && _jsx("span", { class: `status-pill ${c.pNotice >= 0.8 ? 'strong' : c.sure >= 0.95 && c.pNotice < 0.2 ? '' : c.sure >= 0.9 ? 'warn' : ''}`, children: c.pNotice >= 0.8 ? 'Worth acting on' : c.sure >= 0.95 && c.pNotice < 0.2 ? 'Real but small' : c.sure >= 0.9 ? 'Building' : 'No clear answer yet' })] }), c && (_jsxs(_Fragment, { children: [_jsxs("div", { class: "small", children: [helps ? _jsxs(_Fragment, { children: ["Days with ", _jsx("b", { children: lcFirst(name) })] }) : _jsxs(_Fragment, { children: ["Days ", _jsxs("b", { children: ["without ", lcFirst(name)] })] }), " on ", lcFirst(outcome), ", pooling your history and this test:"] }), _jsx(SizeHead, { gap: c.gap, lo: c.lo, hi: c.hi, unit: unit, helps: helps, small: c.pNotice < 0.2 }), _jsx(TwoChances, { sure: c.sure, pNotice: c.pNotice, notice: c.notice, unit: unit, gap: c.gap, helps: helps }), _jsxs("div", { class: "small muted", children: [c.days, " days, worth about ", c.worth, " separate ones once similar days count less. Smallest change you'd notice: ", amountText(c.notice, unit), " (Settings)."] })] })), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Period" }), _jsx("th", { class: "opt", children: "Dates" }), _jsx("th", { class: "num", children: "Gap" }), _jsx("th", { class: "num", children: "Days" }), _jsx("th", { class: "num opt", children: "Worth" }), _jsx("th", { children: "Read" })] }) }), _jsx("tbody", { children: tn.rows.map((r) => (_jsxs("tr", { children: [_jsx("td", { children: r.label }), _jsxs("td", { class: "opt muted", children: [shortDate(r.from), " ", r.from.slice(2, 4), " \u2013 ", shortDate(r.to), " ", r.to.slice(2, 4)] }), _jsx("td", { class: "num", children: sizeText(r.gap, unit) }), _jsxs("td", { class: "num", children: [r.test, " vs ", r.other] }), _jsx("td", { class: "num opt", children: r.worth }), _jsx("td", { children: READ_TEXT[r.read] })] }, r.label))) })] }) }), _jsxs("div", { class: "small", children: [_jsx("b", { children: "Then and now:" }), " ", tn.line] }), _jsx("div", { class: "small muted", children: "Gap is test days minus other days. Each period is read on its own, then all of them are pooled, so new days build on what your history already showed rather than starting from zero. Neighbouring days are alike, so a block of test days counts for less than days mixed at random. Past years weren't a planned test, so other changes can blur them; the test period is the cleanest read." })] }));
}
/** Life events left out of this test's period, with a switch to put them back. */
function LeftOut({ t, model, keepAll, setKeepAll }) {
    const today = todayIso();
    const from = t.kind === 'alert' ? addDays(today, -55) : t.start;
    if (!from)
        return null;
    const to = t.end && t.end < today ? t.end : today;
    const evs = eventsBetween(model.lifeEvents, from, to, today).filter((e) => e.leaveOut);
    if (!evs.length)
        return null;
    let n = 0;
    for (let d = from; d <= to; d = addDays(d, 1))
        if (model.leftOut.has(d))
            n++;
    return (_jsxs("div", { class: "card", children: [_jsx("h2", { children: "Days left out of this test" }), _jsx("ul", { class: "plain", children: evs.map((e) => _jsxs("li", { children: [_jsx("span", { class: `ev-dot ${e.kind.toLowerCase()}` }), " ", _jsx("b", { children: e.kind }), " ", _jsxs("span", { class: "muted", children: ["\u00B7 ", shortDate(e.from), e.to !== e.from ? ` – ${e.to ? shortDate(e.to) : 'now'}` : '', e.note ? ` · ${e.note}` : ''] })] }, e.row)) }), _jsxs("label", { class: "switch-row", children: [_jsx("input", { type: "checkbox", role: "switch", checked: !keepAll, onChange: (e) => setKeepAll(!e.target.checked) }), "Leave these ", n, " ", n === 1 ? 'day' : 'days', " out"] }), _jsx("div", { class: "small muted", children: "Turn it off to see the answer with every day in. Which kinds are left out is set per event in Log." })] }));
}
function NewTest() {
    const { model, addTest, toast } = useApp();
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
    const againId = q.get('again');
    const base = model?.tests.find((x) => x.id === againId);
    const today = todayIso();
    const sources = useMemo(() => sourceOptions(model ? suppHabitNames(model) : []), [model]);
    const [f, setF] = useState({
        name: base?.name ?? q.get('name') ?? '',
        category: base?.category ?? CATEGORIES[0],
        testSource: base?.testSource ?? q.get('source') ?? sources[0]?.id ?? '',
        testRule: (base?.testRule || q.get('rule') || 'marked'),
        testValue: base?.testValue ?? q.get('value') ?? '',
        outcome: base?.outcome ?? q.get('outcome') ?? OUTCOMES[0].id,
        readWhen: (base?.readWhen || 'next_morning'),
        better: (base?.better || ''),
        start: base ? today : addDays(today, 1),
        end: q.get('outcome') && !base ? addDays(today, 14) : '',
        daysEachSide: String(base?.daysEachSide ?? 7),
        notes: '',
        andSource: '',
        andRule: '',
        andValue: '',
    });
    const [saving, setSaving] = useState(false);
    if (!model)
        return _jsx("div", { class: "page", children: _jsx(StatusBar, {}) });
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
    const src = sources.find((s) => s.id === f.testSource);
    const rules = src?.kind === 'flag' ? ['marked'] : src?.kind === 'time' ? ['before_time', 'after_time'] : ['at_least', 'below', 'marked'];
    const rule = rules.includes(f.testRule) ? f.testRule : rules[0];
    const src2 = sources.find((s) => s.id === f.andSource);
    const rules2 = src2?.kind === 'flag' ? ['marked'] : src2?.kind === 'time' ? ['before_time', 'after_time'] : ['at_least', 'below', 'marked'];
    const rule2 = rules2.includes(f.andRule) ? f.andRule : rules2[0];
    const pair = !!f.andSource;
    const activePairs = model.tests.filter((t) => t.kind === 'pair' && !isArchived(t)).length;
    const preview = model.days.filter((d) => d.date >= addDays(today, -180)).reduce((acc, d) => {
        const m = matches(d, f.testSource, rule, f.testValue);
        if (m === true)
            acc.test++;
        else if (m === false)
            acc.comp++;
        return acc;
    }, { test: 0, comp: 0 });
    const save = async () => {
        if (!f.name.trim())
            return toast('Give the test a name.');
        if (pair && activePairs >= MAX_ACTIVE_PAIRS)
            return toast(`${MAX_ACTIVE_PAIRS} combinations are already being watched. Archive one in Findings first.`);
        setSaving(true);
        try {
            await addTest({
                id: newTestId(model.tests),
                name: f.name.trim(),
                category: f.category,
                kind: pair ? 'pair' : base?.kind ?? 'compare',
                status: pair ? 'Watching' : 'Planned',
                round: base ? Math.max(...model.tests.filter((x) => x.name === base.name).map((x) => x.round)) + 1 : 1,
                testSource: f.testSource,
                testRule: rule,
                testValue: f.testValue,
                compare: base?.compare ?? 'all other days',
                outcome: f.outcome,
                readWhen: f.readWhen,
                better: f.better,
                start: f.start,
                end: f.end || undefined,
                daysEachSide: Number(f.daysEachSide) || 7,
                notes: f.notes,
                retestAfterDays: 0,
                ...(pair ? { andSource: f.andSource, andRule: rule2, andValue: f.andValue, category: 'Combinations', daysEachSide: 15 } : {}),
            });
            toast(pair ? 'Combination saved. It shows under Findings.' : 'Test saved to your sheet.');
            location.hash = pair ? '#/tests' : '#/tests?focused';
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setSaving(false);
        }
    };
    return (_jsxs("div", { class: "page", style: { maxWidth: '720px' }, children: [_jsx("a", { href: "#/tests", style: { fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }, children: "\u2039 Tests" }), _jsx("h1", { children: base ? `New round: ${base.name}` : 'Add a test' }), _jsxs("div", { class: "card stack", children: [_jsxs("label", { class: "field", children: ["Name", _jsx("input", { value: f.name, onInput: set('name') })] }), _jsxs("label", { class: "field", children: ["Category", _jsx("select", { value: f.category, onChange: set('category'), children: CATEGORIES.map((c) => _jsx("option", { children: c }, c)) })] })] }), _jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "1. What counts as a test day?" }), _jsxs("div", { class: "form-grid", children: [_jsxs("label", { class: "field", children: ["Data", _jsx("select", { value: f.testSource, onChange: (e) => setF({ ...f, testSource: e.target.value, testRule: '' }), children: sources.map((s) => _jsx("option", { value: s.id, children: s.label }, s.id)) })] }), _jsxs("label", { class: "field", children: ["Rule", _jsx("select", { value: rule, onChange: set('testRule'), children: rules.map((r) => _jsx("option", { value: r, children: RULE_LABELS[r] }, r)) })] }), rule !== 'marked' && _jsxs("label", { class: "field", style: { gridColumn: '1 / -1' }, children: [rule.endsWith('time') ? 'Time (HH:MM)' : 'Value', _jsx("input", { value: f.testValue, onInput: set('testValue'), inputMode: rule.endsWith('time') ? 'text' : 'decimal' })] })] }), _jsxs("label", { class: "field", children: ["And also (optional, makes it a combination)", _jsxs("select", { value: f.andSource, onChange: (e) => setF({ ...f, andSource: e.target.value, andRule: '' }), children: [_jsx("option", { value: "", children: "Nothing else" }), sources.filter((s) => s.id !== f.testSource).map((s) => _jsx("option", { value: s.id, children: s.label }, s.id))] })] }), pair && (_jsxs("div", { class: "form-grid", children: [_jsxs("label", { class: "field", children: ["Rule", _jsx("select", { value: rule2, onChange: set('andRule'), children: rules2.map((r) => _jsx("option", { value: r, children: RULE_LABELS[r] }, r)) })] }), rule2 !== 'marked' && _jsxs("label", { class: "field", children: [rule2.endsWith('time') ? 'Time (HH:MM)' : 'Value', _jsx("input", { value: f.andValue, onInput: set('andValue'), inputMode: rule2.endsWith('time') ? 'text' : 'decimal' })] })] })), _jsx("div", { class: "small muted", children: pair ? `A combination is read from all your days as a 2×2: both, each alone, neither. It shows under Findings (${activePairs} of ${MAX_ACTIVE_PAIRS} in use).` : 'Compared with: all other days in the test period, plus your history.' })] }), _jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "2. What should change?" }), _jsxs("div", { class: "form-grid", children: [_jsxs("label", { class: "field", children: ["Outcome", _jsx("select", { value: f.outcome, onChange: set('outcome'), children: OUTCOMES.map((o) => _jsx("option", { value: o.id, children: o.label }, o.id)) })] }), _jsxs("label", { class: "field", children: ["Better is", _jsxs("select", { value: f.better, onChange: set('better'), children: [_jsx("option", { value: "", children: "Default for this outcome" }), _jsx("option", { value: "higher", children: "Higher" }), _jsx("option", { value: "lower", children: "Lower" })] })] })] }), COMING_OUTCOMES.length > 0 && _jsxs("div", { class: "small muted", children: ["Coming later: ", COMING_OUTCOMES.join(', '), "."] })] }), _jsxs("div", { class: "card stack", children: [_jsx("div", { class: "section-label", children: "3. When" }), _jsxs("div", { class: "form-grid three", children: [_jsxs("label", { class: "field", children: ["Start", _jsx("input", { type: "date", value: f.start, onInput: set('start') })] }), _jsxs("label", { class: "field", children: ["End (optional)", _jsx("input", { type: "date", value: f.end, onInput: set('end') })] }), _jsxs("label", { class: "field", children: ["Days each side", _jsx("input", { inputMode: "numeric", value: f.daysEachSide, onInput: set('daysEachSide') })] })] }), _jsxs("label", { class: "field", children: ["Notes", _jsx("input", { value: f.notes, onInput: set('notes') })] })] }), _jsxs("div", { class: "banner", children: ["Preview from the last 6 months: ", preview.test, " days would have counted as test days and ", preview.comp, " as comparison days."] }), _jsx("button", { class: "btn primary block", onClick: save, disabled: saving, children: saving ? 'Saving…' : 'Save test' })] }));
}
