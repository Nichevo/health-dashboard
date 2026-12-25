import { noteEntered } from '../data/entered';
import { columnLetter } from '../data/headers';
import { NeedsSignIn, dropToken, getToken } from './auth';

// Thin wrapper over the Sheets REST API v4, called straight from the browser
// with the user's own token. No server sits in between.

const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export class SheetsError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// Google allows about 60 read requests and 60 write requests a minute per
// user. The app paces itself under that (a sliding one-minute window per kind)
// and, if Google still answers "too many requests", waits and tries again.
export const LIMIT_PER_MINUTE = 45;
const WINDOW_MS = 60_000;
const sent: Record<'read' | 'write', number[]> = { read: [], write: [] };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Waits until one more request of this kind fits in the last minute's budget. */
async function pace(kind: 'read' | 'write'): Promise<void> {
  for (;;) {
    const t = Date.now();
    const list = sent[kind];
    while (list.length && t - list[0] >= WINDOW_MS) list.shift();
    if (list.length < LIMIT_PER_MINUTE) {
      list.push(t);
      return;
    }
    await sleep(WINDOW_MS - (t - list[0]) + 50);
  }
}

/** Requests made in the last minute, by kind (for tests and the status line). */
export function recentRequests(kind: 'read' | 'write'): number {
  const t = Date.now();
  return sent[kind].filter((x) => t - x < WINDOW_MS).length;
}

/** Characters of answers to read requests so far, to show how big a refresh was. */
let bytesRead = 0;
export const readSoFar = () => bytesRead;

/**
 * The first row the app itself wrote to, per tab, since the last read. A quick
 * refresh reads each tab from there down, so the app's own edits to older rows
 * show straight away. Appends land at the end, which a quick refresh reads anyway.
 */
const written = new Map<string, { row: number; no: number }>();
let writes = 0;
export function noteWritten(a1: string): void {
  const m = a1.match(/^'((?:[^']|'')*)'!\$?[A-Z]*\$?(\d*)/);
  if (!m) return;
  const name = m[1].replace(/''/g, "'");
  const row = m[2] ? Number(m[2]) : 1;
  written.set(name, { row: Math.min(written.get(name)?.row ?? Infinity, row), no: ++writes });
}
/** The rows written per tab since the last read, and how many writes there have been: give both back to `clearWritten` once they're read. */
export const writtenRows = () => ({ rows: new Map([...written].map(([name, w]) => [name, w.row])), upTo: writes });
/** Forgets the rows a read has picked up. A tab written to while that read was going on is read again next time. */
export const clearWritten = ({ rows, upTo }: ReturnType<typeof writtenRows>) => {
  for (const name of rows.keys()) if ((written.get(name)?.no ?? Infinity) <= upTo) written.delete(name);
};

/** Waits after a "too many requests" answer: Retry-After if given, else 5 s, 15 s, 40 s. */
const BACKOFF_MS = [5_000, 15_000, 40_000];

/** True for Google's per-minute quota answer, which a short wait fixes. */
export const isQuotaError = (e: unknown) => e instanceof SheetsError && e.status === 429;

/**
 * How long one request may take, answer included. A phone that sleeps or loses
 * signal mid-request can leave a fetch waiting forever; this ends it so a save
 * or refresh never sits on "Saving…" for good.
 */
export const REQUEST_TIMEOUT_MS = 60_000;

/** Google didn't answer in time (the request may or may not have reached it). */
export class SheetsTimeout extends Error {
  constructor() {
    super('Google Sheets did not answer in time. Check your connection and try again.');
  }
}

interface Answer {
  status: number;
  ok: boolean;
  retryAfter: number;
  text: string;
}

/** One request with a time limit, read to the end. */
async function fetchAnswer(url: string, init: RequestInit, ms: number): Promise<Answer> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal });
    const text = await res.text();
    return { status: res.status, ok: res.ok, retryAfter: Number(res.headers.get('Retry-After')), text };
  } catch (e) {
    if (ctl.signal.aborted) throw new SheetsTimeout();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const kind = (init.method ?? 'GET').toUpperCase() === 'GET' ? 'read' : 'write';
  const send = async () => {
    await pace(kind);
    const token = await getToken(false);
    return fetchAnswer(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    }, REQUEST_TIMEOUT_MS);
  };
  let res = await send();
  if (kind === 'read') bytesRead += res.text.length;
  for (let i = 0; (res.status === 429 || res.status === 503) && i < BACKOFF_MS.length; i++) {
    const after = res.retryAfter;
    await sleep(after > 0 ? Math.min(after * 1000, 60_000) : BACKOFF_MS[i]);
    res = await send();
  }
  if (res.status === 401) {
    // Expired or revoked early: forget it and get a fresh one quietly if the
    // server can (getToken throws NeedsSignIn when a tap is needed).
    dropToken();
    res = await send();
    if (res.status === 401) {
      dropToken();
      throw new NeedsSignIn();
    }
  }
  if (!res.ok) {
    let msg = `Google Sheets error ${res.status}`;
    try {
      const body = JSON.parse(res.text);
      msg = body?.error?.message ?? msg;
    } catch { /* keep default */ }
    throw new SheetsError(msg, res.status);
  }
  return JSON.parse(res.text) as T;
}

const q = (o: Record<string, string | string[]>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
  return p.toString();
};

export type Render = 'FORMATTED_VALUE' | 'UNFORMATTED_VALUE' | 'FORMULA';

export interface ValueRange {
  range: string;
  values?: unknown[][];
}

/** Quotes a tab name for A1 notation: Oura Daily -> 'Oura Daily'. */
export const tab = (name: string) => `'${name.replace(/'/g, "''")}'`;

export async function batchGet(id: string, ranges: string[], render: Render = 'UNFORMATTED_VALUE'): Promise<ValueRange[]> {
  if (!ranges.length) return [];
  const r = await call<{ valueRanges: ValueRange[] }>(
    `${BASE}/${encodeURIComponent(id)}/values:batchGet?${q({ ranges, valueRenderOption: render, dateTimeRenderOption: 'SERIAL_NUMBER', majorDimension: 'ROWS' })}`,
  );
  return r.valueRanges ?? [];
}

/** Asks for the cells back as they are after a save, in the way a refresh reads them. */
const ANSWER = { includeValuesInResponse: true, responseValueRenderOption: 'UNFORMATTED_VALUE', responseDateTimeRenderOption: 'SERIAL_NUMBER' };
interface Updated { updatedRange?: string; updatedData?: { values?: unknown[][] } }

export async function batchUpdateValues(id: string, data: { range: string; values: unknown[][] }[]): Promise<void> {
  if (!data.length) return;
  const note = () => { for (const d of data) noteWritten(d.range); };
  note();
  const { responses } = await call<{ responses?: Updated[] }>(`${BASE}/${encodeURIComponent(id)}/values:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data, ...ANSWER }),
  });
  // Again now that it's in: a refresh that started while this was under way may have read the old values.
  note();
  data.forEach((d, i) => { const now = responses?.[i]?.updatedData; if (now) noteEntered(d.range, d.values, now.values ?? []); });
}

/** "'Log'!A:K" as "'Log'!A:A". */
const firstColumn = (range: string) => range.replace(/!([A-Z]+):[A-Z]+$/, '!$1:$1');

/**
 * Appends rows after the last row with data; returns the A1 range written.
 * `insert` makes new rows for them. Without it they go in the empty rows below,
 * which leaves a table beside this one alone.
 */
export async function append(id: string, range: string, values: unknown[][], insert = true): Promise<string> {
  // Google puts new rows under the last block of cells it finds in the range, starting at
  // that block's first column. After a blank row, an empty column splits a table into two
  // blocks, and the rows would land too far to the right. Looking down only the first
  // column, they always start there.
  if (insert) range = firstColumn(range);
  const { updates } = await call<{ updates: Updated & { updatedRange: string } }>(
    `${BASE}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}:append?${q({ valueInputOption: 'USER_ENTERED', insertDataOption: insert ? 'INSERT_ROWS' : 'OVERWRITE', ...ANSWER, includeValuesInResponse: 'true' })}`,
    { method: 'POST', body: JSON.stringify({ values }) },
  );
  // With a gap in front it isn't certain which column the answer starts at.
  if (updates.updatedData && values.every((line) => line[0] != null)) noteEntered(updates.updatedRange, values, updates.updatedData.values ?? []);
  return updates.updatedRange;
}

/** One cell, and where what it holds comes from. */
export interface OwnCell {
  v: string | number | null;
  /** Worked out by the sheet: a formula, or filled in by one in another cell. Never to be written over. */
  auto?: 'formula' | 'filled';
  /** Google's kind of number format: DATE, PERCENT… */
  format?: string;
}

interface CellValue { numberValue?: number; stringValue?: string; boolValue?: boolean; formulaValue?: string; errorValue?: { type?: string } }
/** A day that is written as a formula, as healthsync does it. The sheet doesn't work anything out there. */
const JUST_A_DAY = /^=DATE\(\d+,\s*\d+,\s*\d+\)$/i;
const plainValue = (v: CellValue | undefined) => v?.numberValue ?? v?.stringValue ?? (v?.boolValue != null ? String(v.boolValue).toUpperCase() : v?.errorValue ? `#${v.errorValue.type ?? 'ERROR'}` : null);

/**
 * The cells of some ranges of one tab, a list of rows per range. Unlike the
 * plain values, this tells which cells the sheet works out itself, also those
 * that a formula elsewhere fills in: writing in one of those breaks the formula.
 */
export async function ownCells(id: string, ranges: string[]): Promise<OwnCell[][][]> {
  if (!ranges.length) return [];
  type Row = { values?: { userEnteredValue?: CellValue; effectiveValue?: CellValue; effectiveFormat?: { numberFormat?: { type?: string } } }[] };
  const r = await call<{ sheets?: { data?: { rowData?: Row[] }[] }[] }>(
    `${BASE}/${encodeURIComponent(id)}?${q({ ranges, fields: ['userEnteredValue', 'effectiveValue', 'effectiveFormat.numberFormat.type'].map((f) => `sheets.data.rowData.values.${f}`).join(',') })}`,
  );
  const data = r.sheets?.[0]?.data ?? [];
  return ranges.map((_, i) => (data[i]?.rowData ?? []).map((row) => (row.values ?? []).map((c): OwnCell => {
    const formula = c.userEnteredValue?.formulaValue;
    const auto = formula != null && !JUST_A_DAY.test(formula) ? 'formula' : !c.userEnteredValue && c.effectiveValue ? 'filled' : undefined;
    const format = c.effectiveFormat?.numberFormat?.type;
    return { v: plainValue(auto || formula != null ? c.effectiveValue : c.userEnteredValue), ...(auto ? { auto } : {}), ...(format ? { format } : {}) };
  })));
}

/**
 * When the spreadsheet last changed (by anyone: the app, the device feeds or a
 * hand edit), from Drive with the read-only access the app already has. A
 * different Google quota from Sheets. Undefined when Drive doesn't answer.
 */
export async function sheetModified(id: string): Promise<string | undefined> {
  try {
    const token = await getToken(false);
    const res = await fetchAnswer(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=modifiedTime`, { headers: { Authorization: `Bearer ${token}` } }, 15_000);
    if (!res.ok) return undefined;
    return (JSON.parse(res.text) as { modifiedTime?: string }).modifiedTime;
  } catch {
    return undefined;
  }
}

export async function sheetTitles(id: string): Promise<string[]> {
  const r = await call<{ sheets: { properties: { title: string } }[] }>(
    `${BASE}/${encodeURIComponent(id)}?${q({ fields: 'sheets.properties.title' })}`,
  );
  return r.sheets.map((s) => s.properties.title);
}

/** Every tab with its size and its number at Google, in the sheet's order. */
export async function sheetSizes(id: string): Promise<{ id: number; title: string; rows: number; columns: number }[]> {
  const r = await call<{ sheets: { properties: TabProperties }[] }>(
    `${BASE}/${encodeURIComponent(id)}?${q({ fields: 'sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))' })}`,
  );
  // Tabs that hold only a chart have no grid.
  return r.sheets.map((s) => ({ id: s.properties.sheetId, title: s.properties.title, rows: s.properties.gridProperties?.rowCount ?? 0, columns: s.properties.gridProperties?.columnCount ?? 0 }));
}

export async function addTab(id: string, title: string): Promise<void> {
  await change(id, [{ addSheet: { properties: { title } } }]);
}

interface TabProperties { sheetId: number; title: string; gridProperties?: { columnCount?: number; rowCount?: number } }

async function tabProperties(id: string, title: string): Promise<TabProperties | undefined> {
  const r = await call<{ sheets: { properties: TabProperties }[] }>(
    `${BASE}/${encodeURIComponent(id)}?${q({ fields: 'sheets.properties(sheetId,title,gridProperties(columnCount,rowCount))' })}`,
  );
  return r.sheets.find((s) => s.properties.title === title)?.properties;
}

/** Changes to the spreadsheet itself, such as its size and formats. All of them are done, or none. */
const change = (id: string, requests: unknown[]) => call(`${BASE}/${encodeURIComponent(id)}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests }) });

/** Makes a tab at least `columns` wide (and `rows` tall), so writes past its edge don't fail. */
export async function ensureColumns(id: string, title: string, columns: number, rows = 0): Promise<void> {
  const p = await tabProperties(id, title);
  if (!p) return;
  const haveC = p.gridProperties?.columnCount ?? 0;
  const haveR = p.gridProperties?.rowCount ?? 0;
  const requests: unknown[] = [];
  if (haveC < columns) requests.push({ appendDimension: { sheetId: p.sheetId, dimension: 'COLUMNS', length: columns - haveC } });
  if (haveR < rows) requests.push({ appendDimension: { sheetId: p.sheetId, dimension: 'ROWS', length: rows - haveR } });
  if (requests.length) await change(id, requests);
}

/** Puts values in cells as they are: text stays text, also when it looks like a date or a number. null leaves a cell alone. */
export async function putValues(id: string, data: { range: string; values: unknown[][] }[]): Promise<void> {
  if (data.length) await call(`${BASE}/${encodeURIComponent(id)}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
}

/** How the app shows days, times and shares of 100 in cells it makes itself. */
export const PATTERNS = { DATE: 'yyyy-mm-dd', TIME: 'hh:mm', DATE_TIME: 'yyyy-mm-dd hh:mm', PERCENT: '0.0%' } as const;

/** How rows from–to of a tab (its number at Google) should look: as the row above them, or one column of them as a kind of number. */
export type Look = { tab: number; from: number; to: number } & ({ column?: undefined } | { column: number; format: keyof typeof PATTERNS });

export async function setLooks(id: string, looks: Look[]): Promise<void> {
  const rows = (l: Look, from = l.from, to = l.to) => ({ sheetId: l.tab, startRowIndex: from - 1, endRowIndex: to });
  if (looks.length) await change(id, looks.map((l) => (l.column === undefined
    ? { copyPaste: { source: rows(l, l.from - 1, l.from - 1), destination: rows(l), pasteType: 'PASTE_FORMAT' } }
    : { repeatCell: { range: { ...rows(l), startColumnIndex: l.column, endColumnIndex: l.column + 1 }, cell: { userEnteredFormat: { numberFormat: { type: l.format, pattern: PATTERNS[l.format] } } }, fields: 'userEnteredFormat.numberFormat' } })));
}

/** A new column to the right of everything on a tab. */
export interface NewColumn {
  /** Its place, from 0: one past the last column in use, as you saw it. */
  index: number;
  /** Rows above the first one with data. The last of them has the headings. */
  head: number;
  name: string;
  /** What to write in the top row, over the heading. */
  band?: string;
  /** How its cells show what's in them. */
  format?: { type: 'DATE' | 'TIME' | 'PERCENT'; pattern: string };
}

/** Puts a new column in at the far right, so nothing else on the tab moves. False when something is there already. */
export async function addColumn(id: string, title: string, { index, head, name, band, format }: NewColumn): Promise<boolean> {
  const p = await tabProperties(id, title);
  if (!p) throw new Error(`Your sheet has no tab “${title}” any more.`);
  const width = p.gridProperties?.columnCount ?? 0;
  if (width > index) {
    const [there] = await batchGet(id, [`${tab(title)}!${columnLetter(index)}1:${columnLetter(width - 1)}`]);
    if ((there?.values ?? []).some((r) => r.some((v) => v != null && v !== ''))) return false;
  }
  const cells = (from: number, to: number | undefined, column: number) => ({ sheetId: p.sheetId, startRowIndex: from, ...(to == null ? {} : { endRowIndex: to }), startColumnIndex: column, endColumnIndex: column + 1 });
  const write = (rowIndex: number, words: string) => ({ updateCells: { start: { sheetId: p.sheetId, rowIndex, columnIndex: index }, rows: [{ values: [{ userEnteredValue: { stringValue: words } }] }], fields: 'userEnteredValue' } });
  await change(id, [
    ...(width <= index ? [{ appendDimension: { sheetId: p.sheetId, dimension: 'COLUMNS', length: index + 1 - width } }] : []),
    // Its heading looks like the one beside it.
    ...(index > 0 ? [{ copyPaste: { source: cells(head - 1, head, index - 1), destination: cells(head - 1, head, index), pasteType: 'PASTE_FORMAT' } }] : []),
    write(head - 1, name),
    ...(band ? [write(0, band)] : []),
    ...(format ? [{ repeatCell: { range: cells(head, undefined, index), cell: { userEnteredFormat: { numberFormat: format } }, fields: 'userEnteredFormat.numberFormat' } }] : []),
  ]);
  return true;
}

/** Pulls the spreadsheet ID out of a pasted Google Sheets link (or returns a bare ID). */
export function parseSheetId(input: string): string | null {
  const t = input.trim();
  const m = t.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : null;
}

/** "Tracking!D2070" style row number from an A1 range like "Tracking!A2070:A2070". */
export function rowFromRange(a1: string): number | null {
  const m = a1.match(/![A-Z]+(\d+)/);
  return m ? Number(m[1]) : null;
}
