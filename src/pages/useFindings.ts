import { useEffect, useState } from 'preact/hooks';
import { get, set } from 'idb-keyval';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { bodyHabits, findAll, moreHabits, groupChanges, type FindingsResult, type Habit } from '../calc/findings';
export { findingName } from '../calc/findings';
import { ideaSources } from '../calc/ideas';
import { isArchived } from '../data/tests';
import type { Model } from '../data/store';
import { suppHabitNames } from '../data/store';

// Findings take a moment over years of data, so they're worked out once a day
// (or when the sheet reloads), after the page has drawn, and kept on the device.

const CACHE = 'hd.findings';

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, { ok: (r: FindingsResult) => void; fail: (e: Error) => void }>();

/** Runs findAll in a background worker; falls back to the main thread if workers aren't available. */
function findInBackground(...args: Parameters<typeof findAll>): Promise<FindingsResult> {
  if (typeof Worker === 'undefined') return Promise.resolve(findAll(...args));
  try {
    worker ??= (() => {
      const w = new Worker(new URL('../calc/findings.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ id: number; result?: FindingsResult; error?: string }>) => {
        const p = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if (e.data.result) p?.ok(e.data.result);
        else p?.fail(new Error(e.data.error || 'Findings failed'));
      };
      w.onerror = () => {
        // The worker itself broke: finish what's waiting on the main thread.
        worker = null;
        for (const p of waiting.values()) p.fail(new Error('worker'));
        waiting.clear();
      };
      return w;
    })();
  } catch {
    return Promise.resolve(findAll(...args));
  }
  const id = ++nextId;
  return new Promise<FindingsResult>((ok, fail) => {
    waiting.set(id, { ok, fail });
    worker!.postMessage({ id, args });
  }).catch(() => findAll(...args));
}
const SYNCED = 'hd.findings.synced';

/** Your habits, then states of your body (last night's sleep, HRV, a stressful day) as starting points. */
export function habitsFor(model: Model): Habit[] {
  const today = todayIso();
  const exercises = model.cols.exercises.map((e) => ({ key: e.def.key, label: e.def.label }));
  return [...ideaSources(suppHabitNames(model), model.settings), ...moreHabits(model.testByDate, today, exercises), ...bodyHabits(model.testByDate, today)];
}

/** Bumped when findings change shape, so an older cached copy isn't used. */
const VERSION = 4;

let memo: { stamp: string; result: FindingsResult } | null = null;

/**
 * What Findings depend on, so they are worked out once a day and again only
 * when new days, tests or life events arrive, not after every refresh.
 */
export function findingsStamp(model: Model, today = todayIso()): string {
  const lastDay = model.days.length ? model.days[model.days.length - 1].date : '';
  return `v${VERSION}|${today}|${model.days.length}|${lastDay}|${model.oura.days.length}|${model.tests.length}|${model.lifeEvents.length}|${model.timeSpent.length}|${model.timeSpent[model.timeSpent.length - 1]?.date ?? ''}|${model.moods.length}|${model.moods[model.moods.length - 1]?.date ?? ''}`;
}

export function useFindings(): FindingsResult | null {
  const { model, saveFindings } = useApp();
  const today = todayIso();
  const stamp = model ? findingsStamp(model, today) : '';
  const [result, setResult] = useState<FindingsResult | null>(memo?.stamp === stamp ? memo.result : null);
  useEffect(() => {
    if (!model) return;
    if (memo?.stamp === stamp) { setResult(memo.result); return; }
    let cancelled = false;
    (async () => {
      const cached = await get<{ stamp: string; result: FindingsResult }>(CACHE).catch(() => undefined);
      let r: FindingsResult;
      if (cached?.stamp === stamp) r = cached.result;
      else {
        r = await findInBackground(model.testByDate, habitsFor(model), model.tests, today, { settings: model.settings.raw, events: model.lifeEvents });
        set(CACHE, { stamp, result: r }).catch(() => {});
      }
      memo = { stamp, result: r };
      if (cancelled) return;
      setResult(r);
      // Remember groups in the sheet, once a day, only when something changed.
      let synced = '';
      try { synced = localStorage.getItem(SYNCED) ?? ''; } catch { /* private mode */ }
      if (synced === stamp) return;
      const recs = groupChanges(model.findings, r.findings, today);
      try { localStorage.setItem(SYNCED, stamp); } catch { /* private mode */ }
      if (recs.length) saveFindings(recs, true).catch(() => {});
    })();
    return () => { cancelled = true; };
  }, [stamp]);
  return result;
}

/** Findings that became Worth acting on or Faded in the last 7 days, for Today and the weekly summary. */
export function findingNews(model: Model, today = todayIso()) {
  const week = new Date(Date.parse(today) - 7 * 86_400_000).toISOString().slice(0, 10);
  return model.findings.filter((r) => !r.archivedOn && r.since && r.since >= week && (r.group === 'confirmed' || r.group === 'faded'));
}

export const archivedTests = (model: Model) => model.tests.filter(isArchived);
