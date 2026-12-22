import { getToken } from './auth';
import { batchGet, sheetTitles, tab } from './sheets';

// The whole health sheet as one file, for the backup. Normally an Excel file
// made by Google. Google won't make one over 10 MB, so a bigger sheet is saved
// as compressed text (JSON) with every tab's cells, formulas included.

export interface SheetFileCopy { blob: Blob; ext: 'xlsx' | 'json.gz' }

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TIMEOUT_MS = 3 * 60_000;

export async function exportSheet(sheetId: string): Promise<SheetFileCopy> {
  const t = await getToken(false);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(sheetId)}/export?mimeType=${encodeURIComponent(XLSX)}`, { headers: { Authorization: `Bearer ${t}` }, signal: ctl.signal });
    if (res.ok) return { blob: await res.blob(), ext: 'xlsx' };
    const body = await res.text();
    if (!/exportSizeLimitExceeded|too large/i.test(body)) throw new Error(`Google couldn't export the sheet (${res.status}).`);
  } catch (e) {
    if (ctl.signal.aborted) throw new Error('Google took too long to export the sheet.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
  return { blob: await asJson(sheetId), ext: 'json.gz' };
}

async function asJson(sheetId: string): Promise<Blob> {
  const tabs = await sheetTitles(sheetId);
  const out: Record<string, unknown[][]> = {};
  for (const name of tabs) out[name] = (await batchGet(sheetId, [tab(name)], 'FORMULA'))[0]?.values ?? [];
  const text = new Blob([JSON.stringify({ made: new Date().toISOString(), tabs: out })]);
  return new Response(text.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}
