// Client side of AI label reading. The work happens in the Cloudflare Pages
// Function at /api/bottle-read, which holds the API key; this file only sends a
// photo or a product link and maps the answer onto the new-bottle form.

import { countsAsFor } from '../calc/label';
import { normUnit } from './supplements';

const PATH = '/api/bottle-read';

export interface AiRead {
  name: string;
  per: string;
  size: number;
  expires: string;
  price: string;
  ingredients: { ingredient: string; amount: number; unit: string; counts_as: string; part_of_total: boolean }[];
  unsure: string[];
}

/** What the form gets: the same shape the label parser gives, plus cost and notes. */
export interface AiFill {
  name: string;
  per: string;
  size: number | null;
  expires: string;
  cost: number | null;
  ings: { ingredient: string; amount: number; unit: string; countsAs: string; part?: boolean }[];
  unsure: string[];
}

let status: Promise<boolean> | null = null;

/** True when the helper is deployed and has an API key. Asked once per app load. */
export function aiReadingOn(): Promise<boolean> {
  status ??= fetch(PATH, { credentials: 'same-origin', cache: 'no-store' })
    .then(async (r) => r.ok && ((await r.json()) as { on?: boolean }).on === true)
    .catch(() => false);
  return status;
}

export async function aiRead(input: { image?: string; front?: string; url?: string }): Promise<AiRead> {
  const r = await fetch(PATH, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  let body: { read?: AiRead; error?: string } = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  if (!r.ok || !body.read) throw new Error(body.error ?? `The helper answered ${r.status}.`);
  return body.read;
}

const isoDate = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '');

/** Maps the AI's answer to form values. Your own supplement names win for "counts as". */
export function aiToFill(r: AiRead, known: string[] = []): AiFill {
  const ings = (r.ingredients ?? [])
    .filter((g) => g.ingredient?.trim() && Number(g.amount) > 0)
    .map((g) => {
      const mine = countsAsFor(g.counts_as || g.ingredient, known);
      const hit = known.find((n) => n.toLowerCase() === mine.toLowerCase());
      return {
        ingredient: g.ingredient.trim(),
        amount: Number(g.amount),
        unit: normUnit(g.unit) || g.unit || 'mg',
        countsAs: hit ?? (g.counts_as?.trim() || mine),
        ...(g.part_of_total ? { part: true } : {}),
      };
    });
  const price = Number(String(r.price ?? '').replace(/[^\d.]/g, ''));
  return {
    name: (r.name ?? '').trim(),
    per: r.per || 'capsule',
    size: r.size > 0 ? Math.round(r.size) : null,
    expires: isoDate(r.expires ?? ''),
    cost: price > 0 ? price : null,
    ings,
    unsure: (r.unsure ?? []).filter((s) => s.trim()),
  };
}
