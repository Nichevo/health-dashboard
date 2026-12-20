import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "preact/jsx-runtime";
import { useMemo } from 'preact/hooks';
import { helpsHref } from './sizeViews';
import { addDays, todayIso } from '../data/dates';
import { otherEffects } from '../calc/answers';
import { RULE_LABELS } from '../data/tests';
import { DEFAULT_EXERCISES, TRACKING_FIELDS } from '../data/fields';
import { FOOD_SOURCES, OURA_SOURCES, dateList } from '../calc/testEngine';
import { RECOVERY, evaluateAlert, evaluateEvent, illness, seasonal, supplementMarkers } from '../calc/testKinds';
import { READ_LABEL } from '../calc/food';
import { LineChart } from '../ui/LineChart';
import { Tile } from '../ui/Tile';
import { fmt, shortDate, signed } from '../ui/format';
// Views for event, alert, history and planned tests. Compare tests are in Tests.tsx.
// Plain names for Oura values that aren't offered as test sources.
const EXTRA_LABELS = {
    'oura.lowestHr': 'Lowest overnight heart rate',
    'oura.hrv': 'HRV',
    'oura.awakeMin': 'Minutes awake',
    'oura.readiness': 'Readiness',
    'oura.sleepHours': 'Hours asleep',
    'food.containerKcal': 'Container-food calories',
};
export function sourceLabel(id) {
    const [kind, key] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
    if (kind === 'supp' || kind === 'days')
        return key;
    if (EXTRA_LABELS[key])
        return EXTRA_LABELS[key];
    if (key === 'oura.sleepScore')
        return 'Sleep score';
    if (kind === 'ex')
        return key === 'any' ? 'Any strength exercise' : DEFAULT_EXERCISES.find((e) => e.key === key)?.label ?? key;
    if (kind === 'dow')
        return 'Weekend';
    if (kind === 'event')
        return `After ${key.toLowerCase()}`;
    return OURA_SOURCES.find((o) => o.key === key)?.label ?? FOOD_SOURCES.find((o) => o.key === key)?.label ?? TRACKING_FIELDS.find((f) => f.key === key)?.label ?? key;
}
const FLAGS = new Set(FOOD_SOURCES.filter((f) => f.kind === 'flag').map((f) => `field:${f.key}`).concat(['field:oura.eveningWalk', 'field:oura.doze']));
export const ruleText = (t) => {
    // Yes/no values read better as "yes" or "no" than "at least 1" / "below 1".
    if (FLAGS.has(t.testSource) && t.testValue === '1')
        return t.testRule === 'at_least' ? '(yes)' : t.testRule === 'below' ? '(no)' : '';
    if (t.testRule === 'on_dates')
        return `on ${dateList(t.testValue).map((d) => shortDate(d)).join(', ')}`;
    return t.testRule ? `${RULE_LABELS[t.testRule]}${t.testValue && t.testRule !== 'marked' ? ` ${t.testValue}` : ''}` : '';
};
const per = (n, unit) => `${n} ${n === 1 ? unit.replace(/s$/, '') : unit}`;
const fmtAlert = (_a, v) => fmt(v, Math.abs(v ?? 0) >= 100 ? 0 : 1);
const changeText = (a) => (a.change == null ? '–' : a.pct ? `${signed(a.change, 0)}%` : signed(a.change, 1));
/** What the list card shows for a test that isn't a compare test. */
export function cardInfo(t, model, today) {
    if (t.kind === 'event') {
        const r = evaluateEvent(t, model.testByDate, today);
        const rec = RECOVERY.find((x) => x.id === t.outcome);
        return {
            pill: r.status === 'not_started' ? (t.start && t.start > today ? `Starts ${shortDate(t.start)}` : 'No events yet') : r.status === 'enough' ? 'Enough data' : `${r.counted} of ${r.target} events`,
            pillClass: r.status === 'enough' ? 'strong' : '',
            sub: `${rec?.label ?? t.outcome} · event`,
            progress: r.events.length ? { pct: Math.min(1, r.counted / r.target), label: r.avgDays != null ? `avg ${fmt(r.avgDays, 1)} ${rec?.unit ?? 'days'}` : 'waiting' } : undefined,
        };
    }
    if (t.kind === 'alert') {
        const a = evaluateAlert(t, model.testByDate, today);
        return {
            pill: a.state === 'rising' ? 'Rising' : a.state === 'maybe' ? 'Maybe' : a.state === 'quiet' ? 'Quiet' : 'No data',
            pillClass: a.state === 'rising' ? 'bad' : a.state === 'maybe' ? 'warn' : a.state === 'quiet' ? 'good' : '',
            sub: `${sourceLabel(t.testSource)}: ${fmtAlert(a, a.now)} vs ${fmtAlert(a, a.before)} · early warning`,
        };
    }
    if (t.kind === 'history') {
        const a = historyAnswer(t, model);
        return { pill: a.tone === 'info' ? 'No answer yet' : 'From history', pillClass: a.tone === 'info' ? '' : 'good', sub: t.notes || 'From the years in your sheet' };
    }
    return { pill: t.status || 'Planned', pillClass: '', sub: t.notes };
}
export function EventView({ t, model }) {
    const today = todayIso();
    const r = evaluateEvent(t, model.testByDate, today);
    const rec = RECOVERY.find((x) => x.id === t.outcome);
    const unit = rec?.unit ?? 'days';
    const done = r.events.filter((e) => !e.waiting && e.days != null).map((e) => e.days);
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "small muted", children: ["An event test counts how long you take to get back after something happens. Event: ", sourceLabel(t.testSource), " ", ruleText(t), ". Recovery: ", rec?.label.toLowerCase() ?? t.outcome, ", up to 7. A new event while still recovering counts as part of the first."] }), _jsxs("div", { class: "tiles", children: [_jsx(Tile, { label: "Events so far", value: `${r.counted} of ${r.target}`, sub: r.status === 'enough' ? 'enough for an answer' : `target ${r.target}, then an answer` }), _jsx(Tile, { label: `${unit[0].toUpperCase()}${unit.slice(1)} to recover`, value: fmt(r.avgDays, 1), sub: "average" }), _jsx(Tile, { label: "Longest", value: done.length ? String(Math.max(...done)) : '–', sub: unit }), _jsx(Tile, { label: "Not back in 7", value: String(r.notBack), sub: "events" })] }), _jsxs("div", { class: "card", children: [_jsx("h2", { children: "Each event" }), r.events.length ? (_jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Event" }), _jsx("th", { children: "Back in" })] }) }), _jsx("tbody", { children: r.events.map((e) => _jsxs("tr", { children: [_jsx("td", { children: shortDate(e.date) }), _jsx("td", { children: e.waiting ? 'waiting' : e.days == null ? 'not in 7' : per(e.days, unit) })] }, e.date)) })] }) })) : _jsx("p", { class: "muted", children: t.start && t.start > today ? `Starts ${shortDate(t.start)}.` : 'No events in the test period yet.' })] })] }));
}
export function AlertView({ t, model }) {
    const a = evaluateAlert(t, model.testByDate, todayIso());
    const roll = a.series.map((s, i) => {
        const w = a.series.slice(Math.max(0, i - 6), i + 1).map((x) => x.value).filter((v) => v != null);
        return { date: s.date, dot: s.value, line: w.length ? w.reduce((x, y) => x + y, 0) / w.length : null };
    });
    const dir = t.better === 'higher' ? 'drops' : 'rises';
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "small muted", children: ["Runs all the time: the last 28 full days against the 28 before. It turns Rising when ", sourceLabel(t.testSource).toLowerCase(), " ", dir, " by ", a.limit, " or more and the app is at least 90% sure that's more than the usual swings, and shows on Today until it settles.", a.sure != null && (a.state === 'rising' || a.state === 'maybe') ? ` Now: ${Math.min(99, Math.round(a.sure * 100))}% sure.` : ''] }), _jsxs("div", { class: "tiles", children: [_jsx(Tile, { label: "Last 28 days", value: fmtAlert(a, a.now), sub: `vs ${fmtAlert(a, a.before)} the 28 before` }), _jsx(Tile, { label: "Change", value: changeText(a), sub: `limit ${a.limit}`, subClass: a.state === 'rising' ? 'bad' : a.state === 'maybe' ? 'warn' : undefined })] }), _jsxs("div", { class: "card", children: [_jsx("h2", { children: "The last 56 days" }), _jsx(LineChart, { label: `${sourceLabel(t.testSource)}, last 56 days`, points: roll, height: 190 }), _jsx("div", { class: "small muted", children: "Dots are days, the line is a 7-day average. The first 28 days are the \"before\" window." })] })] }));
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The real answer for a history question, worked out from the sheet. */
export function historyAnswer(t, model) {
    const oura = model.oura.days;
    const none = (why) => ({ tone: 'info', tag: 'From your history', title: 'No answer yet', line: why, short: why });
    if (t.outcome === 'seasonal') {
        const s = seasonal(oura);
        const scored = s.rows.filter((r) => r.sleep != null && r.nights >= 10);
        if (scored.length < 6)
            return none('Needs at least 10 nights in 6 or more months of Oura sleep.');
        const best = scored.reduce((a, b) => (b.sleep > a.sleep ? b : a));
        const worst = scored.reduce((a, b) => (b.sleep < a.sleep ? b : a));
        const gap = best.sleep - worst.sleep;
        return {
            tone: gap >= 3 ? 'clear' : 'none',
            tag: 'From your history',
            title: gap >= 3 ? `You sleep best in ${MONTHS[best.month - 1]}, worst in ${MONTHS[worst.month - 1]}` : 'Sleep is about the same all year',
            line: `Average sleep score <b>${fmt(best.sleep, 0)}</b> in ${MONTHS[best.month - 1]} vs <b>${fmt(worst.sleep, 0)}</b> in ${MONTHS[worst.month - 1]}, ${shortDate(s.from)} ${s.from?.slice(0, 4)} to ${shortDate(s.to)} ${s.to?.slice(0, 4)}.`,
            short: gap >= 3 ? `Best ${MONTHS[best.month - 1]} · worst ${MONTHS[worst.month - 1]}, ${fmt(gap, 0)} points apart` : `About the same all year · ${fmt(gap, 0)} points between months`,
        };
    }
    if (t.outcome === 'illness') {
        const r = illness(oura, Number(t.testValue) || 0.5);
        if (r.episodes.length < 3)
            return none(`Only ${r.episodes.length} warm runs so far; needs 3.`);
        const warns = (r.hrChange ?? 0) >= 1 || (r.hrvChange ?? 0) <= -3;
        return {
            tone: warns ? 'clear' : 'none',
            tag: 'From your history',
            title: warns ? 'Your body gives a warning before you get sick' : 'No clear warning before you get sick',
            line: `Over ${r.episodes.length} warm runs, in the 3 nights before: lowest heart rate <b>${signed(r.hrChange, 1)} bpm</b>, HRV <b>${signed(r.hrvChange, 1)} ms</b>, against the 4 weeks before.`,
            short: `${warns ? 'Warning signs' : 'No clear signs'} · HR ${signed(r.hrChange, 1)}, HRV ${signed(r.hrvChange, 1)} before ${r.episodes.length} warm runs`,
        };
    }
    if (t.outcome === 'supplement_markers') {
        const col = t.testSource.replace(/^supp:/, '') || 'Antihistamine';
        const r = supplementMarkers(model.days, model.oura.byDate, col);
        if (!r.since)
            return none(`${col} has never been marked in your sheet.`);
        const found = r.rows.filter((x) => x.read === 'clear' || x.read === 'leaning');
        const dp = (x) => (Math.abs(x.taken ?? 0) >= 20 ? 0 : 1);
        if (!found.length) {
            const few = r.rows.every((x) => x.read === 'few');
            return { tone: few ? 'info' : 'none', tag: 'From your history', title: few ? 'Too few days to tell' : `No clear marker on ${col.toLowerCase()} days`, line: `${r.taken} ${col.toLowerCase()} days vs ${r.not} other days since ${shortDate(r.since)} ${r.since.slice(0, 4)}.`, short: few ? `Too few days · ${r.taken} ${col.toLowerCase()} days` : `No clear marker · ${r.taken} vs ${r.not} days` };
        }
        const top = found[0];
        return {
            tone: top.read === 'clear' ? 'clear' : 'lean',
            tag: 'From your history',
            title: `${col} days show different ${found.map((x) => x.label.toLowerCase()).join(', ')}`,
            line: found.map((x) => `${x.label} <b>${fmt(x.taken, dp(x))}</b> vs <b>${fmt(x.not, dp(x))}</b>`).join('; ') + ` (${r.taken} vs ${r.not} days).`,
            sub: 'Plain averages from your sheet: a marker to watch, not proof of cause.',
            short: `${READ_LABEL[top.read]} · ${lcFirstV(top.label)} ${fmt(top.taken, dp(top))} vs ${fmt(top.not, dp(top))}`,
        };
    }
    return none(t.notes || 'This question has no calculation yet.');
}
const lcFirstV = (s) => s.charAt(0).toLowerCase() + s.slice(1);
export function HistoryView({ t, model }) {
    const oura = model.oura.days;
    if (t.outcome === 'seasonal') {
        const s = seasonal(oura);
        const scored = s.rows.filter((r) => r.sleep != null);
        const best = scored.length ? scored.reduce((a, b) => (b.sleep > a.sleep ? b : a)) : null;
        const worst = scored.length ? scored.reduce((a, b) => (b.sleep < a.sleep ? b : a)) : null;
        return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "small muted", children: ["Average by calendar month, ", shortDate(s.from), " to ", shortDate(s.to), ", from the Oura Daily tab. In New Zealand, June to August is winter."] }), _jsxs("div", { class: "tiles", children: [_jsx(Tile, { label: "Best month for sleep", value: best ? MONTHS[best.month - 1] : '–', sub: best ? `score ${fmt(best.sleep, 0)}` : '' }), _jsx(Tile, { label: "Worst month", value: worst ? MONTHS[worst.month - 1] : '–', sub: worst ? `score ${fmt(worst.sleep, 0)}` : '' })] }), _jsx("div", { class: "card", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Month" }), _jsx("th", { children: "Sleep" }), _jsx("th", { children: "HRV" }), _jsx("th", { children: "Stress min" }), _jsx("th", { class: "opt", children: "Nights" })] }) }), _jsx("tbody", { children: s.rows.map((r) => _jsxs("tr", { children: [_jsx("td", { children: MONTHS[r.month - 1] }), _jsx("td", { children: fmt(r.sleep, 0) }), _jsx("td", { children: fmt(r.hrv, 0) }), _jsx("td", { children: fmt(r.stress, 0) }), _jsx("td", { class: "opt", children: r.nights })] }, r.month)) })] }) }) })] }));
    }
    if (t.outcome === 'illness') {
        const th = Number(t.testValue) || 0.5;
        const r = illness(oura, th);
        return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "small muted", children: ["Nights with skin temperature ", th, " \u00B0C or more above your normal (Oura). For the first night of each run: lowest heart rate and HRV in the 3 nights before, against the 4 weeks before that."] }), _jsxs("div", { class: "tiles", children: [_jsx(Tile, { label: "Warm runs", value: String(r.episodes.length), sub: "since Oura started" }), _jsx(Tile, { label: "Lowest HR, 3 nights before", value: signed(r.hrChange, 1, ' bpm'), sub: "vs the 4 weeks before" }), _jsx(Tile, { label: "HRV, 3 nights before", value: signed(r.hrvChange, 1, ' ms'), sub: "vs the 4 weeks before" })] }), _jsxs("div", { class: "card", children: [_jsx("h2", { children: "Most recent" }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Night" }), _jsx("th", { children: "Temp" }), _jsx("th", { children: "HR before" }), _jsx("th", { children: "HRV before" })] }) }), _jsx("tbody", { children: r.episodes.slice(0, 12).map((e) => _jsxs("tr", { children: [_jsx("td", { children: shortDate(e.date) }), _jsxs("td", { children: ["+", fmt(e.temp, 1)] }), _jsx("td", { children: signed(e.hrChange, 1) }), _jsx("td", { children: signed(e.hrvChange, 1) })] }, e.date)) })] }) })] })] }));
    }
    if (t.outcome === 'supplement_markers') {
        const col = t.testSource.replace(/^supp:/, '') || 'Antihistamine';
        const r = supplementMarkers(model.days, model.oura.byDate, col);
        return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "small muted", children: [col, " days against other days since you first marked it (", shortDate(r.since), "): ", r.taken, " days vs ", r.not, ". Plain averages; a lead to test, not a finding."] }), _jsx("div", { class: "card", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Measure" }), _jsxs("th", { children: [col, " days"] }), _jsx("th", { children: "Other days" }), _jsx("th", { children: "Read" })] }) }), _jsx("tbody", { children: r.rows.map((x) => _jsxs("tr", { children: [_jsx("td", { children: x.label }), _jsx("td", { children: fmt(x.taken, 1) }), _jsx("td", { children: fmt(x.not, 1) }), _jsx("td", { children: READ_LABEL[x.read] })] }, x.label)) })] }) }) })] }));
    }
    return _jsx("div", { class: "card muted", children: t.notes || 'This question has no calculation yet.' });
}
// ---------- answers ----------
/** Renders an answer line, bolding the <b>…</b> parts. Text only: nothing is parsed as HTML. */
export function AnswerText({ text }) {
    const parts = text.split(/<b>(.*?)<\/b>/g);
    return _jsx(_Fragment, { children: parts.map((p, i) => (i % 2 ? _jsx("b", { children: p }, i) : p)) });
}
export function AnswerBanner({ a }) {
    return (_jsxs("div", { class: `answer ${a.tone}`, role: "status", children: [_jsx("div", { class: "tag", children: a.tag }), _jsx("div", { class: "title", children: a.title }), _jsx("div", { class: "line", children: _jsx(AnswerText, { text: a.line }) }), a.sub && _jsx("div", { class: "sub", children: a.sub })] }));
}
const READ_WORD = (e) => (e.verdict === 'better' ? (e.strong ? 'Better' : 'Leaning better') : e.verdict === 'worse' ? (e.strong ? 'Worse' : 'Leaning worse') : !e.hist && e.read === 'few' ? 'Too few' : '–');
/** "Leaning better: HRV +2.1" chips for the list card: up to 3 side effects, surest first. */
export function alsoEffects(rows, max = 3) {
    return rows.filter((e) => !e.main && e.verdict).slice(0, max);
}
const effDp = (e) => {
    const big = [e.test, e.other].some((x) => x != null && Math.abs(x) >= 100);
    return big ? 0 : e.unit === 'kg' ? 2 : 1;
};
export function alsoText(e) {
    const g = e.hist?.gap ?? e.gap;
    return `${e.label.replace(/ (that day|that night|next morning|next day)$/, '')} ${signed(g, effDp(e))}`;
}
export function EffectsTable({ t, model }) {
    const today = todayIso();
    const rows = useMemo(() => otherEffects(t, model.testByDate, today, model.settings.raw), [t, model, today]);
    if (!rows.length)
        return null;
    const near = rows.find((e) => e.main)?.near ?? rows[0].near;
    const next = rows.find((e) => !e.main && e.verdict && e.hist);
    const nextHref = next && t.testRule !== 'on_dates' && !t.testSource.startsWith('days:')
        ? `#/tests/new?${new URLSearchParams({ name: t.name, source: t.testSource, rule: t.testRule, value: t.testValue, outcome: next.id }).toString()}`
        : null;
    return (_jsxs(_Fragment, { children: [_jsxs("div", { class: "card", children: [_jsx("h2", { children: "What else changes on those days" }), _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data effects", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Measure" }), _jsx("th", { class: "num", children: "This test" }), _jsx("th", { class: "num", children: "All your history" }), _jsx("th", { children: "Read" })] }) }), _jsx("tbody", { children: rows.map((e) => (_jsxs("tr", { class: e.main ? 'main' : '', children: [_jsxs("td", { children: [_jsxs("a", { href: helpsHref(e.id), children: [e.label, " \u203A"] }), e.main && _jsx("span", { class: "main-tag", children: "main" })] }), _jsx("td", { class: "num", children: e.gap != null ? signed(e.gap, effDp(e)) : '–' }), _jsx("td", { class: "num", children: e.hist ? _jsxs(_Fragment, { children: [signed(e.hist.gap, effDp(e)), _jsxs("div", { class: "small muted", children: [Math.min(99, Math.round(e.hist.sure * 100)), "% sure"] })] }) : '–' }), _jsx("td", { class: `read ${e.verdict ?? ''}`, children: READ_WORD(e) })] }, e.id))) })] }) }), _jsxs("div", { class: "small muted", children: ["Gaps are days with it minus days without, on every measure the app has. ", _jsx("b", { children: "This test" }), ": the test's own dates", near ? ', plus days without it from just before it started and just after it ended, because the test had too few' : '', " (the same days as the main answer). ", _jsx("b", { children: "All your history" }), ": every earlier period with and without it, pooled with this test the same way as the main answer, with how sure the app is of the direction. Read goes by the history column when there is one: Leaning from 80% sure, Better or Worse from 95%. With this many measures one or two leanings will be chance, so treat them as leads. Tap a measure to see everything that changes it."] })] }), nextHref && next && (_jsxs("div", { class: "card stack", style: { gap: '8px' }, children: [_jsx("h2", { style: { margin: 0 }, children: "Make one the main question" }), _jsxs("div", { class: "small", children: [next.label, " looks worth a proper look. Start a round with it as the main outcome, using the same days."] }), _jsxs("a", { class: "btn", style: { alignSelf: 'flex-start' }, href: nextHref, children: ["Test it on ", lcFirstV(next.label)] })] }))] }));
}
// ---------- charts from the mockups ----------
const EVENT_TONES = ['var(--accent)', 'var(--goal)', 'var(--good)', 'var(--s4, #7a5cc4)', 'var(--bad)', 'var(--muted)'];
/** One line per event: the value each morning after, relative to the event morning. */
export function EventLines({ t, model }) {
    const r = evaluateEvent(t, model.testByDate, todayIso());
    const key = t.outcome === 'ketosis_back' ? 'ketosis' : 'weight';
    const evs = r.events.slice(0, 6).map((e) => {
        const base = model.testByDate.get(e.date)?.f[key];
        const pts = [];
        for (let k = 0; k <= 7; k++) {
            const v = model.testByDate.get(addDays(e.date, k))?.f[key];
            if (typeof v === 'number' && (key === 'ketosis' || typeof base === 'number'))
                pts.push({ k, v: key === 'ketosis' ? v : v - base });
        }
        return { date: e.date, pts };
    }).filter((e) => e.pts.length > 1);
    if (!evs.length)
        return null;
    const W = 340, H = 150, L = 30, B = 20;
    const ys = evs.flatMap((e) => e.pts.map((p) => p.v)).concat(key === 'ketosis' ? [4] : [0]);
    const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
    const x = (k) => L + (k / 7) * (W - L - 8);
    const y = (v) => 8 + (1 - (v - lo) / span) * (H - B - 8);
    const ref = key === 'ketosis' ? 4 : 0;
    return (_jsxs("div", { class: "card", children: [_jsx("h2", { children: key === 'ketosis' ? 'Ketosis after each event' : 'Weight after each event' }), _jsxs("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": `${key} after each event, by days after`, children: [_jsx("line", { x1: L, x2: W - 8, y1: y(ref), y2: y(ref), stroke: "var(--goal)", "stroke-dasharray": "5 4" }), _jsx("text", { x: L - 4, y: y(hi) + 4, "text-anchor": "end", "font-size": "10", fill: "var(--muted)", children: key === 'ketosis' ? fmt(hi, 0) : signed(hi, 1) }), _jsx("text", { x: L - 4, y: y(lo) + 4, "text-anchor": "end", "font-size": "10", fill: "var(--muted)", children: key === 'ketosis' ? fmt(lo, 0) : signed(lo, 1) }), Array.from({ length: 8 }, (_, k) => _jsx("text", { x: x(k), y: H - 4, "text-anchor": "middle", "font-size": "10", fill: "var(--muted)", children: k }, k)), evs.map((e, i) => (_jsxs("g", { children: [_jsx("polyline", { points: e.pts.map((p) => `${x(p.k)},${y(p.v)}`).join(' '), fill: "none", stroke: EVENT_TONES[i], "stroke-width": "2" }), e.pts.map((p) => _jsx("circle", { cx: x(p.k), cy: y(p.v), r: "2.5", fill: EVENT_TONES[i] }, p.k))] }, e.date)))] }), _jsx("div", { class: "legend", children: evs.map((e, i) => _jsxs("span", { children: [_jsx("i", { class: "dot", style: { background: EVENT_TONES[i] } }), shortDate(e.date)] }, e.date)) }), _jsxs("div", { class: "small muted", children: [key === 'ketosis' ? 'Ketosis Level each day after the event; the dashed line is 4.' : 'kg above or below that morning, by mornings after. The dashed line is that morning.', " Latest ", evs.length, " events."] })] }));
}
/** A small line of the alert's 56 days, with a mark where the two windows meet. */
export function Spark({ t, model }) {
    const a = evaluateAlert(t, model.testByDate, todayIso());
    const pts = a.series.map((s, i) => ({ i, v: s.value })).filter((p) => p.v != null);
    if (pts.length < 4)
        return null;
    const W = 120, H = 32;
    const lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v)), span = hi - lo || 1;
    // A 7-point running average keeps daily noise from hiding the trend.
    const sm = pts.map((p, j) => ({ i: p.i, v: pts.slice(Math.max(0, j - 6), j + 1).reduce((s, q) => s + q.v, 0) / Math.min(j + 1, 7) }));
    return (_jsxs("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true", style: { flex: 'none' }, children: [_jsx("line", { x1: W / 2, x2: W / 2, y1: "0", y2: H, stroke: "var(--grid)" }), _jsx("polyline", { points: sm.map((p) => `${(p.i / 55) * W},${2 + (1 - (p.v - lo) / span) * (H - 4)}`).join(' '), fill: "none", stroke: a.state === 'rising' ? 'var(--bad)' : 'var(--accent)', "stroke-width": "2" })] }));
}
