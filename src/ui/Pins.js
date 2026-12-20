import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { PIN_LABEL } from '../calc/pins';
// Pin marks along the bottom of a chart, a key that hides or shows each kind
// (remembered on this device), and the pins for the day being read.
const KEY = 'hd.pins.hidden';
const KINDS = ['note', 'tag', 'supp'];
function loadHidden() {
    try {
        return JSON.parse(localStorage.getItem(KEY) ?? '[]');
    }
    catch {
        return [];
    }
}
export function usePinFilter(pins) {
    const [hidden, setHidden] = useState(loadHidden);
    const toggle = (k) => {
        const next = hidden.includes(k) ? hidden.filter((h) => h !== k) : [...hidden, k];
        setHidden(next);
        try {
            localStorage.setItem(KEY, JSON.stringify(next));
        }
        catch { /* fine: lasts for this visit */ }
    };
    return { shown: pins.filter((p) => !hidden.includes(p.kind)), hidden, toggle };
}
const Shape = ({ kind, x, y }) => kind === 'note' ? _jsx("path", { class: "pin note", d: `M${x - 3.5},${y + 3}L${x},${y - 3.5}L${x + 3.5},${y + 3}Z` })
    : kind === 'tag' ? _jsx("circle", { class: "pin tag", cx: x, cy: y, r: 3 })
        : _jsx("path", { class: "pin supp", d: `M${x},${y - 4}L${x + 3.5},${y}L${x},${y + 4}L${x - 3.5},${y}Z` });
/** Marks for pins inside the chart's x range, stacked by kind just above the axis. */
export function PinMarks({ pins, x0, x1, sx, bottom }) {
    const seen = new Set();
    return (_jsx("g", { class: "pins", children: pins.map((p) => {
            if (p.x < x0 - 0.5 || p.x > x1 + 0.5)
                return null;
            const k = `${p.x}${p.kind}`;
            if (seen.has(k))
                return null;
            seen.add(k);
            const y = bottom - 5 - KINDS.indexOf(p.kind) * 8;
            return _jsx(Shape, { kind: p.kind, x: sx(p.x), y: y }, k);
        }) }));
}
export function PinKey({ pins, hidden, toggle }) {
    const kinds = KINDS.filter((k) => pins.some((p) => p.kind === k));
    if (!kinds.length)
        return null;
    return (_jsx("div", { class: "legend pin-key", children: kinds.map((k) => (_jsxs("button", { class: `pin-toggle${hidden.includes(k) ? ' off' : ''}`, "aria-pressed": hidden.includes(k) ? 'false' : 'true', onClick: () => toggle(k), children: [_jsx("svg", { width: "10", height: "10", viewBox: "-5 -5 10 10", "aria-hidden": "true", children: _jsx(Shape, { kind: k, x: 0, y: 0 }) }), PIN_LABEL[k]] }, k))) }));
}
