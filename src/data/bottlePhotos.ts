import { del, get, set } from 'idb-keyval';
import { DRIVE_FILE_SCOPE, hasScope, signInForMoreAccess } from '../google/auth';
import { NeedsDriveAccess, driveGetPhoto, drivePutPhoto, driveRemovePhotos } from '../google/drivePhotos';

// Label photos for bottles. They live in a private folder in your own Google
// Drive, with a copy on this device for speed and offline use. Never in the
// sheet and never in the code repository. A photo taken offline (or before
// Drive access was allowed) waits on the device and uploads on the next sync.

export type PhotoSide = 'front' | 'label';

export interface PhotoStore {
  get(bottleId: string, side: PhotoSide): Promise<string | null>;
  put(bottleId: string, side: PhotoSide, dataUrl: string): Promise<void>;
  remove(bottleId: string): Promise<void>;
  /** Shown beside the photo so it's clear where it lives. */
  where: string;
}

const key = (id: string, side: PhotoSide) => `hd.bottlePhoto.${side}.${id}`;

export const devicePhotos: PhotoStore = {
  where: 'Saved on this device only',
  async get(id, side) { return (await get<string>(key(id, side)).catch(() => undefined)) ?? null; },
  async put(id, side, dataUrl) { await set(key(id, side), dataUrl); },
  async remove(id) { await Promise.all([del(key(id, 'front')), del(key(id, 'label'))]).catch(() => {}); },
};

const onDriveKey = (id: string, side: PhotoSide) => `hd.bottlePhotoOnDrive.${side}.${id}`;
const SIDES: PhotoSide[] = ['front', 'label'];
/**
 * Photos looked for on Drive and not there, with when. Kept only a minute, and
 * forgotten when the app comes back to the screen, so photos uploaded from
 * another device show up without restarting the app.
 */
const notOnDrive = new Map<string, number>();
const missingRecently = (k: string) => Date.now() - (notOnDrive.get(k) ?? 0) < 60_000;
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') notOnDrive.clear(); });

/** Drive access state for the photos card: 'need' means a tap is needed to allow it. */
export const driveState = { need: hasScope(DRIVE_FILE_SCOPE) === false };
const listeners = new Set<() => void>();
export const onDriveState = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const setNeed = (need: boolean) => { if (driveState.need !== need) { driveState.need = need; listeners.forEach((f) => f()); } };

async function upload(id: string, side: PhotoSide, dataUrl: string): Promise<boolean> {
  try {
    await drivePutPhoto(id, side, dataUrl);
    await set(onDriveKey(id, side), 1);
    setNeed(false);
    return true;
  } catch (e) {
    if (e instanceof NeedsDriveAccess) setNeed(true);
    return false;
  }
}

export const drivePhotos: PhotoStore & { sync(ids: string[], progress?: (done: number, of: number) => void): Promise<{ uploaded: number; waiting: number }> } = {
  where: 'Saved in a private folder in your Google Drive',
  async get(id, side) {
    const local = await devicePhotos.get(id, side);
    if (local) return local;
    const k = onDriveKey(id, side);
    if (missingRecently(k)) return null;
    try {
      const d = await driveGetPhoto(id, side);
      if (!d) { notOnDrive.set(k, Date.now()); return null; }
      await devicePhotos.put(id, side, d);
      await set(k, 1);
      return d;
    } catch (e) {
      if (e instanceof NeedsDriveAccess) setNeed(true);
      return null;
    }
  },
  async put(id, side, dataUrl) {
    await devicePhotos.put(id, side, dataUrl);
    await del(onDriveKey(id, side));
    notOnDrive.delete(onDriveKey(id, side));
    await upload(id, side, dataUrl);
  },
  async remove(id) {
    await devicePhotos.remove(id);
    await Promise.all(SIDES.map((s) => del(onDriveKey(id, s)))).catch(() => {});
    try { await driveRemovePhotos(id, SIDES); } catch { /* left in Drive; harmless */ }
  },
  /** Uploads photos that are only on this device (older ones, or taken offline), a few at a time. */
  async sync(ids, progress) {
    const todo: [string, PhotoSide][] = [];
    for (const id of ids) for (const side of SIDES) {
      if (await get(onDriveKey(id, side)).catch(() => 1)) continue;
      if (await devicePhotos.get(id, side)) todo.push([id, side]);
    }
    let uploaded = 0;
    let waiting = 0;
    progress?.(0, todo.length);
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const [id, side] = todo[next++];
        const local = await devicePhotos.get(id, side);
        if (local && (await upload(id, side, local))) uploaded++;
        else waiting++;
        progress?.(uploaded + waiting, todo.length);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return { uploaded, waiting };
  },
};

export const photoStore = drivePhotos;

/** From a tap: sign in again so Google can add Drive access for photos. */
export async function allowDrivePhotos(): Promise<void> {
  await signInForMoreAccess();
  notOnDrive.clear();
  setNeed(hasScope(DRIVE_FILE_SCOPE) === false);
}

/** A camera photo shrunk to a readable JPEG (long side `max` px), as a data URL. */
export async function shrinkPhoto(file: File, max = 1600): Promise<string> {
  const url = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('That photo could not be opened.'));
    i.src = url;
  });
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s);
  c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

interface DetectedText { rawValue: string; boundingBox: DOMRectReadOnly }
interface TextDetectorLike { detect(src: ImageBitmapSource): Promise<DetectedText[]> }

/** True when this browser can read text from a photo on the device itself. */
export const canReadPhotos = () => typeof window !== 'undefined' && 'TextDetector' in window;

/** Reads the label's text on the device (no upload); null when the browser can't. */
export async function readPhotoText(dataUrl: string): Promise<string | null> {
  if (!canReadPhotos()) return null;
  const Ctor = (window as unknown as { TextDetector: new () => TextDetectorLike }).TextDetector;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const found = await new Ctor().detect(img);
  // Top to bottom, then left to right, one line per detected block.
  return found
    .sort((a, b) => a.boundingBox.top - b.boundingBox.top || a.boundingBox.left - b.boundingBox.left)
    .map((t) => t.rawValue)
    .join('\n');
}
