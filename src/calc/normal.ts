// "Your normal": the range a body signal usually sits in, from your own
// recent history. For each point, the middle 80% (10th to 90th percentile)
// of the points in the window before it, so the band follows you as you
// change and a point is never compared with itself.
//
// Used only for body signals (sleep, HRV, heart rate, blood pressure), not
// for things you're changing on purpose (weight) or things with targets
// (carbs, fasting, drinks), which keep their goal lines.

export interface XY { x: number; y: number }
export interface BandPoint { x: number; lo: number; hi: number }
export type Where = 'low' | 'usual' | 'high';

export interface NormalOpts {
  /** Look-back window in x units (days for date serials). */
  window: number;
  /** Fewest earlier points needed before a band is drawn. */
  min: number;
}

/** Daily points: 60 days back, 20 needed. Weekly points: 26 weeks back, 8 needed. */
export const DAILY_NORMAL: NormalOpts = { window: 60, min: 20 };
export const WEEKLY_NORMAL: NormalOpts = { window: 182, min: 8 };

const LO = 0.1;
const HI = 0.9;

export function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const i = Math.floor(pos);
  const f = pos - i;
  return i + 1 < sorted.length ? sorted[i] + f * (sorted[i + 1] - sorted[i]) : sorted[i];
}

/** The band at each x in `at` (default: every history x), from `history`. */
export function normalBand(history: XY[], opts: NormalOpts, at?: number[]): BandPoint[] {
  const h = [...history].filter((p) => Number.isFinite(p.y)).sort((a, b) => a.x - b.x);
  const xs = at ?? h.map((p) => p.x);
  const out: BandPoint[] = [];
  let start = 0;
  let end = 0;
  for (const x of [...xs].sort((a, b) => a - b)) {
    while (end < h.length && h[end].x < x) end++;
    while (start < end && h[start].x < x - opts.window) start++;
    if (end - start < opts.min) continue;
    const ys = h.slice(start, end).map((p) => p.y).sort((a, b) => a - b);
    out.push({ x, lo: quantile(ys, LO), hi: quantile(ys, HI) });
  }
  return out;
}

/** Is y below, inside or above the band? */
export function where(y: number, b: { lo: number; hi: number }): Where {
  return y < b.lo ? 'low' : y > b.hi ? 'high' : 'usual';
}

/** Where the latest value sits against the window before it, or null if there isn't enough history. */
export function latestWhere(history: XY[], opts: NormalOpts = DAILY_NORMAL): { where: Where; lo: number; hi: number } | null {
  const h = history.filter((p) => Number.isFinite(p.y));
  if (!h.length) return null;
  const last = h.reduce((a, b) => (b.x > a.x ? b : a));
  const [b] = normalBand(h, opts, [last.x]);
  return b ? { where: where(last.y, b), lo: b.lo, hi: b.hi } : null;
}

export const WHERE_LABEL: Record<Where, string> = { low: 'Low for you', usual: 'Usual', high: 'High for you' };

/** Monday-start weekly means of daily points (x = date serial), weeks with at least `minN` days. */
export function weeklyMeans(points: XY[], minN = 4): XY[] {
  const by = new Map<number, number[]>();
  for (const p of points) {
    const w = p.x - ((((p.x - 2) % 7) + 7) % 7); // serial 2 was a Monday
    const arr = by.get(w);
    if (arr) arr.push(p.y);
    else by.set(w, [p.y]);
  }
  return [...by.entries()]
    .filter(([, v]) => v.length >= minN)
    .sort(([a], [b]) => a - b)
    .map(([x, v]) => ({ x, y: v.reduce((a, b) => a + b, 0) / v.length }));
}
