import { getToken } from './auth';
import { sheetTitles } from './sheets';
export async function listSpreadsheets(limit = 25) {
    const t = await getToken(false);
    const q = new URLSearchParams({
        q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
        orderBy: 'viewedByMeTime desc',
        pageSize: String(limit),
        fields: 'files(id,name,modifiedTime)',
    });
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${q}`, { headers: { Authorization: `Bearer ${t}` } });
    if (!res.ok)
        throw new Error(`Couldn't list your sheets (Drive error ${res.status}).`);
    const body = (await res.json());
    return (body.files ?? []).map((f) => ({ id: f.id, name: f.name, modified: f.modifiedTime }));
}
/** Checks the most recent few for a Tracking tab and puts those first. */
export async function findHealthSheets(files, check = 10, tabName = 'Tracking') {
    const checked = await Promise.all(files.slice(0, check).map(async (f) => {
        try {
            return { ...f, hasTracking: (await sheetTitles(f.id)).includes(tabName) };
        }
        catch {
            return f;
        }
    }));
    const all = [...checked, ...files.slice(check)];
    return [...all.filter((f) => f.hasTracking), ...all.filter((f) => !f.hasTracking)];
}
