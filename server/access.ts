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

/** The verified Access identity (its stable subject id), or null. Needs both settings. */
export async function accessIdentity(request: Request, env: AccessEnv): Promise<string | null> {
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  try {
    const [h, p, sig] = token.split('.');
    const header = JSON.parse(new TextDecoder().decode(b64urlBytes(h))) as { kid?: string; alg?: string };
    const payload = JSON.parse(new TextDecoder().decode(b64urlBytes(p))) as { aud?: string | string[]; exp?: number; iss?: string; sub?: string; email?: string };
    if (header.alg !== 'RS256') return null;
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!auds.includes(env.ACCESS_AUD)) return null;
    if (!payload.exp || payload.exp * 1000 < Date.now()) return null;
    if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
    const certs = (await (await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`)).json()) as { keys: (JsonWebKey & { kid?: string })[] };
    const jwk = certs.keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(sig), new TextEncoder().encode(`${h}.${p}`));
    return ok ? payload.sub || payload.email || null : null;
  } catch {
    return null;
  }
}

/**
 * True when the request came through Access. Without the two settings it only
 * checks that Access added its token (the old behaviour for the label reader).
 */
export async function accessOk(request: Request, env: AccessEnv): Promise<boolean> {
  if (!request.headers.get('cf-access-jwt-assertion')) return false;
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return true;
  return (await accessIdentity(request, env)) !== null;
}
