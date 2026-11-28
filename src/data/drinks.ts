import type { IsoDate } from './dates';

// Drinks logged in the app go to the same drinks tab the old water-app import
// filled (My Water by default), one row per drink. The first five columns are
// the ones the import wrote; the app adds caffeine, alcohol and where the row
// came from. Caffeine and alcohol are worked out from the drink's kind and
// size with the numbers in Settings, so they can be filled in for old rows too.

export const DRINK_COLUMNS = ['Date', 'Time', 'Drink', 'Volume (ml)', 'Water balance (ml)', 'Caffeine (mg)', 'Alcohol (std drinks)', 'Source'] as const;

export type DrinkGroup = 'Water' | 'Coffee' | 'Tea' | 'Alcohol' | 'Other';

export interface DrinkKind {
  name: string;
  group: DrinkGroup;
  /** Share of the volume that counts toward water (the water app's factors; below zero for alcohol). */
  water: number;
  /** Caffeine, mg per 100 ml. */
  caffeine: number;
  /** Alcohol by volume, %. */
  abv: number;
}

/**
 * Drinks offered in the picker, with starting numbers. Water factors match what
 * the water app wrote (coffee 80%, tea 85%, wine −160%, spirits −350%).
 * Caffeine and alcohol can be changed in Settings.
 */
export const DRINK_KINDS: DrinkKind[] = [
  { name: 'Water', group: 'Water', water: 1, caffeine: 0, abv: 0 },
  { name: 'Coffee', group: 'Coffee', water: 0.8, caffeine: 40, abv: 0 },
  { name: 'Tea', group: 'Tea', water: 0.85, caffeine: 17, abv: 0 },
  { name: 'Decaf coffee', group: 'Coffee', water: 0.9, caffeine: 1, abv: 0 },
  { name: 'Herbal tea', group: 'Tea', water: 1, caffeine: 0, abv: 0 },
  { name: 'Sparkling water', group: 'Water', water: 1, caffeine: 0, abv: 0 },
  { name: 'Electrolytes', group: 'Water', water: 1, caffeine: 0, abv: 0 },
  { name: 'Milk', group: 'Other', water: 0.78, caffeine: 0, abv: 0 },
  { name: 'Bone broth', group: 'Other', water: 0.9, caffeine: 0, abv: 0 },
  { name: 'Hot chocolate', group: 'Other', water: 0.4, caffeine: 2, abv: 0 },
  { name: 'Juice', group: 'Other', water: 0.55, caffeine: 0, abv: 0 },
  { name: 'Smoothie', group: 'Other', water: 0.33, caffeine: 0, abv: 0 },
  { name: 'Soft drink', group: 'Other', water: 0.9, caffeine: 10, abv: 0 },
  { name: 'Energy drink', group: 'Other', water: 0.8, caffeine: 32, abv: 0 },
  { name: 'Beer', group: 'Alcohol', water: -0.6, caffeine: 0, abv: 5 },
  { name: 'Wine', group: 'Alcohol', water: -1.6, caffeine: 0, abv: 13 },
  { name: 'Cocktail', group: 'Alcohol', water: -1.6, caffeine: 0, abv: 12 },
  { name: 'Strong alcohol', group: 'Alcohol', water: -3.5, caffeine: 0, abv: 40 },
];

export const DEFAULT_CAFFEINE = 'Coffee 40, Tea 17, Decaf coffee 1, Hot chocolate 2, Soft drink 10, Energy drink 32';
export const DEFAULT_ABV = 'Beer 5, Wine 13, Cocktail 12, Strong alcohol 40';
export const DEFAULT_BUTTONS = 'Water 300, Coffee 500, Tea 300, Water 750';

export const keyOf = (s: string) => s.trim().toLowerCase();

/** "Coffee 40, Tea 17" → { coffee: 40, tea: 17 }. */
export function parseAmounts(v: string | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const part of (v ?? '').split(/[,;]/)) {
    const m = part.trim().match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(?:mg|%)?$/i);
    if (m) out.set(keyOf(m[1]), Number(m[2].replace(',', '.')));
  }
  return out;
}

export interface DrinkButton {
  name: string;
  ml: number;
  /** Short label for the button: "Bottle" for a big water. */
  label: string;
}

/** "Water 300, Coffee 500" → buttons, at most 6. */
export function parseButtons(v: string | undefined): DrinkButton[] {
  const out: DrinkButton[] = [];
  for (const part of (v || DEFAULT_BUTTONS).split(/[,;]/)) {
    const m = part.trim().match(/^(.+?)\s+(\d+)\s*(?:ml)?$/i);
    if (!m) continue;
    const name = m[1].trim();
    const ml = Number(m[2]);
    const same = out.filter((b) => keyOf(b.name) === keyOf(name)).length;
    out.push({ name, ml, label: keyOf(name) === 'water' && ml >= 600 ? 'Bottle' : same ? `${name} ${ml}` : name });
  }
  return out.slice(0, 6);
}

export interface DrinkRules {
  goalMl: number;
  /** Last coffee by, "HH:MM". */
  cutoff: string;
  bedtime: string;
  buttons: DrinkButton[];
  caffeine: Map<string, number>;
  abv: Map<string, number>;
}

export function drinkRules(raw: Record<string, string>): DrinkRules {
  const goal = Number(raw.drink_goal_l);
  const time = (v: string | undefined, d: string) => (/^\d{1,2}:\d{2}$/.test(v?.trim() ?? '') ? v!.trim().padStart(5, '0') : d);
  const caffeine = parseAmounts(DEFAULT_CAFFEINE);
  for (const [k, n] of parseAmounts(raw.drink_caffeine)) caffeine.set(k, n);
  const abv = parseAmounts(DEFAULT_ABV);
  for (const [k, n] of parseAmounts(raw.drink_abv)) abv.set(k, n);
  return {
    goalMl: Number.isFinite(goal) && goal > 0 ? Math.round(goal * 1000) : 3300,
    cutoff: time(raw.coffee_cutoff, '15:00'),
    bedtime: time(raw.caffeine_bedtime, '22:30'),
    buttons: parseButtons(raw.drink_buttons),
    caffeine,
    abv,
  };
}

export function kindOf(name: string): DrinkKind | undefined {
  return DRINK_KINDS.find((k) => keyOf(k.name) === keyOf(name));
}

const ALCOHOL_WORDS = /wine|beer|cider|lager|stout|spirit|whisk|vodka|\bgin\b|\brum\b|tequila|brandy|liqueur|alcohol|cocktail|prosecco|champagne/i;

export interface DrinkSize {
  label: string;
  ml: number;
}

/** Sizes that suit the drink, and which one to start on (same as the phone app). */
export function sizesFor(name: string): { sizes: DrinkSize[]; start: number } {
  const k = keyOf(name);
  const plain = (...ml: number[]) => ml.map((n) => ({ label: `${n} ml`, ml: n }));
  if (!k) return { sizes: plain(200, 250, 300, 500, 750), start: 2 };
  if (k.includes('wine')) return { sizes: [{ label: 'Small glass 100', ml: 100 }, { label: 'Glass 150', ml: 150 }, { label: 'Large 250', ml: 250 }, { label: 'Bottle 750', ml: 750 }], start: 1 };
  if (/beer|cider|lager|stout/.test(k)) return { sizes: [{ label: 'Can 330', ml: 330 }, { label: '440 ml', ml: 440 }, { label: '500 ml', ml: 500 }, { label: 'Pint 568', ml: 568 }], start: 0 };
  if (k === 'strong alcohol' || /spirit|whisk|vodka|\bgin\b|\brum\b|tequila|brandy|liqueur|shot/.test(k)) return { sizes: [{ label: 'Single 30', ml: 30 }, { label: '45 ml', ml: 45 }, { label: 'Double 60', ml: 60 }], start: 0 };
  if (groupOfDrink(name) === 'Alcohol') return { sizes: plain(150, 200, 300), start: 0 };
  return { sizes: plain(200, 250, 300, 500, 750), start: 2 };
}

/** Names that match what's typed: your own drinks plus the usual list, starting matches first. */
export function suggestDrinks(typed: string, own: string[], max = 4): string[] {
  const q = keyOf(typed);
  if (!q) return [];
  const seen = new Set<string>();
  const all = [...own, ...DRINK_KINDS.map((k) => k.name)].filter((n) => !seen.has(keyOf(n)) && !!seen.add(keyOf(n)));
  const starts = all.filter((n) => keyOf(n).startsWith(q) || keyOf(n).split(' ').some((w) => w.startsWith(q)));
  const within = all.filter((n) => keyOf(n).includes(q) && !starts.includes(n));
  return [...starts, ...within].slice(0, max);
}

export function groupOfDrink(name: string): DrinkGroup {
  const k = kindOf(name);
  if (k) return k.group;
  if (ALCOHOL_WORDS.test(name)) return 'Alcohol';
  return 'Other';
}

/** Caffeine in mg for this drink. */
export function caffeineOf(name: string, ml: number, rules: DrinkRules): number {
  return Math.round(((rules.caffeine.get(keyOf(name)) ?? 0) * ml) / 100);
}

/** Standard drinks (10 g of alcohol, as used in New Zealand and Australia). */
export function stdDrinksOf(name: string, ml: number, rules: DrinkRules): number {
  const abv = rules.abv.get(keyOf(name)) ?? (groupOfDrink(name) === 'Alcohol' ? 12 : 0);
  return Math.round(((ml * abv) / 100) * 0.789 / 10 * 10) / 10;
}

/** Water balance in ml, as the water app counted it. */
export function balanceOf(name: string, ml: number): number {
  return Math.round((kindOf(name)?.water ?? (groupOfDrink(name) === 'Alcohol' ? -1.6 : 1)) * ml);
}

/** One new drink. */
export interface NewDrink {
  date: IsoDate;
  time: string;
  name: string;
  ml: number;
}

export function drinkRow(d: NewDrink, rules: DrinkRules): (string | number)[] {
  return [d.date, d.time, d.name, d.ml, balanceOf(d.name, d.ml), caffeineOf(d.name, d.ml, rules), stdDrinksOf(d.name, d.ml, rules), 'App'];
}

/** A drink added, changed or removed on this device, queued until it reaches the sheet. */
export type DrinkOp =
  | { kind: 'add'; drink: NewDrink }
  | { kind: 'remove'; drink: NewDrink }
  | { kind: 'edit'; old: NewDrink; drink: NewDrink };

/** Caffeine still in the body at `at` (minutes after midnight), with a 5-hour half-life. */
export function caffeineLeft(drinks: { time: string | null; caffeine: number }[], at: number, halfLifeMin = 300): number {
  let left = 0;
  for (const d of drinks) {
    const m = toMinutes(d.time);
    if (m == null || m > at || !d.caffeine) continue;
    left += d.caffeine * Math.pow(0.5, (at - m) / halfLifeMin);
  }
  return Math.round(left);
}

export function toMinutes(t: string | null | undefined): number | null {
  const m = t?.match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** How much you'd usually have had by this time, as a share of the goal (waking 07:00 to 21:00). */
export function paceShare(nowMin: number, from = 7 * 60, to = 21 * 60): number {
  return Math.min(1, Math.max(0, (nowMin - from) / (to - from)));
}
