import { vi } from 'vitest';
import { isoToSerial } from '../src/data/dates';

// A made-up Google Sheets that can be written to, for the tests of what the
// Data page saves. It turns what it gets into numbers, dates and percentages
// as the real one does, and tells which cells it works out itself.

/** A cell with a formula, or one that a formula elsewhere fills in. */
export interface Worked { v: unknown; f?: string }
const isWorked = (x: unknown): x is Worked => !!x && typeof x === 'object';

const num = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const quoted = (name: string) => `'${name.replace(/'/g, "''")}'`;
const letters = (i: number): string => (i < 26 ? '' : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

/** The format a cell without one gets when this is typed in it. */
function formatFor(v: unknown): string | undefined {
  if (typeof v !== 'string' || typeof typedIn(v) !== 'number') return undefined;
  return v.endsWith('%') ? 'PERCENT' : /^\d{4}-/.test(v) ? (v.includes(':') ? 'DATE_TIME' : 'DATE') : v.includes(':') ? 'TIME' : undefined;
}

/** What a cell holds once this was typed in it. */
export function typedIn(v: unknown): unknown {
  if (typeof v !== 'string') return v ?? '';
  if (v.startsWith("'")) return v.slice(1);
  if (/^-?[\d.]+%$/.test(v)) return Number((parseFloat(v) / 100).toFixed(10));
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  const m = v.match(/^(?:(\d{4}-\d{2}-\d{2}))?(?:(?:^| )(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (v && m) return (m[1] ? isoToSerial(m[1]) : 0) + (m[2] ? (Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4] ?? 0)) / 86400 : 0);
  return v;
}

export interface Google {
  tabs: Record<string, unknown[][]>;
  /** The ranges of each read, and what each write held. */
  asked: string[][];
  sent: { range: string; values: unknown[][] }[][];
  /** No connection. */
  down: boolean;
  /** The next write arrives, but its answer doesn't. */
  loseAnswer: boolean;
  /** Columns each tab has room for, 60 unless it says otherwise, and rows: 20 below what's in it. */
  wide: Record<string, number>;
  tall: Record<string, number>;
  /** Changes to the tabs themselves, such as new columns. */
  changed: Record<string, unknown>[];
  /** How cells show their numbers, such as "My Water!A5": "DATE". */
  formats: Record<string, string | undefined>;
  /** When it was last changed. */
  modified: string;
  /** What you do while the next request is on its way. */
  meanwhile?: () => Promise<unknown>;
}

/** Rows and columns from 0, the last ones not included. Without columns it's about all of them. */
interface Cells { sheetId: number; startRowIndex: number; endRowIndex?: number; startColumnIndex?: number; endColumnIndex?: number }

interface TabRequest {
  addSheet?: { properties: { title: string } };
  appendDimension?: { sheetId: number; dimension: string; length: number };
  copyPaste?: { source: Cells; destination: Cells };
  repeatCell?: { range: Cells; cell: { userEnteredFormat: { numberFormat: { type: string } } } };
  updateCells?: { start: { sheetId: number; rowIndex: number; columnIndex: number }; rows: { values: { userEnteredValue: { stringValue: string } }[] }[] };
}

/** Puts it behind `fetch`. `tabs` stays yours to look at and change. */
export function fakeGoogle(tabs: Record<string, unknown[][]>): Google {
  const g: Google = { tabs, asked: [], sent: [], down: false, loseAnswer: false, wide: {}, tall: {}, changed: [], formats: {}, modified: 'm1' };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const no = (message: string) => json({ error: { message } }, 400);
  const place = (range: string) => {
    const m = range.match(/^'((?:[^']|'')*)'!([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/)!;
    const name = m[1].replace(/''/g, "'");
    return { rows: tabs[name], c0: m[2] ? num(m[2]) - 1 : 0, r0: Number(m[3] || 1), c1: m[4] ? num(m[4]) : Infinity, r1: Number(m[5] || Infinity), name };
  };
  /** Rows a tab has room for, and columns. */
  const room = (name: string) => Math.max(g.tall[name] ?? 0, tabs[name].length + 20);
  const columnsOf = (name: string) => g.wide[name] ?? 60;
  const cellAt = (name: string, row: number, column: number) => `${name}!${letters(column)}${row}`;
  const write = (range: string, values: unknown[][], raw = false) => {
    const { rows, r0, c0, name } = place(range);
    values.forEach((line, i) => line.forEach((v, k) => {
      if (v === null) return;
      while (rows.length < r0 + i) rows.push([]);
      const row = (rows[r0 - 1 + i] ??= []);
      while (row.length < c0 + k) row.push('');
      row[c0 + k] = raw ? v : typedIn(v);
      if (!raw) g.formats[cellAt(name, r0 + i, c0 + k)] ??= formatFor(v);
    }));
  };
  /** Every cell in these rows and columns. */
  const each = (c: Cells, name: string, see: (row: number, column: number) => void) => {
    for (let r = c.startRowIndex; r < (c.endRowIndex ?? room(name)); r++) for (let k = c.startColumnIndex ?? 0; k < (c.endColumnIndex ?? columnsOf(name)); k++) see(r + 1, k);
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (g.down) throw new TypeError('Failed to fetch');
    // No database here.
    if (url.startsWith('/api/')) return new Response('', { status: 404 });
    const now = g.meanwhile;
    g.meanwhile = undefined;
    await now?.();
    const u = new URL(url);
    if (url.includes('/drive/v3/files/')) return json({ modifiedTime: g.modified });
    const answer = (body: unknown) => { if (g.loseAnswer) { g.loseAnswer = false; throw new TypeError('Failed to fetch'); } return json(body); };
    const cut = (range: string) => { const { rows, r0, r1, c0, c1 } = place(range); return Array.from(rows.slice(r0 - 1, r1), (r) => Array.from(r ?? []).slice(c0, c1)); };
    const plain = (rows: unknown[][], formulas = false) => rows.map((r) => r.map((x) => (isWorked(x) ? (formulas ? x.f ?? x.v : x.v) : x ?? '')));
    /** The cells after a save, when they're asked for. A range that names only its first cell is as large as what went in. */
    const updated = (range: string, values: unknown[][], asked: unknown) => ({
      updatedRange: range,
      ...(asked ? { updatedData: { range, values: plain(cut(range.includes(':') ? range : range.replace(/!([A-Z]+)(\d+)$/, (_, c, r) => `!${c}${r}:${letters(num(c) - 2 + Math.max(...values.map((v) => v.length)))}${Number(r) + values.length - 1}`))) } } : {}),
    });
    if (u.pathname.endsWith('values:batchUpdate')) {
      const { data, includeValuesInResponse, valueInputOption } = JSON.parse(String(init!.body)) as { data: { range: string; values: unknown[][] }[]; includeValuesInResponse?: boolean; valueInputOption: string };
      if (data.some((d) => d.values.flat().includes(66.6))) return no('Invalid value');
      for (const d of data) write(d.range, d.values, valueInputOption === 'RAW');
      g.sent.push(data);
      return answer({ responses: data.map((d) => updated(d.range, d.values, includeValuesInResponse)) });
    }
    if (u.pathname.endsWith(':batchUpdate')) {
      for (const r of (JSON.parse(String(init!.body)) as { requests: TabRequest[] }).requests) {
        const named = (id: number) => Object.keys(tabs)[id - 1];
        if (r.addSheet) tabs[r.addSheet.properties.title] = [];
        if (r.appendDimension) {
          const name = named(r.appendDimension.sheetId);
          if (r.appendDimension.dimension === 'COLUMNS') g.wide[name] = columnsOf(name) + r.appendDimension.length;
          else g.tall[name] = room(name) + r.appendDimension.length;
        }
        if (r.copyPaste) {
          const [name, from] = [named(r.copyPaste.source.sheetId), r.copyPaste.source.startRowIndex + 1];
          each(r.copyPaste.destination, name, (row, column) => { g.formats[cellAt(name, row, column)] = g.formats[cellAt(name, from, column)]; });
        }
        if (r.repeatCell) {
          const name = named(r.repeatCell.range.sheetId);
          each(r.repeatCell.range, name, (row, column) => { g.formats[cellAt(name, row, column)] = r.repeatCell!.cell.userEnteredFormat.numberFormat.type; });
        }
        if (r.updateCells) {
          const { sheetId, rowIndex, columnIndex } = r.updateCells.start;
          if (columnIndex >= columnsOf(named(sheetId))) return no('Attempting to write past the edge');
          write(`${quoted(named(sheetId))}!${letters(columnIndex)}${rowIndex + 1}`, r.updateCells.rows.map((x) => x.values.map((v) => v.userEnteredValue.stringValue)));
        }
        g.changed.push(r as Record<string, unknown>);
      }
      return json({});
    }
    if (u.pathname.endsWith(':append')) {
      const range = decodeURIComponent(u.pathname.split('/values/')[1].replace(/:append$/, ''));
      const { rows, c0, c1, name } = place(range);
      if (!rows) return no(`Unable to parse range: ${range}`);
      const { values } = JSON.parse(String(init!.body)) as { values: unknown[][] };
      let last = rows.length;
      while (last && !(rows[last - 1] ?? []).slice(c0, c1).some((v) => v != null && v !== '')) last--;
      if (u.searchParams.get('insertDataOption') === 'INSERT_ROWS') {
        rows.splice(last, 0, ...values.map(() => []));
        // New rows look like the one above them.
        for (let i = 1; last && i <= values.length; i++) for (let k = 0; k < columnsOf(name); k++) g.formats[cellAt(name, last + i, k)] = g.formats[cellAt(name, last, k)];
      }
      // As the real one does: the rows go under the last block of cells in the range, from its first column.
      let start = c0;
      if (last && u.searchParams.get('insertDataOption') === 'INSERT_ROWS') {
        let top = last;
        const filled = (row: number, k: number) => { const v = rows[row]?.[k]; return v != null && v !== ''; };
        const any = (row: number) => { for (let k = c0; k < Math.min(c1, columnsOf(name)); k++) if (filled(row, k)) return true; return false; };
        while (top > 1 && any(top - 2)) top--;
        const used = (k: number) => { for (let row = top - 1; row < last; row++) if (filled(row, k)) return true; return false; };
        let k = Math.min(c1, columnsOf(name)) - 1;
        while (k > c0 && !used(k)) k--;
        while (k > c0 && used(k - 1)) k--;
        start = k;
      }
      const letter = letters(start);
      write(`${quoted(name)}!${letter}${last + 1}`, values);
      g.sent.push([{ range: `${range} +`, values }]);
      const right = letters(num(letter) - 2 + Math.max(...values.map((v) => v.length)));
      return answer({ updates: updated(`${quoted(name)}!${letter}${last + 1}:${right}${last + values.length}`, values, u.searchParams.get('includeValuesInResponse')) });
    }
    const ranges = u.searchParams.getAll('ranges');
    if (!ranges.length) return json({ sheets: Object.keys(tabs).map((title, i) => ({ properties: { sheetId: i + 1, title, gridProperties: { rowCount: room(title), columnCount: columnsOf(title) } } })) });
    g.asked.push(ranges);
    const bad = ranges.find((r) => !place(r).rows || place(r).r0 > room(place(r).name));
    if (bad) return no(place(bad).rows ? `Range (${bad}) exceeds grid limits. Max rows: ${room(place(bad).name)}` : `Unable to parse range: ${bad}`);
    if (u.pathname.endsWith('values:batchGet')) {
      const formulas = u.searchParams.get('valueRenderOption') === 'FORMULA';
      return json({ valueRanges: ranges.map((range) => ({ range, values: plain(cut(range), formulas) })) });
    }
    const value = (v: unknown) => (typeof v === 'number' ? { numberValue: v } : typeof v === 'boolean' ? { boolValue: v } : { stringValue: String(v) });
    const look = (type: string | undefined) => (type ? { effectiveFormat: { numberFormat: { type } } } : {});
    return json({ sheets: [{ data: ranges.map((range) => {
      const { name, rows, r0, r1, c0, c1 } = place(range);
      const cell = (r: number, c: number) => {
        const x = rows[r - 1]?.[c];
        return { ...look(g.formats[cellAt(name, r, c)]), ...(isWorked(x)
          ? { ...(x.f ? { userEnteredValue: { formulaValue: x.f } } : {}), ...(x.v === '' ? {} : { effectiveValue: value(x.v) }) }
          : x == null || x === '' ? {} : { userEnteredValue: value(x), effectiveValue: value(x) }) };
      };
      // Also the blank ones: those can have a format too.
      return { rowData: Array.from({ length: Math.min(r1, room(name)) - r0 + 1 }, (_, i) => ({ values: Array.from({ length: Math.min(c1, columnsOf(name)) - c0 }, (_, k) => cell(r0 + i, c0 + k)) })) };
    }) }] });
  }));
  return g;
}
