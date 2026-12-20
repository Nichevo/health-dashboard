import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useState } from 'preact/hooks';
import { daysBetween } from '../data/dates';
export const NEW_THINGS = [
    {
        id: 'reviews',
        date: '2026-12-16',
        title: 'Reviews: week, month, quarter and year',
        text: 'All your reviews now live on one Reviews page, so Today stays short: the weekly summary and Sunday review, plus month, quarter and year reviews with month-by-month bars, goals, new findings and life events. Each longer review takes one optional "one thing for next ..." note, saved to the Reviews tab. Today keeps one Reviews line that says when a review is ready.',
        href: '#/reviews/month',
        link: 'Open Reviews',
    },
    {
        id: 'explore',
        date: '2026-11-30',
        title: 'Explore: compare any two',
        text: 'Pick any two measures, like steps and the next night\'s sleep score, and see them over time and as a scatter, with a plain sentence on how closely they move together. The Explore button sits at the top of Insights.',
        href: '#/explore',
        link: 'Open Explore',
    },
    {
        id: 'slow-changes',
        date: '2026-11-30',
        title: 'Slow changes',
        text: 'Insights now spots lasting steps up or down in HRV, heart rate, sleep, readiness and steps, good and bad, and says which week each started. The start is marked on the Heart and Sleep charts.',
        href: '#/insights',
        link: 'See Insights',
    },
    {
        id: 'day-why',
        date: '2026-11-30',
        title: 'Why was this day like this?',
        text: 'When sleep, HRV, heart rate or readiness is outside your usual, the one-day view now lists what you did the day before that your findings say moves it, how much each usually does, and how much is left unexplained.',
        href: '#/day',
        link: 'Open today',
    },
    {
        id: 'pins',
        date: '2026-11-30',
        title: 'Notes on charts',
        text: 'Daily charts on Weight, Sleep, Heart, Blood pressure and How you feel now mark the days you wrote a check-in note, tagged the day, or started or stopped a supplement. Tap the day to read it; tap a kind under the chart to hide it.',
        href: '#/trends/weight',
        link: 'See weight',
    },
    {
        id: 'sleep-debt',
        date: '2026-11-30',
        title: 'Sleep debt',
        text: "Sleep now keeps a running sleep debt over the last 14 nights, against a need taken from your own best-rested weeks. When it's 3 hours or more, your daily plan says so.",
        href: '#/trends/sleep',
        link: 'See sleep debt',
    },
    {
        id: 'weight-trend',
        date: '2026-11-30',
        title: 'Trend weight and real pace',
        text: 'Weight now has a smooth trend line through your weigh-ins, the pace it has really kept over 5 weeks, when that pace reaches your goal (with a likely range), and your daily energy use worked out from calories logged.',
        href: '#/trends/weight',
        link: 'See weight',
    },
    {
        id: 'normal-band',
        date: '2026-11-30',
        title: 'Your usual range on charts',
        text: "Sleep score, overnight HRV and lowest heart rate now shade the range that's normal for you, and ring nights outside it. The Sleep tile says if last night was usual.",
        href: '#/trends/heart',
        link: 'See heart, night by night',
    },
    {
        id: 'one-day',
        date: '2026-11-30',
        title: 'One day, everything',
        text: 'Any day on one page: sleep, eating, drinks, supplements, walks and check-ins on a 24-hour strip, then that day\'s numbers. Open it from the Day button at the top of Insights, "See the whole day" on Today or in Track, or "Open this day" under a chart. "Pick a day" jumps to any date.',
        href: '#/day',
        link: 'Open today',
    },
    {
        id: 'calendar',
        date: '2026-11-30',
        title: 'Calendar view',
        text: 'Sleep score, night-by-night heart, walking and fasting cards have a Chart / Calendar switch: a square per day, coloured against your usual or your target. Tap a square to open that day.',
        href: '#/trends/sleep',
        link: 'See the sleep calendar',
    },
    {
        id: 'timing',
        date: '2026-11-30',
        title: 'Sleep and eating timing',
        text: 'Weeks of nights and eating windows stacked noon to noon, so drift and late nights stand out, with how regular your sleep is and how much it shifts at weekends. On the Sleep and Fasting pages.',
        href: '#/trends/sleep',
        link: 'See your timing',
    },
    {
        id: 'evidence',
        date: '2026-11-30',
        title: 'The days behind a finding',
        text: 'Open any finding and tap "Show the days": every day of the last year as a dot, with and without the habit, and whether the effect shows the same day or a few days later.',
        href: '#/tests',
        link: 'Open your findings',
    },
    {
        id: 'glucose-curves',
        date: '2026-11-30',
        title: 'Glucose from your 5-minute readings',
        text: 'Your typical day (all sensor days folded onto one, overnight included), time in range, how steady it is, an estimated HbA1c, and the rise after each time you broke a fast.',
        href: '#/trends/glucose',
        link: 'See glucose',
    },
];
const SHOW_DAYS = 21;
const KEY = 'hd.seenNew';
function loadSeen() {
    try {
        return JSON.parse(localStorage.getItem(KEY) ?? '[]');
    }
    catch {
        return [];
    }
}
function saveSeen(ids) {
    try {
        localStorage.setItem(KEY, JSON.stringify(ids));
    }
    catch { /* storage off: shows again next time */ }
}
export function unseenNew(today, seen = loadSeen()) {
    return NEW_THINGS.filter((n) => !seen.includes(n.id) && n.date <= today && daysBetween(n.date, today) < SHOW_DAYS);
}
export function WhatsNewCard({ today }) {
    const [seen, setSeen] = useState(loadSeen);
    const items = unseenNew(today, seen);
    if (!items.length)
        return null;
    const mark = (ids) => {
        const next = [...new Set([...seen, ...ids])];
        saveSeen(next);
        setSeen(next);
    };
    return (_jsxs("div", { class: "card new-card", children: [_jsxs("div", { class: "between", children: [_jsx("b", { children: "New in the app" }), _jsx("button", { class: "btn small-btn", onClick: () => mark(items.map((i) => i.id)), children: "Got it" })] }), items.map((n) => (_jsxs("a", { class: "new-row", href: n.href, onClick: () => mark([n.id]), children: [_jsx("div", { style: { fontWeight: 600 }, children: n.title }), _jsx("div", { class: "small muted", children: n.text }), _jsxs("div", { class: "small", style: { fontWeight: 600, marginTop: '2px' }, children: [n.link, " \u203A"] })] }, n.id)))] }));
}
