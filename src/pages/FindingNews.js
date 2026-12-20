import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useApp } from '../state';
import { findingHref } from './Findings';
import { findingNews } from './useFindings';
/** Findings that became Worth acting on or Faded this week, on Today. */
export function FindingNews() {
    const { model } = useApp();
    if (!model)
        return null;
    const news = findingNews(model);
    if (!news.length)
        return null;
    return (_jsxs("div", { class: "card stack", style: { gap: '8px' }, children: [_jsx("div", { class: "section-label", children: "New findings" }), news.map((r) => (_jsxs("a", { class: "between", href: findingHref(r.key), style: { color: 'inherit', gap: '10px' }, children: [_jsx("span", { children: r.name }), _jsx("span", { class: `status-pill ${r.group === 'confirmed' ? 'strong' : ''}`, children: r.group === 'confirmed' ? 'Worth acting on' : 'Faded' })] }, r.key)))] }));
}
