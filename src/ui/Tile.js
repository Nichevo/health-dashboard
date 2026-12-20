import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { WHERE_LABEL } from '../calc/normal';
export function Tile({ label, value, sub, subClass, chip }) {
    return (_jsxs("div", { class: "tile", children: [_jsx("div", { class: "label", children: label }), _jsxs("div", { class: "value", children: [value, chip] }), sub != null && _jsx("div", { class: `sub ${subClass ?? ''}`, children: sub })] }));
}
/** "Usual / Low for you / High for you" against your normal range; green or orange when one way is better. */
export function WhereChip({ where, better, lo, hi, format = (n) => n.toFixed(0) }) {
    const tone = where === 'usual' || !better ? '' : where === better ? ' good' : ' bad';
    const title = lo != null && hi != null ? `Your usual range: ${format(lo)}–${format(hi)}` : undefined;
    return _jsx("span", { class: `where-chip${tone}`, title: title, children: WHERE_LABEL[where] });
}
