import { jsx as _jsx } from "preact/jsx-runtime";
import { IMPORTANCE_LABEL } from '../calc/importance';
/** Three bars: all filled for high, two for medium, one for low. */
export function ImpBars({ level, warn }) {
    const n = level === 'high' ? 3 : level === 'medium' ? 2 : 1;
    return (_jsx("span", { class: `imp-bars${warn ? ' warn' : ''}`, role: "img", "aria-label": `${IMPORTANCE_LABEL[level]} importance`, children: [0, 1, 2].map((i) => _jsx("i", { class: i < n ? 'on' : '' }, i)) }));
}
