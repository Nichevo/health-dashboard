// Cloudflare Pages Function: /.well-known/assetlinks.json
//
// Tells Chrome that the Health Android app (app.healthdash) may show this
// site full-screen, without an address bar. The fingerprint is the SHA-256 of
// the app's signing certificate. It's public information, but it is set as a
// Cloudflare variable (ANDROID_CERT_SHA256) rather than in the repo, so the
// repo doesn't need to change when the key does. Cloudflare Access must let
// this one path through (a Bypass policy), because Chrome checks it without
// your login. Nothing personal is in the answer.

interface Env { ANDROID_CERT_SHA256?: string }

export async function onRequestGet({ env }: { env: Env }): Promise<Response> {
  const prints = (env.ANDROID_CERT_SHA256 ?? '').split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const body = prints.length
    ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'app.healthdash', sha256_cert_fingerprints: prints } }]
    : [];
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' } });
}
