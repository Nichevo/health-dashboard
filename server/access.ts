// Checks the Cloudflare Access login that sits in front of the dashboard.
// Shared by the Pages Functions. Access adds a signed token
// (cf-access-jwt-assertion) to every request that passed its login; this
// verifies it against the team's public keys when ACCESS_TEAM_DOMAIN and
// ACCESS_AUD are set.

export interface AccessEnv {
  /** e.g. "yourteam.cloudflareaccess.com" */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's Audience (AUD) tag. */
  ACCESS_AUD?: string;
}

export const b64urlBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

/** Cloudflare's public keys couldn't be read just now, so a login can't be checked either way. */
export class AccessUnavailable extends Error {}

type Key = JsonWebKey & { kid?: string };
const KEEP_KEYS_MS = 60 * 60_000;
let kept: { team: string; at: number; keys: Key[] } | null = null;

/** The team's public keys, kept for an hour. `fresh` reads them again. */
async function teamKeys(team: string, fresh: boolean): Promise<Key[]> {
  if (!fresh && kept?.team === team && Date.now() - kept.at < KEEP_KEYS_MS) return kept.keys;
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
      if (!res.ok) throw new Error(`certs ${res.status}`);
      const { keys } = (await res.json()) as { keys: Key[] };
      kept = { team, at: Date.now(), keys };
      return keys;
    } catch {
      if (tries >= 1) throw new AccessUnavailable('Could not read the Access keys');
    }
  }
}

interface Claims { aud?: string | string[]; exp?: number; iss?: string; sub?: string; email?: string; common_name?: string }

/**
 * What Access says about who sent this request, or null when that isn't signed by
 * it, meant for this site and still good. Needs both settings. Throws
 * AccessUnavailable when the keys can't be read.
 */
async function claims(request: Request, env: AccessEnv): Promise<(Claims & { exp: number }) | null> {
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  try {
    const [h, p, sig] = token.split('.');
    const header = JSON.parse(new TextDecoder().decode(b64urlBytes(h))) as { kid?: string; alg?: string };
    const payload = JSON.parse(new TextDecoder().decode(b64urlBytes(p))) as Claims;
    if (header.alg !== 'RS256') return null;
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!auds.includes(env.ACCESS_AUD)) return null;
    const { exp } = payload;
    if (!exp || exp * 1000 < Date.now()) return null;
    if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
    const verify = async (keys: Key[]) => {
      const jwk = keys.find((k) => k.kid === header.kid);
      if (!jwk) return false;
      const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
      return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(sig), new TextEncoder().encode(`${h}.${p}`));
    };
    // Cloudflare changes its keys now and then: read them again before saying no.
    const ok = (await verify(await teamKeys(env.ACCESS_TEAM_DOMAIN, false))) || (await verify(await teamKeys(env.ACCESS_TEAM_DOMAIN, true)));
    return ok ? { ...payload, exp } : null;
  } catch (e) {
    if (e instanceof AccessUnavailable) throw e;
    return null;
  }
}

/** Who came through the Access login, and when that login runs out (seconds since 1970). */
export interface AccessSession { who: string; until: number }

/** The person's verified Access identity (its stable subject id) and login end, or null. */
export async function accessSession(request: Request, env: AccessEnv): Promise<AccessSession | null> {
  const c = await claims(request, env);
  const who = c?.sub || c?.email;
  return c && who ? { who, until: c.exp } : null;
}

/** The id of the service token the request came in with, or null. That's a key for a program: it has no person behind it. */
async function accessKey(request: Request, env: AccessEnv): Promise<string | null> {
  const c = await claims(request, env);
  return c?.common_name && !c.sub && !c.email ? c.common_name : null;
}

/**
 * Lets a request in, or gives the answer that turns it away. `known` finds out
 * who it's from. Another site can't make your browser send one: it would have to
 * add this header, and these functions never approve that.
 */
async function letIn<T>(request: Request, env: AccessEnv, known: (request: Request, env: AccessEnv) => Promise<T | null>): Promise<T | Response> {
  const no = (status: number, body: Record<string, string>) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  const origin = request.headers.get('origin');
  if (request.headers.get('x-hd') !== '1' || (origin && origin !== new URL(request.url).origin)) return no(403, { error: 'forbidden' });
  try {
    return (await known(request, env)) ?? no(403, { error: 'access' });
  } catch (e) {
    // The login couldn't be checked just now: a passing problem, not a refusal.
    if (e instanceof AccessUnavailable) return no(503, { error: 'try_again', message: 'Could not check the dashboard login. Try again in a minute.' });
    throw e;
  }
}

/** For the dashboard's own pages: someone with a verified Access login. A key doesn't get in here. */
export const admit = (request: Request, env: AccessEnv): Promise<AccessSession | Response> => letIn(request, env, accessSession);

/** For a program with a key of its own, such as healthsync. Gives the id of that key. */
export const admitKey = (request: Request, env: AccessEnv): Promise<string | Response> => letIn(request, env, accessKey);

/**
 * True when the request came through Access. Without the two settings it only
 * checks that Access added its token (the old behaviour for the label reader).
 */
export async function accessOk(request: Request, env: AccessEnv): Promise<boolean> {
  if (!request.headers.get('cf-access-jwt-assertion')) return false;
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return true;
  return (await accessSession(request, env).catch(() => null)) !== null;
}
