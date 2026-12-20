import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { CUTOFF_OUTCOMES, bandsFor, bestCutoff, cutoffReads, gapNights, usualBed } from '../../calc/cutoffSleep';
import { amountText, pct, sizeText } from '../../calc/effect';
import { fromEvening } from '../../calc/food';
import { Card } from './common';
import { BarList } from './foodCommon';
const hoursText = (h) => (Number.isInteger(h) ? `${h} h` : `${Math.floor(h)} h ${Math.round((h % 1) * 60)} min`);
/** Hours from last bite to bed, against how that night went (last 12 months). */
export function CutoffSleepCard() {
    const { model } = useApp();
    const [id, setId] = useState('deep');
    if (!model)
        return null;
    const ns = gapNights(model.nights, model.oura.byDate, model.fasts, model.byDate, addDays(todayIso(), -365), model.leftOut);
    if (ns.length < 20)
        return null;
    const oc = CUTOFF_OUTCOMES.find((o) => o.id === id);
    const bands = bandsFor(ns, oc).filter((b) => b.nights > 0);
    const best = bestCutoff(cutoffReads(ns, oc, model.settings.raw));
    const bed = usualBed(ns);
    const sure = best ? best.size.sure : 0;
    const unit = oc.unit === 'pts' ? '' : oc.unit;
    return (_jsxs(Card, { title: "Last meal before bed", note: `Hours from your last bite (Fasts tab, or Last meal in Log) to getting into bed (Oura), last 12 months: ${ns.length} nights. Sick and travel days left out.`, children: [_jsx("div", { class: "seg wide", role: "group", "aria-label": "Measure", children: CUTOFF_OUTCOMES.map((o) => _jsx("button", { "aria-pressed": o.id === id ? 'true' : 'false', onClick: () => setId(o.id), children: o.label }, o.id)) }), best && sure >= 0.8 ? (_jsxs("div", { class: "banner", style: { marginTop: 10 }, children: [_jsxs("b", { children: ["Stop eating ", hoursText(best.hours), " or more before bed."] }), " ", oc.label, " ", sizeText(best.diff, unit), " on those nights (", best.on, " nights against ", best.off, "). ", pct(sure), " sure it ", oc.lowerBetter ? 'lowers it' : 'helps', " at all, ", pct(best.size.pNotice), " sure it's at least the ", amountText(best.size.notice, unit), " you'd notice.", bed != null && _jsxs(_Fragment, { children: [" With your usual bedtime of ", fromEvening(bed), ", the kitchen closes at ", _jsx("b", { children: fromEvening(bed - best.hours * 60) }), "."] })] })) : (_jsxs("div", { class: "banner", style: { marginTop: 10 }, children: ["No clear best cut-off for ", oc.label.toLowerCase(), " yet: the gap before bed doesn't change it by much you'd notice."] })), _jsx(BarList, { unit: unit ? ` ${unit}` : '', rows: bands.map((b) => ({ name: `${b.label} (${b.nights})`, value: b.value ?? 0, alt: best ? GAP_LO(b.label) < best.hours : true })) }), _jsxs("div", { class: "small muted", style: { marginTop: 6 }, children: ["Average ", oc.label.toLowerCase(), " by gap before bed, nights in brackets.", oc.lowerBetter ? ' Lower is better here.' : ''] })] }));
}
const GAP_LO = (label) => (label.startsWith('Under') ? 0 : Number(label.match(/\d+/)?.[0] ?? 0));
