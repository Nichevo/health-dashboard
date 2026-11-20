import { getToken } from './auth';

// Bottle photos in the user's own Google Drive, in one private folder this app
// creates ("Health dashboard bottle photos"). With the drive.file scope the
// app can only see files it made itself, nothing else in Drive. Each photo is
// found by a tag in its appProperties (a hash of the bottle id and side), so
// renaming files in Drive doesn't break anything.

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_NAME = 'Health dashboard bottle photos';

/** Drive said no: the sign-in doesn't include Drive access for this app's files yet. */
export class NeedsDriveAccess extends Error {
  constructor() {
    super('Allow Google Drive for bottle photos.');
  }
}

async function call(url: string, init: RequestInit = {}): Promise<Response> {
  const t = await getToken(false);
  const res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${t}` } });
  if (res.status === 403) throw new NeedsDriveAccess();
  if (!res.ok) throw new Error(`Google Drive answered ${res.status}.`);
  return res;
}

const list = async (q: string): Promise<{ id: string }[]> => {
  const p = new URLSearchParams({ q, fields: 'files(id)', spaces: 'drive', pageSize: '10' });
  const body = (await (await call(`${API}/files?${p}`)).json()) as { files?: { id: string }[] };
  return body.files ?? [];
};

let folderP: Promise<string> | null = null;

function folder(): Promise<string> {
  folderP ??= (async () => {
    const [f] = await list("appProperties has { key='hd' and value='bottlePhotos' } and mimeType='application/vnd.google-apps.folder' and trashed=false");
    if (f) return f.id;
    const res = await call(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', appProperties: { hd: 'bottlePhotos' } }),
    });
    return ((await res.json()) as { id: string }).id;
  })().catch((e) => { folderP = null; throw e; });
  return folderP;
}

/** A short, stable tag for one photo (Drive limits appProperties to 124 bytes). */
export async function photoTag(bottleId: string, side: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bottleId)));
  return `${side}.${[...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

const findPhoto = async (tag: string) => (await list(`appProperties has { key='hdPhoto' and value='${tag}' } and trashed=false`))[0]?.id ?? null;

function toBlob(dataUrl: string): Blob {
  const [head, data] = dataUrl.split(',', 2);
  const type = head.match(/^data:([^;]+)/)?.[1] ?? 'image/jpeg';
  const bin = atob(data ?? '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

const toDataUrl = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result));
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

export async function driveGetPhoto(bottleId: string, side: string): Promise<string | null> {
  const id = await findPhoto(await photoTag(bottleId, side));
  if (!id) return null;
  return toDataUrl(await (await call(`${API}/files/${id}?alt=media`)).blob());
}

/** Creates the photo in the folder, or replaces it when it's already there. */
export async function drivePutPhoto(bottleId: string, side: string, dataUrl: string): Promise<void> {
  const tag = await photoTag(bottleId, side);
  const blob = toBlob(dataUrl);
  const existing = await findPhoto(tag);
  if (existing) {
    await call(`${UPLOAD}/files/${existing}?uploadType=media`, { method: 'PATCH', headers: { 'content-type': blob.type }, body: blob });
    return;
  }
  const [name, opened] = bottleId.split('|');
  const meta = {
    name: `${side === 'front' ? 'Front' : 'Ingredients'} - ${name}${opened ? ` (opened ${opened})` : ''}.jpg`,
    mimeType: blob.type,
    parents: [await folder()],
    appProperties: { hdPhoto: tag },
  };
  const boundary = `hd${Math.random().toString(36).slice(2)}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${blob.type}\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ]);
  await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'content-type': `multipart/related; boundary=${boundary}` }, body });
}

export async function driveRemovePhotos(bottleId: string, sides: string[]): Promise<void> {
  for (const side of sides) {
    const id = await findPhoto(await photoTag(bottleId, side));
    if (id) await call(`${API}/files/${id}`, { method: 'DELETE' });
  }
}
