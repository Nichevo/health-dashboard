import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "preact/jsx-runtime";
import { SeriesChart, Legend } from '../../ui/SeriesChart';
import { DAILY_NORMAL, WEEKLY_NORMAL, normalBand, weeklyMeans } from '../../calc/normal';
import { normalNote, xDate } from './common';
/**
 * One body signal over time with its "your normal" band: each day on short
 * ranges, weekly averages (weeks with 4+ days) on longer ones. `history` is
 * every daily value, so the band is right from the first day shown.
 */
export function NormalChart({ label, name, history, from, daily, per, better, unit, tone = 's1', format = (n) => n.toFixed(0), bands, pins, marks, height = 180 }) {
    const hist = daily ? history : weeklyMeans(history);
    const points = hist.filter((p) => p.x >= from);
    const band = normalBand(hist, daily ? DAILY_NORMAL : WEEKLY_NORMAL, points.map((p) => p.x));
    return (_jsxs(_Fragment, { children: [_jsx(SeriesChart, { label: label, series: [{ name, tone, kind: 'line', points, gap: daily ? 2 : 14, withDots: daily }], normal: { of: name, band, better }, bands: bands, xFormat: xDate, xDates: true, yFormat: format, unit: unit, height: height, dayLink: daily, pins: daily ? pins : undefined, xLines: marks?.filter((m) => m.x >= from) }), _jsx(Legend, { items: [{ name: daily ? `Each ${per}` : 'Weekly average', tone, kind: daily ? 'line' : 'line' }, { name: 'Your usual range', tone, kind: 'normal' }] }), _jsx("div", { class: "small muted", style: { marginTop: '6px' }, children: normalNote(daily ? per : 'week') })] }));
}
