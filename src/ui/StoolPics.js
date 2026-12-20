import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
// Simple drawings of the seven Bristol stool types, drawn for this app (not
// copied from any chart). viewBox 0 0 64 36; colour from --stool / --stool-light.
const C = 'var(--stool)';
const L = 'var(--stool-light)';
const SHAPES = {
    1: _jsxs("g", { fill: C, children: [_jsx("circle", { cx: "11", cy: "21", r: "5" }), _jsx("circle", { cx: "24", cy: "12", r: "5.5" }), _jsx("circle", { cx: "25", cy: "27", r: "4.5" }), _jsx("circle", { cx: "39", cy: "19", r: "5" }), _jsx("circle", { cx: "52", cy: "11", r: "4.5" }), _jsx("circle", { cx: "53", cy: "26", r: "4" })] }),
    2: _jsxs("g", { fill: C, children: [_jsx("circle", { cx: "13", cy: "19", r: "7.5" }), _jsx("circle", { cx: "23", cy: "16", r: "8" }), _jsx("circle", { cx: "33", cy: "20", r: "8" }), _jsx("circle", { cx: "43", cy: "16", r: "8" }), _jsx("circle", { cx: "52", cy: "19", r: "7" })] }),
    3: _jsxs("g", { children: [_jsx("rect", { x: "5", y: "10", width: "54", height: "16", rx: "8", fill: C }), _jsx("path", { d: "M17 10l2.5 5M28 10l-1.5 4.5M39 10l2 5M50 11l-2 4M22 26l1.5-4M34 26l-1-3.5M45 26l1.5-4", stroke: "var(--card)", "stroke-width": "1.6", "stroke-linecap": "round", fill: "none" })] }),
    4: _jsx("path", { d: "M9 23C20 9 34 29 55 13", stroke: C, "stroke-width": "12", "stroke-linecap": "round", fill: "none" }),
    5: _jsxs("g", { fill: C, children: [_jsx("ellipse", { cx: "14", cy: "21", rx: "9", ry: "7" }), _jsx("ellipse", { cx: "32", cy: "15", rx: "8.5", ry: "6.5" }), _jsx("ellipse", { cx: "50", cy: "22", rx: "8.5", ry: "6.5" })] }),
    6: _jsxs("g", { fill: C, children: [_jsx("path", { d: "M7 29Q9 21 15 23Q16 15 23 18Q26 10 33 15Q39 9 43 17Q50 14 51 21Q58 21 57 29Z" }), _jsx("circle", { cx: "11", cy: "16", r: "1.8" }), _jsx("circle", { cx: "55", cy: "15", r: "1.6" }), _jsx("circle", { cx: "27", cy: "9", r: "1.4" })] }),
    7: _jsxs("g", { fill: L, children: [_jsx("path", { d: "M6 27Q12 22 20 25Q28 21 36 25Q46 21 58 26Q60 31 50 31L14 31Q4 31 6 27Z" }), _jsx("path", { d: "M24 9q3 4 0 6q-3-2 0-6Z M42 12q3 4 0 6q-3-2 0-6Z" })] }),
};
export const STOOL_TYPES = {
    1: { name: 'Hard lumps', desc: 'Separate hard lumps, like nuts. Hard to pass.', group: 'hard' },
    2: { name: 'Lumpy sausage', desc: 'Sausage shaped but lumpy.', group: 'hard' },
    3: { name: 'Cracked sausage', desc: 'Sausage shaped with cracks on the surface.', group: 'normal' },
    4: { name: 'Smooth sausage', desc: 'Smooth and soft, like a sausage or snake. The ideal.', group: 'normal' },
    5: { name: 'Soft blobs', desc: 'Soft blobs with clear-cut edges. Passed easily.', group: 'loose' },
    6: { name: 'Mushy', desc: 'Fluffy, mushy pieces with ragged edges.', group: 'loose' },
    7: { name: 'Watery', desc: 'Watery, no solid pieces. Entirely liquid.', group: 'loose' },
};
export function StoolPic({ type, width = 56 }) {
    const shape = SHAPES[type];
    if (!shape)
        return null;
    return _jsx("svg", { width: width, height: Math.round((width * 36) / 64), viewBox: "0 0 64 36", "aria-hidden": "true", children: shape });
}
