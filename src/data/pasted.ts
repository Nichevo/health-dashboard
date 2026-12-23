import { isIsoDate, type IsoDate } from './dates';

// Blocks of cells copied from a spreadsheet arrive as text: a tab between
// cells, a new line between rows, and quotes around a cell that holds either.

/** The rows and cells of copied text. */
export function parseBlock(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const t = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch !== '"') cell += ch === '\n' ? ' ' : ch;
      else if (t[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === '\t' || ch === '\n') {
      rows[rows.length - 1].push(cell);
      cell = '';
      if (ch === '\n') rows.push([]);
    } else cell += ch;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A date as a spreadsheet shows it: 2026-12-17, 17/12/2026, "Thu 17 Dec" (the last one up to `today`). Day before month. */
export function pastedDate(text: string, today: IsoDate): IsoDate | null {
  const t = text.trim();
  if (isIsoDate(t)) return t;
  const two = (n: number) => String(n).padStart(2, '0');
  const make = (y: number, m: number, d: number) => {
    const iso = `${y}-${two(m)}-${two(d)}`;
    const back = new Date(`${iso}T00:00:00Z`);
    return m >= 1 && m <= 12 && !Number.isNaN(back.getTime()) && back.toISOString().slice(0, 10) === iso ? iso : null;
  };
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  const slashed = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (slashed) return make(year(slashed[3]), Number(slashed[2]), Number(slashed[1]));
  const named = t.match(/^(?:[a-z]{3,9}[\s,]+)?(\d{1,2})[\s-]+([a-z]{3})[a-z]*\.?(?:[\s,-]+(\d{2}|\d{4}))?$/i);
  if (!named) return null;
  const m = MONTHS.indexOf(named[2].toLowerCase()) + 1;
  if (named[3]) return make(year(named[3]), m, Number(named[1]));
  const y = Number(today.slice(0, 4));
  const iso = make(y, m, Number(named[1]));
  return iso && iso > today ? make(y - 1, m, Number(named[1])) : iso;
}
