import { isIsoDate, type IsoDate } from './dates';

// Blocks of cells copied from a spreadsheet arrive as text: a tab between
// cells, a new line between rows, and quotes around a cell that holds either.
// A CSV file is the same with a comma or semicolon between cells.

/** The rows and cells of copied text. */
export function parseBlock(text: string, between = '\t'): string[][] {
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
    else if (ch === between || ch === '\n') {
      rows[rows.length - 1].push(cell);
      cell = '';
      if (ch === '\n') rows.push([]);
    } else cell += ch;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

/** The rows and cells of a text file, with whatever splits its rows into the same number of cells most often. */
export function parseText(text: string): string[][] {
  const t = text.replace(/^\ufeff/, '');
  // Excel's own way of saying which.
  const said = t.match(/^sep=(.)\r?\n/i);
  if (said) return parseBlock(t.slice(said[0].length), said[1]);
  const top = t.slice(0, 20_000).split('\n').slice(0, 40).join('\n');
  const even = (between: string) => {
    const wide = parseBlock(top, between).map((r) => r.length);
    return Math.max(...wide.map((n) => (n > 1 ? wide.filter((x) => x === n).length / wide.length : 0)));
  };
  // Files with semicolons often have a comma in their numbers, the other way round is rare.
  const best = ['\t', ';', ',', '|'].map((between) => ({ between, n: even(between) })).reduce((a, b) => (b.n > a.n ? b : a));
  return parseBlock(t, best.between);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * A date as a spreadsheet shows it: 2026-12-17, 17/12/2026, "Thu 17 Dec" (the
 * last one up to `today`). Day before month, unless `monthFirst`.
 */
export function pastedDate(text: string, today: IsoDate, monthFirst = false): IsoDate | null {
  const t = text.trim();
  const two = (n: number) => String(n).padStart(2, '0');
  const make = (y: number, m: number, d: number) => {
    const iso = `${y}-${two(m)}-${two(d)}`;
    const back = new Date(`${iso}T00:00:00Z`);
    return m >= 1 && m <= 12 && !Number.isNaN(back.getTime()) && back.toISOString().slice(0, 10) === iso ? iso : null;
  };
  if (isIsoDate(t)) return make(Number(t.slice(0, 4)), Number(t.slice(5, 7)), Number(t.slice(8)));
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  const slashed = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (slashed) return make(year(slashed[3]), Number(slashed[monthFirst ? 1 : 2]), Number(slashed[monthFirst ? 2 : 1]));
  const american = t.match(/^(?:[a-z]{3,9}[\s,]+)?([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/i);
  const named = american && MONTHS.includes(american[1].toLowerCase()) ? [t, american[2], american[1], american[3]]
    : t.match(/^(?:[a-z]{3,9}[\s,]+)?(\d{1,2})[\s-]+([a-z]{3})[a-z]*\.?(?:[\s,-]+(\d{2}|\d{4}))?$/i);
  if (!named) return null;
  const m = MONTHS.indexOf(named[2].toLowerCase()) + 1;
  if (named[3]) return make(year(named[3]), m, Number(named[1]));
  const y = Number(today.slice(0, 4));
  const iso = make(y, m, Number(named[1]));
  return iso && iso > today ? make(y - 1, m, Number(named[1])) : iso;
}
