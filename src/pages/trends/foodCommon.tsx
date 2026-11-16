import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, todayIso, type IsoDate } from '../../data/dates';
import { cachedEntries, fetchEntries, type EntriesCache } from '../../data/store';
import type { FoodEntry } from '../../data/food';
import { shortDate } from '../../ui/format';

/** "Since your latest restart", or the last 90 days when no restart is set. */
export function recentPeriod(restart: IsoDate | undefined, today = todayIso()): { from: IsoDate; label: string } {
  return restart && restart <= today ? { from: restart, label: `since ${shortDate(restart)}` } : { from: addDays(today, -89), label: 'last 90 days' };
}

const STALE_MS = 6 * 60 * 60 * 1000;

/**
 * FatSecret entries from `from` onwards. Shows the cached copy at once, then
 * refreshes it when it is older than 6 hours or doesn't reach back far enough.
 */
export function useEntries(from: IsoDate): { entries: FoodEntry[] | null; loading: boolean; error?: string } {
  const { config, model, signedIn } = useApp();
  const [cache, setCache] = useState<EntriesCache | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const tabName = model?.settings.tabs.foodEntries;
  const has = !!tabName && !!model?.snapshot.tabs.includes(tabName);
  useEffect(() => {
    let live = true;
    (async () => {
      const c = await cachedEntries();
      if (!live) return;
      if (c) setCache(c);
      const fresh = c && c.from <= from && Date.now() - c.loadedAt < STALE_MS;
      if (fresh || !has || !signedIn || !config.healthSheetId || !navigator.onLine) return;
      setLoading(true);
      try {
        const got = await fetchEntries(config.healthSheetId, tabName!, from);
        if (live) setCache(got);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [from, has, signedIn, config.healthSheetId, tabName]);
  return { entries: cache ? cache.entries.filter((e) => e.date >= from) : null, loading, error };
}

export function BarList({ rows, unit, dp = 0 }: { rows: { name: string; value: number; alt?: boolean; note?: string }[]; unit?: string; dp?: number }) {
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <div class="barlist">
      {rows.map((r) => (
        <div class="r" key={r.name}>
          <span class="n" title={r.name}>{r.name}</span>
          <span class={`b${r.alt ? ' alt' : ''}`} style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
          <span class="v">{r.value.toFixed(dp)}{unit ?? ''}</span>
        </div>
      ))}
    </div>
  );
}

export const NoTab = ({ name, what }: { name: string; what: string }) => (
  <div class="card muted">No "{name}" tab found in your sheet, so {what} can't be shown. If it has a different name, add a <code>tab.*</code> row for it to the Settings tab.</div>
);

export const pct = (x: number | null | undefined, dp = 0) => (x == null ? '–' : `${(x * 100).toFixed(dp)}%`);
