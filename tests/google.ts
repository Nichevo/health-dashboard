import { vi } from 'vitest';
import { isoToSerial } from '../src/data/dates';

// A made-up Google Sheets that can be written to, for the tests of what the
// Data page saves. It turns what it gets into numbers, dates and percentages
// as the real one does, and tells which cells it works out itself.

/** A cell with a formula, or one that a formula elsewhere fills in. */
export interface Worked { v: unknown; f?: string }
const isWorked = (x: unknown): x is Worked => !!x && typeof x === 'object';

const num = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const letters = (i: number): string => (i < 26 ? '' : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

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
  /** Columns each tab has room for, 60 unless it says otherwise. */
  wide: Record<string, number>;
  /** Changes to the tabs themselves, such as new columns. */
  changed: Record<string, unknown>[];
  /** What you do while the next request is on its way. */
  meanwhile?: () => Promise<unknown>;
}

interface TabRequest {
  addSheet?: { properties: { title: string } };
  appendDimension?: { sheetId: number; dimension: string; length: number };
  updateCells?: { start: { sheetId: number; rowIndex: number; columnIndex: number }; rows: { values: { userEnteredValue: { stringValue: string } }[] }[] };
}

/** Puts it behind `fetch`. `tabs` stays yours to look at and change. */
export function fakeGoogle(tabs: Record<string, unknown[][]>): Google {
  const g: Google = { tabs, asked: [], sent: [], down: false, loseAnswer: false, wide: {}, changed: [] };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const no = (message: string) => json({ error: { message } }, 400);
  const place = (range: string) => {
    const m = range.match(/^'((?:[^']|'')*)'!([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/)!;
    return { rows: tabs[m[1].replace(/''/g, "'")], c0: m[2] ? num(m[2]) - 1 : 0, r0: Number(m[3] || 1), c1: m[4] ? num(m[4]) : Infinity, r1: Number(m[5] || Infinity), name: m[1] };
  };
  /** Rows a tab has room for, and columns. */
  const room = (rows: unknown[][]) => rows.length + 20;
  const columnsOf = (name: string) => g.wide[name] ?? 60;
  const write = (range: string, values: unknown[][]) => {
    const { rows, r0, c0 } = place(range);
    values.forEach((line, i) => line.forEach((v, k) => {
      if (v === null) return;
      while (rows.length < r0 + i) rows.push([]);
      const row = (rows[r0 - 1 + i] ??= []);
      while (row.length < c0 + k) row.push('');
      row[c0 + k] = typedIn(v);
    }));
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (g.down) throw new TypeError('Failed to fetch');
    // No database here.
    if (url.startsWith('/api/')) return new Response('', { status: 404 });
    const now = g.meanwhile;
    g.meanwhile = undefined;
    await now?.();
    const u = new URL(url);
    if (url.includes('/drive/v3/files/')) return json({ modifiedTime: 'm1' });
    const answer = (body: unknown) => { if (g.loseAnswer) { g.loseAnswer = false; throw new TypeError('Failed to fetch'); } return json(body); };
    const cut = (range: string) => { const { rows, r0, r1, c0, c1 } = place(range); return Array.from(rows.slice(r0 - 1, r1), (r) => Array.from(r ?? []).slice(c0, c1)); };
    const plain = (rows: unknown[][], formulas = false) => rows.map((r) => r.map((x) => (isWorked(x) ? (formulas ? x.f ?? x.v : x.v) : x ?? '')));
    /** The cells after a save, when they're asked for. A range that names only its first cell is as large as what went in. */
    const updated = (range: string, values: unknown[][], asked: unknown) => ({
      updatedRange: range,
      ...(asked ? { updatedData: { range, values: plain(cut(range.includes(':') ? range : range.replace(/!([A-Z]+)(\d+)$/, (_, c, r) => `!${c}${r}:${letters(num(c) - 2 + Math.max(...values.map((v) => v.length)))}${Number(r) + values.length - 1}`))) } } : {}),
    });
    if (u.pathname.endsWith('values:batchUpdate')) {
      const { data, includeValuesInResponse } = JSON.parse(String(init!.body)) as { data: { range: string; values: unknown[][] }[]; includeValuesInResponse?: boolean };
      if (data.some((d) => d.values.flat().includes(66.6))) return no('Invalid value');
      for (const d of data) write(d.range, d.values);
      g.sent.push(data);
      return answer({ responses: data.map((d) => updated(d.range, d.values, includeValuesInResponse)) });
    }
    if (u.pathname.endsWith(':batchUpdate')) {
      for (const r of (JSON.parse(String(init!.body)) as { requests: TabRequest[] }).requests) {
        const named = (id: number) => Object.keys(tabs)[id - 1];
        if (r.addSheet) tabs[r.addSheet.properties.title] = [];
        if (r.appendDimension?.dimension === 'COLUMNS') g.wide[named(r.appendDimension.sheetId)] = columnsOf(named(r.appendDimension.sheetId)) + r.appendDimension.length;
        if (r.updateCells) {
          const { sheetId, rowIndex, columnIndex } = r.updateCells.start;
          if (columnIndex >= columnsOf(named(sheetId))) return no('Attempting to write past the edge');
          write(`'${named(sheetId)}'!${letters(columnIndex)}${rowIndex + 1}`, r.updateCells.rows.map((x) => x.values.map((v) => v.userEnteredValue.stringValue)));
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
      if (u.searchParams.get('insertDataOption') === 'INSERT_ROWS') rows.splice(last, 0, ...values.map(() => []));
      const letter = range.match(/!([A-Z]+)/)![1];
      write(`'${name}'!${letter}${last + 1}`, values);
      g.sent.push([{ range: `${range} +`, values }]);
      const right = letters(num(letter) - 2 + Math.max(...values.map((v) => v.length)));
      return answer({ updates: updated(`'${name}'!${letter}${last + 1}:${right}${last + values.length}`, values, u.searchParams.get('includeValuesInResponse')) });
    }
    const ranges = u.searchParams.getAll('ranges');
    if (!ranges.length) return json({ sheets: Object.keys(tabs).map((title, i) => ({ properties: { sheetId: i + 1, title, gridProperties: { rowCount: room(tabs[title]), columnCount: columnsOf(title) } } })) });
    g.asked.push(ranges);
    const bad = ranges.find((r) => !place(r).rows || place(r).r0 > room(place(r).rows));
    if (bad) return no(place(bad).rows ? `Range (${bad}) exceeds grid limits. Max rows: ${room(place(bad).rows)}` : `Unable to parse range: ${bad}`);
    if (u.pathname.endsWith('values:batchGet')) {
      const formulas = u.searchParams.get('valueRenderOption') === 'FORMULA';
      return json({ valueRanges: ranges.map((range) => ({ range, values: plain(cut(range), formulas) })) });
    }
    const value = (v: unknown) => (typeof v === 'number' ? { numberValue: v } : typeof v === 'boolean' ? { boolValue: v } : { stringValue: String(v) });
    return json({ sheets: [{ data: ranges.map((range) => ({ rowData: cut(range).map((r) => ({ values: r.map((x) => (isWorked(x)
      ? { ...(x.f ? { userEnteredValue: { formulaValue: x.f } } : {}), ...(x.v === '' ? {} : { effectiveValue: value(x.v) }) }
      : x == null || x === '' ? {} : { userEnteredValue: value(x), effectiveValue: value(x) })) })) })) }] });
  }));
  return g;
}
