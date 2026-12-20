import { NeedsSignIn, dropToken, getToken } from './auth';
// Thin wrapper over the Sheets REST API v4, called straight from the browser
// with the user's own token. No server sits in between.
const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
export class SheetsError extends Error {
    status;
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}
// Google allows about 60 read requests and 60 write requests a minute per
// user. The app paces itself under that (a sliding one-minute window per kind)
// and, if Google still answers "too many requests", waits and tries again.
export const LIMIT_PER_MINUTE = 45;
const WINDOW_MS = 60_000;
const sent = { read: [], write: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until one more request of this kind fits in the last minute's budget. */
async function pace(kind) {
    for (;;) {
        const t = Date.now();
        const list = sent[kind];
        while (list.length && t - list[0] >= WINDOW_MS)
            list.shift();
        if (list.length < LIMIT_PER_MINUTE) {
            list.push(t);
            return;
        }
        await sleep(WINDOW_MS - (t - list[0]) + 50);
    }
}
/** Requests made in the last minute, by kind (for tests and the status line). */
export function recentRequests(kind) {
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
const written = new Map();
export function noteWritten(a1) {
    const m = a1.match(/^'((?:[^']|'')*)'!\$?[A-Z]*\$?(\d*)/);
    if (!m)
        return;
    const name = m[1].replace(/''/g, "'");
    const row = m[2] ? Number(m[2]) : 1;
    written.set(name, Math.min(written.get(name) ?? Infinity, row));
}
/** The rows written per tab since the last read, emptied by the read that picks them up. */
export const writtenRows = () => new Map(written);
export const clearWritten = (names) => { for (const n of names)
    written.delete(n); };
/** Waits after a "too many requests" answer: Retry-After if given, else 5 s, 15 s, 40 s. */
const BACKOFF_MS = [5_000, 15_000, 40_000];
/** True for Google's per-minute quota answer, which a short wait fixes. */
export const isQuotaError = (e) => e instanceof SheetsError && e.status === 429;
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
/** One request with a time limit, read to the end. */
async function fetchAnswer(url, init, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
        const res = await fetch(url, { ...init, signal: ctl.signal });
        const text = await res.text();
        return { status: res.status, ok: res.ok, retryAfter: Number(res.headers.get('Retry-After')), text };
    }
    catch (e) {
        if (ctl.signal.aborted)
            throw new SheetsTimeout();
        throw e;
    }
    finally {
        clearTimeout(timer);
    }
}
async function call(url, init = {}) {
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
    if (kind === 'read')
        bytesRead += res.text.length;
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
        }
        catch { /* keep default */ }
        throw new SheetsError(msg, res.status);
    }
    return JSON.parse(res.text);
}
const q = (o) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o))
        for (const x of Array.isArray(v) ? v : [v])
            p.append(k, x);
    return p.toString();
};
/** Quotes a tab name for A1 notation: Oura Daily -> 'Oura Daily'. */
export const tab = (name) => `'${name.replace(/'/g, "''")}'`;
export async function batchGet(id, ranges, render = 'UNFORMATTED_VALUE') {
    if (!ranges.length)
        return [];
    const r = await call(`${BASE}/${encodeURIComponent(id)}/values:batchGet?${q({ ranges, valueRenderOption: render, dateTimeRenderOption: 'SERIAL_NUMBER', majorDimension: 'ROWS' })}`);
    return r.valueRanges ?? [];
}
export async function batchUpdateValues(id, data) {
    if (!data.length)
        return;
    for (const d of data)
        noteWritten(d.range);
    await call(`${BASE}/${encodeURIComponent(id)}/values:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }),
    });
}
/** Appends rows after the last row with data; returns the A1 range written. */
export async function append(id, range, values) {
    const r = await call(`${BASE}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}:append?${q({ valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS' })}`, { method: 'POST', body: JSON.stringify({ values }) });
    return r.updates.updatedRange;
}
/**
 * When the spreadsheet last changed (by anyone: the app, the device feeds or a
 * hand edit), from Drive with the read-only access the app already has. A
 * different Google quota from Sheets. Undefined when Drive doesn't answer.
 */
export async function sheetModified(id) {
    try {
        const token = await getToken(false);
        const res = await fetchAnswer(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=modifiedTime`, { headers: { Authorization: `Bearer ${token}` } }, 15_000);
        if (!res.ok)
            return undefined;
        return JSON.parse(res.text).modifiedTime;
    }
    catch {
        return undefined;
    }
}
export async function sheetTitles(id) {
    const r = await call(`${BASE}/${encodeURIComponent(id)}?${q({ fields: 'sheets.properties.title' })}`);
    return r.sheets.map((s) => s.properties.title);
}
export async function addTab(id, title) {
    await call(`${BASE}/${encodeURIComponent(id)}:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }),
    });
}
/** Makes a tab at least `columns` wide (and `rows` tall), so writes past its edge don't fail. */
export async function ensureColumns(id, title, columns, rows = 0) {
    const r = await call(`${BASE}/${encodeURIComponent(id)}?${q({ fields: 'sheets.properties(sheetId,title,gridProperties(columnCount,rowCount))' })}`);
    const p = r.sheets.find((s) => s.properties.title === title)?.properties;
    if (!p)
        return;
    const haveC = p.gridProperties?.columnCount ?? 0;
    const haveR = p.gridProperties?.rowCount ?? 0;
    const requests = [];
    if (haveC < columns)
        requests.push({ appendDimension: { sheetId: p.sheetId, dimension: 'COLUMNS', length: columns - haveC } });
    if (haveR < rows)
        requests.push({ appendDimension: { sheetId: p.sheetId, dimension: 'ROWS', length: rows - haveR } });
    if (!requests.length)
        return;
    await call(`${BASE}/${encodeURIComponent(id)}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests }) });
}
/** Pulls the spreadsheet ID out of a pasted Google Sheets link (or returns a bare ID). */
export function parseSheetId(input) {
    const t = input.trim();
    const m = t.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
    if (m)
        return m[1];
    return /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : null;
}
/** "Tracking!D2070" style row number from an A1 range like "Tracking!A2070:A2070". */
export function rowFromRange(a1) {
    const m = a1.match(/![A-Z]+(\d+)/);
    return m ? Number(m[1]) : null;
}
