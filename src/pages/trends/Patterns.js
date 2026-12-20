import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../../state';
import { todayIso } from '../../data/dates';
import { MEASURES, pattern, standouts } from '../../calc/patterns';
import { Card } from './common';
// Weekdays and seasons: which days and times of year run better or worse for
// each measure, against your own usual.
const fmtDiff = (n, digits, unit) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-NZ', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${unit ? ` ${unit}` : ''}`;
const DAY_NAME = { Mon: 'Mondays', Tue: 'Tuesdays', Wed: 'Wednesdays', Thu: 'Thursdays', Fri: 'Fridays', Sat: 'Saturdays', Sun: 'Sundays' };
function Bars({ p, bars }) {
    const max = Math.max(p.notice * 2, ...bars.map((b) => Math.abs(b.diff ?? 0)));
    return (_jsx("div", { class: "pat-bars", children: bars.map((b) => {
            const w = b.diff == null ? 0 : (Math.abs(b.diff) / max) * 50;
            const real = b.diff != null && b.sure >= 0.9 && Math.abs(b.diff) >= p.notice;
            const good = b.diff != null && (b.diff > 0) === (p.measure.better === 'higher');
            return (_jsxs("div", { class: "pat-row", children: [_jsx("span", { children: b.label }), _jsxs("span", { class: "pat-track", "aria-hidden": "true", children: [_jsx("span", { class: "pat-mid" }), b.diff != null && _jsx("span", { class: `pat-fill ${real ? (good ? 'good' : 'bad') : 'flat'}`, style: { left: b.diff >= 0 ? '50%' : `${50 - w}%`, width: `${w}%` } })] }), _jsx("span", { class: "pat-val", children: b.diff == null ? '–' : fmtDiff(b.diff, p.measure.digits, p.measure.unit) })] }, b.label));
        }) }));
}
export function PatternsTopic() {
    const { model } = useApp();
    const today = todayIso();
    const [id, setId] = useState('sleep_score_night');
    const all = useMemo(() => (model ? MEASURES.map((m) => pattern(model.testByDate, m, today, model.settings.hemisphere, model.settings.raw)) : []), [model, today]);
    if (!model)
        return null;
    const shown = all.filter((p) => p.weekdays.some((b) => b.n >= 8) || p.seasons.some((b) => b.n));
    const p = shown.find((x) => x.measure.id === id) ?? shown[0];
    const top = standouts(shown).slice(0, 8);
    const hemi = model.settings.hemisphere === 'south' ? 'Southern hemisphere: summer is December to February.' : 'Northern hemisphere: summer is June to August.';
    return (_jsxs("div", { class: "stack", children: [_jsx(Card, { title: "What stands out", note: "Only differences at least the smallest change you'd notice and 90%+ sure. Days marked as left out of tests (sick, travel\u2026) aren't counted.", children: top.length ? (_jsx("ul", { class: "plain week-lines", children: top.map((s) => (_jsxs("li", { children: [_jsxs("span", { style: { flex: 1 }, children: [s.what === 'weekday' ? DAY_NAME[s.bar.label] : s.bar.label, ": ", s.measure.label.toLowerCase(), " ", fmtDiff(s.bar.diff, s.measure.digits, s.measure.unit), " vs usual"] }), _jsx("b", { class: s.good ? 'good' : 'warn-ink', children: s.good ? 'better' : 'worse' })] }, `${s.measure.id}:${s.bar.label}`))) })) : _jsx("div", { class: "muted", children: "Nothing clear yet. More weeks of data, or a check-in most mornings, will fill this in." }) }), p && (_jsxs(Card, { title: "By weekday and season", note: _jsxs(_Fragment, { children: ["Weekdays: each day against the rest of its own week. Seasons: against the rest of the same year, then the years compared (", p.years, " year", p.years === 1 ? '' : 's', " with data). Green or red means big enough to notice and 90%+ sure; grey could be luck. ", hemi] }), children: [_jsxs("label", { class: "field", style: { marginBottom: '8px' }, children: ["Measure", _jsx("select", { value: p.measure.id, onChange: (e) => setId(e.target.value), children: shown.map((x) => _jsx("option", { value: x.measure.id, children: x.measure.label }, x.measure.id)) })] }), _jsxs("div", { class: "small muted", style: { marginBottom: '6px' }, children: ["Your usual: ", p.usual == null ? '–' : p.usual.toLocaleString('en-NZ', { maximumFractionDigits: p.measure.digits }), p.measure.unit ? ` ${p.measure.unit}` : '', " \u00B7 ", p.measure.better === 'higher' ? 'higher' : 'lower', " is better"] }), _jsx("div", { class: "section-label", children: "Day of the week" }), _jsx(Bars, { p: p, bars: p.weekdays }), _jsx("div", { class: "section-label", style: { marginTop: '12px' }, children: "Season" }), _jsx(Bars, { p: p, bars: p.seasons })] }))] }));
}
