import { vi } from 'vitest';
import { fakeD1 } from './d1';

// What the tests of the dashboard's own database share: the site's server with
// a database behind it, and stand-ins for Cloudflare Access and Google Sheets.

const TEAM = 'team.example.com';
const AUD = 'aud-123';
const SITE = 'https://health.example.com';
const b64url = (b: Uint8Array | string) =>
  btoa(String.fromCharCode(...(typeof b === 'string' ? new TextEncoder().encode(b) : b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** What Access says about someone who logged in, and about a program that came in with a key (a service token). */
const PERSON = { sub: 'user-1', email: 'someone@example.com' };
const KEY = { sub: '', common_name: 'made-up.access' };
/** The id of the key that your phone has. */
export const PHONE_ID = 'made-up-phone.access';

/** Cloudflare Access: something to sign with, a login (`jwt`), and the keys of healthsync (`key`) and your phone (`phoneKey`). */
export async function accessSetup(aud = AUD) {
  const pair = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  const head = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
  const signed = async (who: object) => {
    const body = b64url(JSON.stringify({ aud: [aud], exp: Math.floor(Date.now() / 1000) + 7_200, iss: `https://${TEAM}`, ...who }));
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`)));
    return `${head}.${body}.${b64url(sig)}`;
  };
  return { jwt: await signed(PERSON), key: await signed(KEY), phoneKey: await signed({ ...KEY, common_name: PHONE_ID }), jwk };
}

export type Sheet = Record<string, unknown[][]>;

const columnOf = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
/** How long and wide a tab is: some blank rows below what's in it. */
const grid = (rows: unknown[][]) => ({ rowCount: Math.max(rows.length, 1) + 5, columnCount: 30 });

/** Google Sheets as far as the app uses it: reads several ranges of `sheet`, and says no in the same words. */
function google(sheet: Sheet, url: string): Response {
  const no = (message: string) => Response.json({ error: { code: 400, message } }, { status: 400 });
  const u = new URL(url);
  if (!u.pathname.endsWith('/values:batchGet')) return Response.json({ sheets: Object.entries(sheet).map(([title, rows]) => ({ properties: { title, gridProperties: grid(rows) } })) });
  const valueRanges = [];
  for (const range of u.searchParams.getAll('ranges')) {
    const [, quoted, c0 = 'A', r0, c1 = 'ZZ', r1] = range.match(/^'((?:[^']|'')*)'!([A-Z]+)?(\d+):([A-Z]+)?(\d*)$/)!;
    const rows = sheet[quoted.replace(/''/g, "'")];
    if (!rows) return no(`Unable to parse range: ${range}`);
    if (Number(r0) > grid(rows).rowCount) return no(`Range (${range}) exceeds grid limits. Max rows: ${grid(rows).rowCount}, max columns: 30`);
    const values = rows.slice(Number(r0) - 1, r1 ? Number(r1) : undefined).map((r) => r.slice(columnOf(c0) - 1, columnOf(c1)));
    // Rows after the last one with something in it are left off.
    while (values.length && !values[values.length - 1].length) values.pop();
    valueRanges.push(values.length ? { range, values } : { range });
  }
  return Response.json({ valueRanges });
}

/**
 * Everything `fetch` reaches: the site's own server (with its database),
 * Access's keys and Google Sheets. `calls` are the requests to the server,
 * `asked` the ranges in each request to Google.
 */
export async function world(sheet: Sheet = {}, elsewhere?: (url: string, init?: RequestInit) => Promise<Response> | null) {
  const [data, feed, phone] = [await import('../functions/api/data/[action]'), await import('../functions/api/feed/[action]'), await import('../functions/api/phone/[action]')];
  const d1 = fakeD1();
  const { jwt, key, phoneKey, jwk } = await accessSetup();
  const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, HEALTH_DB: d1.db };
  const calls: string[] = [];
  const asked: string[][] = [];
  interface Coming { jwt?: string | null; headers?: Record<string, string>; env?: object }
  const at = ({ onRequestPost }: typeof data, path: string, own: Record<string, string>) => (action: string, body: unknown, o: Coming = {}) => {
    const headers: Record<string, string> = { 'x-hd': '1', ...own, ...(o.jwt === null ? { 'cf-access-jwt-assertion': '' } : o.jwt ? { 'cf-access-jwt-assertion': o.jwt } : {}), ...o.headers };
    return onRequestPost({ request: new Request(`${SITE}${path}${action}`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }), env: (o.env ?? env) as typeof env, params: { action } });
  };
  /** The app's door, healthsync's, and the one of your phone. */
  const door = at(data, '/api/data/', { origin: SITE, 'cf-access-jwt-assertion': jwt });
  const feedDoor = at(feed, '/api/feed/', { 'cf-access-jwt-assertion': key });
  const phoneDoor = at(phone, '/api/phone/', { 'cf-access-jwt-assertion': phoneKey });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('/api/data/')) {
      calls.push(u.slice('/api/data/'.length));
      return door(u.slice('/api/data/'.length), String(init?.body));
    }
    if (u.endsWith('/cdn-cgi/access/certs')) return Response.json({ keys: [jwk] });
    if (u.includes('sheets.googleapis.com')) {
      asked.push(new URL(u).searchParams.getAll('ranges'));
      return google(sheet, u);
    }
    const other = elsewhere?.(u, init);
    if (other) return other;
    throw new Error(`Unexpected request to ${u}`);
  });
  return { door, feedDoor, phoneDoor, d1, calls, asked, env, jwt, key, phoneKey };
}

/** This device's storage, signed in to Google. */
export function keepStorage(): Map<string, string> {
  const kept = new Map<string, string>([['hd.token', JSON.stringify({ value: 't', expiresAt: Date.now() + 3_600_000 })]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  return kept;
}
