import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "preact/jsx-runtime";
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { doneCount, suppNow, todayTodo } from '../calc/today';
import { RightNow } from '../pages/TodayParts';
import { findingNews } from '../pages/useFindings';
import { unseenNew } from '../pages/WhatsNew';
import { IconExercise, IconInsights, IconPill, IconSettings, IconToday, IconTrack } from './icons';
// Bottom tabs on phones; an icon rail on mid-size screens; a labelled side
// menu with counts and a "Right now" block on wide screens. Five tabs:
// Track holds the fast and the day log, Insights holds Trends and Tests.
const items = [
    { href: '#/today', label: 'Today', Icon: IconToday, match: ['today'] },
    { href: '#/track', label: 'Track', Icon: IconTrack, match: ['track', 'log', 'fast'] },
    { href: '#/supplements', label: 'Supplements', short: 'Supps', Icon: IconPill, match: ['supplements'] },
    { href: '#/exercise', label: 'Exercise', Icon: IconExercise, match: ['exercise'] },
    { href: '#/insights', label: 'Insights', Icon: IconInsights, match: ['insights', 'trends', 'tests', 'day', 'explore', 'reviews'] },
];
function useBadges() {
    const { model } = useApp();
    if (!model)
        return {};
    const today = todayIso();
    const hour = new Date().getHours();
    const out = {};
    const { done, total } = doneCount(todayTodo(model, today, hour));
    if (total > done)
        out.today = `${total - done} left`;
    const sn = suppNow(model, today, hour);
    if (sn && sn.view.due)
        out.supplements = `${sn.view.done} of ${sn.view.due}`;
    const news = findingNews(model, today).length + unseenNew(today).length;
    if (news)
        out.insights = `${news} new`;
    return out;
}
export function Nav({ route }) {
    const section = route.split('/')[0];
    const badges = useBadges();
    return (_jsxs("nav", { class: "nav", "aria-label": "Main", children: [items.map(({ href, label, short, Icon, match }) => (_jsxs("a", { href: href, "aria-current": match.includes(section) ? 'page' : undefined, children: [_jsx(Icon, {}), _jsx("span", { class: "nav-label", children: short ? _jsxs(_Fragment, { children: [_jsx("span", { class: "label-short", children: short }), _jsx("span", { class: "label-long", children: label })] }) : label }), badges[match[0]] && _jsx("span", { class: "nav-badge", children: badges[match[0]] })] }, href))), _jsx("div", { class: "nav-now", children: _jsx(RightNow, {}) }), _jsxs("a", { class: "settings-link", href: "#/setup", "aria-current": section === 'setup' ? 'page' : undefined, children: [_jsx(IconSettings, {}), _jsx("span", { class: "nav-label", children: "Settings" })] })] }));
}
