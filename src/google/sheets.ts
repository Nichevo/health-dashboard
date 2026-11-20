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

/** Waits after a "too many requests" answer: Retry-After if given, else 5 s, 15 s, 40 s. */
const BACKOFF_MS = [5_000, 15_000, 40_000];

/** True for Google's per-minute quota answer, which a short wait fixes. */
export const isQuotaError = (e: unknown) => e instanceof SheetsError && e.status === 429;

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const kind = (init.method ?? 'GET').toUpperCase() === 'GET' ? 'read' : 'write';
  const send = async () => {
    await pace(kind);
    return fetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${await getToken(false)}`, 'Content-Type': 'application/json' },
    });
  };
  let res = await send();
  for (let i = 0; (res.status === 429 || res.status === 503) && i < BACKOFF_MS.length; i++) {
    const after = Number(res.headers.get('Retry-After'));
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
      const body = await res.json();
      msg = body?.error?.message ?? msg;
    } catch { /* keep default */ }
    throw new SheetsError(msg, res.status);
  }
  return res.json() as Promise<T>;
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

export async function batchUpdateValues(id: string, data: { range: string; values: unknown[][] }[]): Promise<void> {
  if (!data.length) return;
  await call(`${BASE}/${encodeURIComponent(id)}/values:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }),
  });
}

/** Appends rows after the last row with data; returns the A1 range written. */
export async function append(id: string, range: string, values: unknown[][]): Promise<string> {
  const r = await call<{ updates: { updatedRange: string } }>(
    `${BASE}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}:append?${q({ valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS' })}`,
    { method: 'POST', body: JSON.stringify({ values }) },
  );
  return r.updates.updatedRange;
}

export async function sheetTitles(id: string): Promise<string[]> {
  const r = await call<{ sheets: { properties: { title: string } }[] }>(
    `${BASE}/${encodeURIComponent(id)}?${q({ fields: 'sheets.properties.title' })}`,
  );
  return r.sheets.map((s) => s.properties.title);
}

/**
 * The tab names plus the shown text of one range, in a single request
 * (spreadsheets.get with grid data trimmed to formatted values). Saves the
 * separate titles call a refresh used to make.
 */
export async function titlesAndText(id: string, tabName: string, a1: string): Promise<{ titles: string[]; values: string[][] }> {
  type Cell = { formattedValue?: string };
  const r = await call<{ sheets: { properties: { title: string }; data?: { rowData?: { values?: Cell[] }[] }[] }[] }>(
    `${BASE}/${encodeURIComponent(id)}?${q({ ranges: `${tab(tabName)}!${a1}`, includeGridData: 'true', fields: 'sheets(properties(title),data(rowData(values(formattedValue))))' })}`,
  );
  const titles = r.sheets.map((s) => s.properties.title);
  const rows = r.sheets.find((s) => s.properties.title === tabName)?.data?.[0]?.rowData ?? [];
  const values = rows.map((row) => {
    const cells = (row.values ?? []).map((c) => c.formattedValue ?? '');
    while (cells.length && cells[cells.length - 1] === '') cells.pop();
    return cells;
  });
  while (values.length && !values[values.length - 1].length) values.pop();
  return { titles, values };
}

export async function addTab(id: string, title: string): Promise<void> {
  await call(`${BASE}/${encodeURIComponent(id)}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }),
  });
}

/** Makes a tab at least `columns` wide (and `rows` tall), so writes past its edge don't fail. */
export async function ensureColumns(id: string, title: string, columns: number, rows = 0): Promise<void> {
  const r = await call<{ sheets: { properties: { sheetId: number; title: string; gridProperties?: { columnCount?: number; rowCount?: number } } }[] }>(
    `${BASE}/${encodeURIComponent(id)}?${q({ fields: 'sheets.properties(sheetId,title,gridProperties(columnCount,rowCount))' })}`,
  );
  const p = r.sheets.find((s) => s.properties.title === title)?.properties;
  if (!p) return;
  const haveC = p.gridProperties?.columnCount ?? 0;
  const haveR = p.gridProperties?.rowCount ?? 0;
  const requests: unknown[] = [];
  if (haveC < columns) requests.push({ appendDimension: { sheetId: p.sheetId, dimension: 'COLUMNS', length: columns - haveC } });
  if (haveR < rows) requests.push({ appendDimension: { sheetId: p.sheetId, dimension: 'ROWS', length: rows - haveR } });
  if (!requests.length) return;
  await call(`${BASE}/${encodeURIComponent(id)}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests }) });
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
