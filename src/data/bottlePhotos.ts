import { del, get, set } from 'idb-keyval';

// Label photos for bottles. For now they stay on this device only (in the
// app's own storage), never in the sheet and never in the code repository.
// Everything goes through this small interface so a Google Drive store can be
// swapped in later without touching the pages.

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

export const photoStore: PhotoStore = devicePhotos;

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
