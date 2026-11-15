import { getToken } from './auth';
import { sheetTitles } from './sheets';

// Lists the user's own spreadsheets with the read-only Drive access the app
// already has, so a new device can pick the health sheet instead of pasting
// its link. Nothing is stored except the chosen sheet's ID, on this device.

export interface SheetFile {
  id: string;
  name: string;
  modified?: string;
  /** True when the sheet has a "Tracking" tab, so it's likely the health sheet. */
  hasTracking?: boolean;
}

export async function listSpreadsheets(limit = 25): Promise<SheetFile[]> {
  const t = await getToken(false);
  const q = new URLSearchParams({
    q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
    orderBy: 'viewedByMeTime desc',
    pageSize: String(limit),
    fields: 'files(id,name,modifiedTime)',
  });
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${q}`, { headers: { Authorization: `Bearer ${t}` } });
  if (!res.ok) throw new Error(`Couldn't list your sheets (Drive error ${res.status}).`);
  const body = (await res.json()) as { files?: { id: string; name: string; modifiedTime?: string }[] };
  return (body.files ?? []).map((f) => ({ id: f.id, name: f.name, modified: f.modifiedTime }));
}

/** Checks the most recent few for a Tracking tab and puts those first. */
export async function findHealthSheets(files: SheetFile[], check = 10, tabName = 'Tracking'): Promise<SheetFile[]> {
  const checked = await Promise.all(
    files.slice(0, check).map(async (f) => {
      try {
        return { ...f, hasTracking: (await sheetTitles(f.id)).includes(tabName) };
      } catch {
        return f;
      }
    }),
  );
  const all = [...checked, ...files.slice(check)];
  return [...all.filter((f) => f.hasTracking), ...all.filter((f) => !f.hasTracking)];
}
