import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { cachedEntries, fetchEntries } from '../../data/store';
import { shortDate } from '../../ui/format';
/** "Since your latest restart", or the last 90 days when no restart is set. */
export function recentPeriod(restart, today = todayIso()) {
    return restart && restart <= today ? { from: restart, label: `since ${shortDate(restart)}` } : { from: addDays(today, -89), label: 'last 90 days' };
}
const STALE_MS = 6 * 60 * 60 * 1000;
/**
 * FatSecret entries from `from` onwards. Shows the cached copy at once, then
 * refreshes it when it is older than 6 hours or doesn't reach back far enough.
 */
export function useEntries(from) {
    const { config, model, signedIn } = useApp();
    const [cache, setCache] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState();
    const tabName = model?.settings.tabs.foodEntries;
    const has = !!tabName && !!model?.snapshot.tabs.includes(tabName);
    useEffect(() => {
        let live = true;
        (async () => {
            const c = await cachedEntries();
            if (!live)
                return;
            if (c)
                setCache(c);
            const fresh = c && c.from <= from && Date.now() - c.loadedAt < STALE_MS;
            if (fresh || !has || !signedIn || !config.healthSheetId || !navigator.onLine)
                return;
            setLoading(true);
            try {
                const got = await fetchEntries(config.healthSheetId, tabName, from);
                if (live)
                    setCache(got);
            }
            catch (e) {
                if (live)
                    setError(e instanceof Error ? e.message : String(e));
            }
            finally {
                if (live)
                    setLoading(false);
            }
        })();
        return () => { live = false; };
    }, [from, has, signedIn, config.healthSheetId, tabName]);
    return { entries: cache ? cache.entries.filter((e) => e.date >= from) : null, loading, error };
}
export function BarList({ rows, unit, dp = 0 }) {
    const max = Math.max(...rows.map((r) => r.value), 0) || 1;
    return (_jsx("div", { class: "barlist", children: rows.map((r) => (_jsxs("div", { class: "r", children: [_jsx("span", { class: "n", title: r.name, children: r.name }), _jsx("span", { class: `b${r.alt ? ' alt' : ''}`, style: { width: `${Math.max(2, (r.value / max) * 100)}%` } }), _jsxs("span", { class: "v", children: [r.value.toFixed(dp), unit ?? ''] })] }, r.name))) }));
}
export const NoTab = ({ name, what }) => (_jsxs("div", { class: "card muted", children: ["No \"", name, "\" tab found in your sheet, so ", what, " can't be shown. If it has a different name, add a ", _jsx("code", { children: "tab.*" }), " row for it to the Settings tab."] }));
export const pct = (x, dp = 0) => (x == null ? '–' : `${(x * 100).toFixed(dp)}%`);
