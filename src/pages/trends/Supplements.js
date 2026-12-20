import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { bedtimeSleep, suppHeadline, supplements } from '../../calc/food';
import { Tile } from '../../ui/Tile';
import { shortDate, signed } from '../../ui/format';
import { Card } from './common';
import { pct } from './foodCommon';
const PER_WEEK = { daily: 7, 'every 3': 7 / 3, monthly: 0.5 };
export function SupplementsTopic() {
    const { model } = useApp();
    if (!model)
        return _jsx("div", { class: "card muted", children: "Your sheet hasn't loaded yet." });
    const s = model.settings;
    const columns = model.cols.supplements.map((c) => c.name);
    if (!columns.length)
        return _jsxs("div", { class: "card muted", children: ["No supplement columns found. The app looks for columns under the \"", s.supplementGroup, "\" label in row 1 of the Tracking tab."] });
    const today = todayIso();
    const { end, rows, weekStarts } = supplements(model.days, columns, model.food.plan);
    if (!end)
        return _jsx("div", { class: "card muted", children: "No supplements marked yet." });
    const head = suppHeadline(rows, model.days, end);
    const bed = bedtimeSleep(rows, model.days, model.oura.byDate, addDays(today, -180));
    const shown = rows.filter((r) => r.plan || r.taken90 > 0);
    const level = (r, n) => {
        if (!n)
            return '';
        const want = PER_WEEK[r.plan?.frequency.trim().toLowerCase() ?? ''] ?? 1;
        const f = n / want;
        return f >= 0.9 ? 'l4' : f >= 0.6 ? 'l3' : f >= 0.3 ? 'l2' : 'l1';
    };
    return (_jsxs(_Fragment, { children: [_jsxs("a", { class: "banner between", href: "#/supplements", style: { color: 'inherit' }, children: [_jsxs("span", { children: [_jsx("b", { children: "My supplements:" }), " what you take, usual amounts, and what each one does."] }), _jsx("span", { "aria-hidden": "true", children: "\u203A" })] }), _jsxs("div", { class: "tiles wide", children: [_jsx(Tile, { label: "Daily items, last 30 days", value: pct(head.daily), sub: "of planned doses", subClass: head.daily != null && head.daily >= 0.8 ? 'good' : '' }), _jsx(Tile, { label: "Every-3-day items", value: pct(head.every3), sub: "of planned doses" }), _jsx(Tile, { label: "Days with any", value: `${head.any30} of 30`, sub: `latest ${shortDate(end)}` }), _jsx(Tile, { label: "Not on plan", value: `${head.notOnPlan.length}`, sub: head.notOnPlan.join(', ') || 'Everything taken is on the plan' })] }), !model.food.plan.length && _jsxs("div", { class: "card muted", children: ["No plan found on the ", s.tabs.plan, " tab (a table with a \"Supplement\" column), so targets can't be shown."] }), _jsx(Card, { title: "Week by week, against the plan", note: `Last 10 weeks to ${shortDate(end)}. Darker is closer to plan (7 a week for Daily, about 2 for Every 3, about 1 every 2 weeks for Monthly). Numbers are days taken.`, children: _jsx("div", { class: "table-wrap", children: _jsxs("div", { class: "heat supp", role: "table", "aria-label": "Supplements taken each week", children: [_jsx("span", {}), weekStarts.map((w) => _jsx("span", { class: "h", children: shortDate(w).split(' ')[0] }, w)), shown.map((r) => [
                                _jsx("span", { class: "name", title: r.name, children: r.name }, r.name),
                                ...r.weeks.map((n, i) => _jsx("span", { children: _jsx("span", { class: `c ${level(r, n)}`, children: n || '' }) }, `${r.name}${i}`)),
                            ])] }) }) }), _jsx(Card, { title: "Each supplement vs the plan", note: "Windows end on the latest day with anything marked. Days with nothing marked count as not taken, so trips pull the numbers down.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Item" }), _jsx("th", { class: "opt", children: "Plan" }), _jsx("th", { class: "opt", children: "Timing" }), _jsx("th", { class: "num", children: "30 d" }), _jsx("th", { class: "num", children: "90 d" }), _jsx("th", { class: "num", children: "Planned 90" }), _jsx("th", { class: "num", children: "%" }), _jsx("th", { class: "opt", children: "Last" }), _jsx("th", { class: "opt", children: "Main benefit" })] }) }), _jsx("tbody", { children: shown.map((r) => (_jsxs("tr", { children: [_jsx("td", { children: r.name }), _jsx("td", { class: "opt", children: r.plan?.frequency ?? _jsx("span", { class: "muted", children: "Not on plan" }) }), _jsx("td", { class: "opt muted", children: r.plan?.timing ?? '' }), _jsx("td", { class: "num", children: r.taken30 }), _jsx("td", { class: "num", children: r.taken90 }), _jsx("td", { class: "num", children: r.planned90 ?? '–' }), _jsx("td", { class: `num ${r.pct90 != null && r.pct90 < 0.5 ? 'bad' : ''}`, children: pct(r.pct90) }), _jsx("td", { class: "opt", children: r.last ? shortDate(r.last) : '–' }), _jsx("td", { class: "opt muted small", children: r.plan?.benefit ?? '' })] }, r.name))) })] }) }) }), bed.length > 0 && (_jsx(Card, { title: "Bedtime supplements and that night's sleep", note: "Last 6 months. Nights taken against other nights with anything marked; shows once both sides have 3+ nights.", children: _jsx("div", { class: "table-wrap", children: _jsxs("table", { class: "data", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Taken at bed" }), _jsx("th", { class: "num", children: "Sleep score" }), _jsx("th", { class: "num", children: "Awake (min)" }), _jsx("th", { class: "num", children: "Nights" })] }) }), _jsx("tbody", { children: bed.map((b) => _jsxs("tr", { children: [_jsx("td", { children: b.name }), _jsx("td", { class: `num ${b.sleep == null ? '' : b.sleep > 0 ? 'good' : b.sleep < 0 ? 'bad' : ''}`, children: signed(b.sleep, 1) }), _jsx("td", { class: `num ${b.awake == null ? '' : b.awake < 0 ? 'good' : b.awake > 0 ? 'bad' : ''}`, children: signed(b.awake, 0) }), _jsxs("td", { class: "num", children: [b.nights[0], " vs ", b.nights[1]] })] }, b.name)) })] }) }) })), _jsx("p", { class: "small muted", style: { margin: 0 }, children: "To check one properly, start a test on the Tests tab with the supplement as the test day and sleep as the outcome." })] }));
}
