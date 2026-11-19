import { normUnit } from '../data/supplements';
import type { BottleIngredient } from '../data/bottles';

// Reads a supplement label's text (typed, pasted, or read from a photo) into
// ingredients per capsule. Labels list a mineral's forms with "(equiv.
// zinc 10 mg)" and often a "Total elemental zinc: 20 mg" line too;
// the forms are then left out so the mineral isn't counted twice.

export interface LabelRead {
  name: string;
  /** Use-by date (YYYY-MM-DD) from EXP / Best before, if found. */
  expires: string | null;
  per: string;
  size: number | null;
  ings: (BottleIngredient & { part?: boolean })[];
}

const UNIT = String.raw`(mg|mcg|µg|ug|g|iu|billion\s*cfu)`;
const AMT = String.raw`(\d+(?:[.,]\d+)?)\s*(k)?\s*` + UNIT;

/** Line breaks inside one bullet are joined; bullets and new ingredients start new lines. */
export function labelLines(text: string): string[] {
  const raw = text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  for (const l of raw) {
    const bullet = /^[•·*\-–]\s*/.test(l);
    const clean = l.replace(/^[•·*\-–]\s*/, '');
    const prev = out[out.length - 1];
    // A line continues the previous one when the previous has no amount yet, or ends mid-phrase.
    const prevHasAmt = prev ? new RegExp(AMT, 'i').test(prev) && !/(equiv\.?|equivalent|to|\()\s*$/i.test(prev) && !/\([^)]*$/.test(prev) : true;
    if (prev && !bullet && (!prevHasAmt || /^\(|^equiv|^to\b/i.test(clean))) out[out.length - 1] = `${prev} ${clean}`;
    else out.push(clean);
  }
  return out;
}

const num = (v: string, kk?: string) => Number(v.replace(',', '.')) * (kk ? 1000 : 1);

const tidy = (s: string) => s
  .replace(/\([^)]*\)/g, ' ')
  .replace(/\b(?:(?:herb|fruit|seed|root|leaf|flower|bark|berry)\s+)?(?:extract|ext)\b\.?/gi, ' ')
  .replace(/\b(equiv\.?|equivalent)\s*(to)?\b/gi, ' ')
  .replace(/[:;,.]+(\s|$)/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const cap = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s;

/** A friendly supplement name for an ingredient: "Total elemental zinc" → "Zinc". */
export function countsAsFor(ingredient: string, known: string[] = []): string {
  const t = ingredient.toLowerCase();
  const hit = known.find((n) => {
    const kn = n.toLowerCase();
    return kn.length > 2 && (t.includes(kn) || kn.includes(t));
  });
  if (hit) return hit;
  const mineral = t.match(/\b(magnesium|zinc|calcium|iron|potassium|selenium|copper|chromium|iodine|manganese)\b/);
  if (mineral) return cap(mineral[1]);
  return cap(ingredient.replace(/^(total\s+)?(elemental\s+)/i, '').trim());
}

export function parseLabel(text: string, known: string[] = []): LabelRead {
  const lines = labelLines(text);
  const ings: LabelRead['ings'] = [];
  let per = 'capsule';
  let size: number | null = null;
  let name = '';
  const sizeM = text.match(/(\d+)\s*(?:vege\s*|veg\s*|soft\s*)?(capsules|caps|tablets|tabs|softgels|gummies|serves|servings)/i);
  if (sizeM) size = Number(sizeM[1]);
  const perM = text.match(/(?:each|per)\s+(capsule|tablet|softgel|scoop|serve|serving|gummy|sachet)/i) ?? sizeM?.[2].match(/(capsule|tablet|softgel|gumm|serve)/i);
  if (perM) per = normPer(perM[1]);

  for (const line of lines) {
    if (/^(active\s+ingredients|ingredients|each\s+(capsule|tablet)|also contains|not to be|warning|directions|store)/i.test(line) && !new RegExp(AMT, 'i').test(line)) continue;
    if (/also contains|not to be taken|consult|keep out of reach/i.test(line)) continue;
    const amts = [...line.matchAll(new RegExp(AMT, 'gi'))];
    if (!amts.length) continue;
    // "Zinc citrate 31 mg (equiv. zinc 10 mg)": the counted amount is the equiv. one.
    const eq = line.match(new RegExp(String.raw`\(\s*(?:equiv\.?|equivalent)\s*(?:to\s*)?([a-z][a-z\s-]*?)\s*` + AMT + String.raw`\s*\)`, 'i'));
    if (eq) {
      const label = tidy(line.slice(0, line.indexOf('(')).replace(new RegExp(AMT, 'gi'), ''));
      ings.push({ ingredient: label, amount: num(eq[2], eq[3]), unit: normUnit(eq[4]), countsAs: countsAsFor(eq[1], known), part: true });
      continue;
    }
    // "Chamomile flower ext. equiv. to 400 mg" and "Glycine 200 mg": the last amount on the line.
    const m = amts[amts.length - 1];
    const label = tidy(line.slice(0, m.index).replace(new RegExp(AMT, 'gi'), ''));
    if (!label) continue;
    ings.push({ ingredient: label, amount: num(m[1], m[2]), unit: normUnit(m[3]), countsAs: countsAsFor(label, known) });
  }

  // A "total" line wins over its parts; parts with no total add up to one.
  const out: LabelRead['ings'] = [];
  const totals = new Set(ings.filter((g) => !g.part && /total|elemental/i.test(g.ingredient)).map((g) => g.countsAs.toLowerCase()));
  for (const g of ings) {
    if (g.part && totals.has(g.countsAs.toLowerCase())) { out.push(g); continue; }
    out.push(g.part ? { ...g, part: false } : g);
  }
  return { name, per, size, expires: readExpiry(text), ings: out };
}

function normPer(s: string): string {
  const t = s.toLowerCase();
  if (t.startsWith('cap')) return 'capsule';
  if (t.startsWith('tab')) return 'tablet';
  if (t.startsWith('soft')) return 'softgel';
  if (t.startsWith('gumm')) return 'gummy';
  if (t.startsWith('scoop')) return 'scoop';
  if (t.startsWith('sachet')) return 'sachet';
  return 'serve';
}

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * The use-by date after EXP, Expiry, Use by or Best before: 2029/02/17,
 * 17/02/2029 (day first, as in NZ), 02/2029 or FEB 2029 (end of that month).
 */
export function readExpiry(text: string): string | null {
  const m = text.match(/(?:exp(?:iry|ires)?\.?|use\s*by|best\s*before|bb)\s*(?:date)?\s*[:.]?\s*([0-9a-z][0-9a-z\s\/.-]{3,14})/i);
  if (!m) return null;
  const s = m[1].trim();
  let r = s.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})/);
  if (r) return ok(+r[1], +r[2], +r[3]);
  r = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (r) return ok(year(+r[3]), +r[2], +r[1]);
  r = s.match(/^(\d{1,2})[\/.-](\d{2,4})\b/);
  if (r) return ok(year(+r[2]), +r[1], 0);
  r = s.match(/^([a-z]{3})[a-z]*\.?\s*(\d{2,4})/i);
  if (r) {
    const mo = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(r[1].toLowerCase()) + 1;
    if (mo) return ok(year(+r[2]), mo, 0);
  }
  return null;
}
const year = (y: number) => (y < 100 ? 2000 + y : y);
function ok(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || y < 2000 || y > 2100) return null;
  const day = d || lastDay(y, m);
  if (day < 1 || day > lastDay(y, m)) return null;
  return `${y}-${pad(m)}-${pad(day)}`;
}
