import { isIsoDate, type IsoDate } from './dates';
import { toDate, toNum, toTime } from './oura';
import { DRINK_COLUMNS, caffeineOf, keyOf, stdDrinksOf, type DrinkRules } from './drinks';

// Adds drinks from a water-app export (CSV with Drink, Volume (ml), Water
// Balance Volume (ml), Day, Time) to the drinks tab: only drinks not already
// there, and the whole tab put back in date and time order.

export interface ImportedDrink {
  date: IsoDate;
  time: string;
  name: string;
  ml: number;
  balance: number | null;
}

/** Splits one CSV line, allowing quoted fields with commas and "" inside. */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export function parseWaterExport(text: string): ImportedDrink[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const head = splitCsv(lines[0]).map((h) => h.toLowerCase());
  const at = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iDrink = at('drink');
  const iMl = at('volume (ml)');
  const iBal = at('water balance volume (ml)', 'water balance (ml)');
  const iDay = at('day', 'date');
  const iTime = at('time');
  if (iDrink < 0 || iMl < 0 || iDay < 0 || iTime < 0) throw new Error('This file is not a water-app export (it needs Drink, Volume (ml), Day and Time columns).');
  const out: ImportedDrink[] = [];
  for (const l of lines.slice(1)) {
    const c = splitCsv(l);
    const date = c[iDay]?.slice(0, 10);
    const time = toTime(c[iTime]);
    const ml = toNum(c[iMl]);
    const name = c[iDrink];
    if (!date || !isIsoDate(date) || !time || ml == null || !name) continue;
    out.push({ date, time, name, ml, balance: iBal >= 0 ? toNum(c[iBal]) : null });
  }
  return out;
}

const keyFor = (date: string, time: string, name: string, ml: number) => `${date}|${time}|${keyOf(name)}|${ml}`;

export interface DrinkMerge {
  /** Every data row for the tab (no header), oldest first. */
  rows: unknown[][];
  /** Only the new ones. */
  fresh: unknown[][];
  added: ImportedDrink[];
  already: number;
}

/**
 * Works out the new tab: the rows already there (each kept as it is, apart
 * from the date and time written the same way) plus the imported drinks that
 * aren't there yet, sorted by date and time. A drink logged twice at the same
 * minute is kept twice when the export has it twice.
 */
export function mergeDrinks(sheetRows: unknown[][], imported: ImportedDrink[], rules: DrinkRules): DrinkMerge {
  const head = (sheetRows[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
  const col = DRINK_COLUMNS.map((h) => head.indexOf(h.toLowerCase()));
  const kept: { date: string; time: string; row: unknown[]; fresh?: boolean }[] = [];
  const count = new Map<string, number>();
  for (const r of sheetRows.slice(1)) {
    const get = (i: number) => (col[i] >= 0 ? r?.[col[i]] ?? '' : '');
    const date = toDate(get(0));
    const ml = toNum(get(3));
    if (!date || ml == null) continue; // blank or removed rows go
    const time = toTime(get(1)) ?? '';
    const name = String(get(2) ?? '').trim();
    const k = keyFor(date, time, name, ml);
    count.set(k, (count.get(k) ?? 0) + 1);
    kept.push({ date, time, row: [date, time, name, ml, get(4), get(5), get(6), get(7)] });
  }
  const added: ImportedDrink[] = [];
  let already = 0;
  for (const d of imported) {
    const k = keyFor(d.date, d.time, d.name, d.ml);
    const n = count.get(k) ?? 0;
    if (n > 0) { count.set(k, n - 1); already++; continue; }
    added.push(d);
    kept.push({ date: d.date, time: d.time, row: [d.date, d.time, d.name, d.ml, d.balance ?? '', caffeineOf(d.name, d.ml, rules), stdDrinksOf(d.name, d.ml, rules), ''], fresh: true });
  }
  kept.sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : a.date + a.time > b.date + b.time ? 1 : 0));
  return { rows: kept.map((k) => k.row), fresh: kept.filter((k) => k.fresh).map((k) => k.row), added, already };
}
