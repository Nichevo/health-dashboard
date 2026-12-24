// What a cell holds once something has been entered in it.
//
// The app gives the sheet what you would type yourself: "2026-12-24", "07:30",
// "21.4%". The sheet makes numbers of that. In your own database the app has to
// do it (ownSheet.ts), and the server does it for your phone (server/phone.ts).

import { isoToSerial, serialToIso } from './dates';

const NUMBER = /^[+-]?((\d+|\d{1,3}(,\d{3})+)(\.\d*)?|\.\d+)(e[+-]?\d+)?%?$/i;
export const WHEN = /^(\d{4}-\d{2}-\d{2})?(?:(?:^| )(\d{1,2}):([0-5]\d)(?::([0-5]\d))?)?$/;

/** What the app would store when this is entered. An apostrophe in front keeps it as text. */
export function asStored(v: unknown): string | number | boolean {
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v !== 'string') return '';
  if (v.startsWith("'")) return v.slice(1);
  const t = v.trim();
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
  if (NUMBER.test(t)) return Number(t.replace(/[,%]/g, '')) / (t.endsWith('%') ? 100 : 1);
  const [, date, hours, minutes, seconds] = (t && WHEN.exec(t)) || [];
  const day = date ? isoToSerial(date) : 0;
  if ((!date && !hours) || (date && serialToIso(day) !== date) || Number(hours ?? 0) > 23) return v;
  return day + (hours ? (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds ?? 0)) / 86_400 : 0);
}
