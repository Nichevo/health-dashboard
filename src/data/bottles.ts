import type { IsoDate } from './dates';
import { readTable, toDate, toNum } from './oura';
import { convert, normUnit } from './supplements';
import { safeText } from './write';

// Bottles: a product you opened, with what one capsule (or tablet, scoop…)
// holds. A mixed bottle (a blend with several ingredients per capsule) is one
// bottle with several ingredients, each counted as its own supplement. The
// "Supplement bottles" tab holds one row per ingredient; the bottle-level
// columns repeat on each row so the tab stays readable on its own.
// Label photos never go to the sheet: they stay on the device (see bottlePhotos.ts).

export const BOTTLE_TAB = 'Supplement bottles';
export const BOTTLE_COLUMNS = ['Bottle', 'Ingredient', 'Per unit', 'Unit', 'Counts as', 'Unit is', 'Usual', 'Size', 'Opened', 'Finished', 'For', 'Expires', 'Cost', 'Link'] as const;

export interface BottleIngredient {
  /** As printed on the label, e.g. "Elemental zinc". */
  ingredient: string;
  /** Amount in one capsule / tablet / scoop. */
  amount: number;
  unit: string;
  /** The supplement this ingredient is logged as, e.g. "Zinc". */
  countsAs: string;
}

export interface Bottle {
  /** Stable id: name and opened date. */
  id: string;
  name: string;
  /** capsule, tablet, scoop, serve… */
  per: string;
  /** How many units you usually take at once. */
  usual: number;
  size: number | null;
  opened: IsoDate | null;
  finished: IsoDate | null;
  /** Use-by date from the label, if known. */
  expires: IsoDate | null;
  /** What the bottle cost (your currency), if entered. */
  cost: number | null;
  /** Product web page, if entered. */
  link: string;
  /** The supplement you tick on Today for this bottle (e.g. Zinc). */
  forName: string;
  ings: BottleIngredient[];
  /** Sheet rows (1-based) holding this bottle. */
  rows: number[];
}

const str = (v: unknown) => String(v ?? '').trim();
export const bottleId = (name: string, opened: IsoDate | null) => `${name.trim().toLowerCase()}|${opened ?? ''}`;

export function parseBottles(rows: unknown[][]): Bottle[] {
  const t = readTable(rows);
  const by = new Map<string, Bottle>();
  t.rows.forEach((get, i) => {
    const name = str(get('Bottle'));
    if (!name) return;
    const opened = toDate(get('Opened'));
    const id = bottleId(name, opened);
    let b = by.get(id);
    if (!b) {
      b = {
        id, name, opened,
        per: str(get('Unit is')) || 'capsule',
        usual: toNum(get('Usual')) ?? 1,
        size: toNum(get('Size')),
        finished: toDate(get('Finished')),
        expires: toDate(get('Expires')),
        cost: toNum(get('Cost')),
        link: str(get('Link')),
        forName: str(get('For')),
        ings: [],
        rows: [],
      };
      by.set(id, b);
    }
    b.rows.push(i + 2);
    const ingredient = str(get('Ingredient'));
    const amount = toNum(get('Per unit'));
    if (ingredient && amount != null) {
      b.ings.push({ ingredient, amount, unit: normUnit(str(get('Unit'))) || 'mg', countsAs: str(get('Counts as')) || ingredient });
    }
    if (!b.finished) b.finished = toDate(get('Finished'));
    if (!b.expires) b.expires = toDate(get('Expires'));
  });
  for (const b of by.values()) if (!b.forName) b.forName = b.ings[0]?.countsAs ?? b.name;
  return [...by.values()];
}

export function bottleToRows(b: Omit<Bottle, 'id' | 'rows'>): (string | number)[][] {
  // A bottle saved to finish later has no ingredients yet: one row keeps its details.
  const ings = b.ings.length ? b.ings : [{ ingredient: '', amount: '' as unknown as number, unit: '', countsAs: '' }];
  return ings.map((g) => [
    safeText(b.name), safeText(g.ingredient), g.amount, g.unit, safeText(g.countsAs), b.per, b.usual, b.size ?? '', b.opened ?? '', b.finished ?? '', safeText(b.forName), b.expires ?? '', b.cost ?? '', safeText(b.link),
  ]);
}

const k = (s: string) => s.trim().toLowerCase();

/** Bottles for a supplement, open ones first (newest opened first), then finished. */
export function bottlesFor(bottles: Bottle[], name: string): Bottle[] {
  return bottles
    .filter((b) => b.ings.length > 0 && k(b.forName) === k(name))
    .sort((a, b) => Number(!!a.finished) - Number(!!b.finished) || (b.opened ?? '').localeCompare(a.opened ?? ''));
}

/** What `n` units of a bottle count as, one entry per supplement, the "For" one first. */
export function splitTake(b: Bottle, n: number, unitFor: (name: string) => string): { name: string; amount: number; unit: string }[] {
  const by = new Map<string, { name: string; amount: number; unit: string }>();
  for (const g of b.ings) {
    const key = k(g.countsAs);
    const want = unitFor(g.countsAs) || g.unit;
    const v = convert(g.amount * n, g.unit, want);
    const unit = v != null ? want : g.unit;
    const amount = Math.round((v ?? g.amount * n) * 1000) / 1000;
    const prev = by.get(key);
    if (prev && prev.unit === unit) prev.amount = Math.round((prev.amount + amount) * 1000) / 1000;
    else if (!prev) by.set(key, { name: g.countsAs, amount, unit });
  }
  const out = [...by.values()];
  out.sort((a, c) => Number(k(c.name) === k(b.forName)) - Number(k(a.name) === k(b.forName)));
  return out;
}

/** Every supplement name a bottle logs, the "For" one included. */
export const bottleNames = (b: Bottle) => [...new Set([b.forName, ...b.ings.map((g) => g.countsAs)].map((s) => s.trim()))];

export const unitWord = (n: number, per: string) => `${Math.round(n * 100) / 100} ${per}${n === 1 || per.endsWith('s') ? '' : 's'}`;

/** 'expired', 'soon' (within `days`), or '' for a bottle's use-by date. */
export function expiryState(expires: IsoDate | null, today: IsoDate, days = 60): '' | 'soon' | 'expired' {
  if (!expires) return '';
  if (expires < today) return 'expired';
  const t = new Date(`${today}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return expires <= t.toISOString().slice(0, 10) ? 'soon' : '';
}

/** Cost per unit, per take, and per month at one take a day; null without a cost and size. */
export function bottleCost(b: Pick<Bottle, 'cost' | 'size' | 'usual'>): { perUnit: number; perTake: number; perMonth: number } | null {
  if (b.cost == null || !b.size) return null;
  const perUnit = b.cost / b.size;
  return { perUnit, perTake: perUnit * b.usual, perMonth: perUnit * b.usual * 30.4 };
}

export const money = (n: number) => (n < 1 ? `${Math.round(n * 100)}c` : `$${n.toFixed(2)}`);
