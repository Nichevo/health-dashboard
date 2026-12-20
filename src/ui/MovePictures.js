import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useMemo } from 'preact/hooks';
import { picturesFor, poseMarkup } from './movePictures';
let uid = 0;
/** Start and finish (or hold and avoid) pictures for a move. */
export function MovePictures({ k, name }) {
    const pics = picturesFor(k);
    const ids = useMemo(() => [`mp${++uid}`, `mp${++uid}`], []);
    if (!pics)
        return null;
    const [a, b] = pics;
    const labels = b.avoid ? ['Hold', `Avoid: ${b.avoid.toLowerCase()}`] : ['1 · Start', '2 · Finish'];
    return (_jsx("div", { class: "move-pics", children: [a, b].map((p, i) => (_jsxs("figure", { class: `move-pic${b.avoid && i === 1 ? ' avoid' : ''}`, children: [_jsx("svg", { viewBox: "0 -18 200 142", role: "img", "aria-label": `${name}: ${labels[i]}`, dangerouslySetInnerHTML: { __html: poseMarkup(p, ids[i]) } }), _jsx("figcaption", { children: labels[i] })] }, i))) }));
}
/** A small finish-position picture for lists. */
export function MoveThumb({ k }) {
    const pics = picturesFor(k);
    const id = useMemo(() => `mt${++uid}`, []);
    if (!pics)
        return _jsx("span", { class: "move-thumb" });
    const p = pics[1].avoid ? pics[0] : pics[1];
    return _jsx("svg", { class: "move-thumb", viewBox: "0 -18 200 142", "aria-hidden": "true", dangerouslySetInnerHTML: { __html: poseMarkup(p, id) } });
}
