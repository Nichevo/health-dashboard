import Anthropic from '@anthropic-ai/sdk';

// Cloudflare Pages Function: reads a supplement label photo, or a product web
// page, into structured bottle details with the Claude API.
//
// - The API key is a Cloudflare secret (ANTHROPIC_API_KEY) on the Production
//   environment only. It never reaches the browser, the sheet or the repo.
// - Only the photo or the link is sent. No names, no sheet data.
// - The dashboard sits behind Cloudflare Access; this endpoint refuses requests
//   that didn't come through Access, and verifies the Access token when
//   ACCESS_TEAM_DOMAIN and ACCESS_AUD are set.
// - Nothing is stored here.

interface Env {
  ANTHROPIC_API_KEY?: string;
  /** e.g. "yourteam.cloudflareaccess.com" */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's Audience (AUD) tag. */
  ACCESS_AUD?: string;
}

interface Ctx { request: Request; env: Env }

const MODEL = 'claude-opus-5-5';
const MAX_IMAGE_BYTES = 4_000_000;
const MAX_PAGE_CHARS = 60_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// ---------- Access ----------

const b64urlBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function accessOk(request: Request, env: Env): Promise<boolean> {
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) return false;
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return true;
  try {
    const [h, p, sig] = token.split('.');
    const header = JSON.parse(new TextDecoder().decode(b64urlBytes(h))) as { kid?: string; alg?: string };
    const payload = JSON.parse(new TextDecoder().decode(b64urlBytes(p))) as { aud?: string | string[]; exp?: number; iss?: string };
    if (header.alg !== 'RS256') return false;
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!auds.includes(env.ACCESS_AUD)) return false;
    if (!payload.exp || payload.exp * 1000 < Date.now()) return false;
    if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return false;
    const certs = (await (await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`)).json()) as { keys: (JsonWebKey & { kid?: string })[] };
    const jwk = certs.keys.find((k) => k.kid === header.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(sig), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return false;
  }
}

// ---------- product pages ----------

function safeUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase();
    if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
    if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return null; // no IP addresses
    return u;
  } catch {
    return null;
  }
}

/** The page's visible text plus any product data blocks (JSON-LD often holds the price). */
async function pageText(u: URL): Promise<string> {
  const res = await fetch(u.toString(), { redirect: 'follow', headers: { accept: 'text/html', 'user-agent': 'Mozilla/5.0 (compatible; dashboard-label-reader)' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`The page answered ${res.status}.`);
  if (!safeUrl(res.url)) throw new Error('The page redirected somewhere it can’t be read from.');
  const html = (await res.text()).slice(0, 2_000_000);
  const ld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim()).join('\n');
  const text = html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  return `${ld ? `Product data:\n${ld}\n\n` : ''}Page text:\n${text}`.slice(0, MAX_PAGE_CHARS);
}

// ---------- the request ----------

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'per', 'size', 'expires', 'price', 'ingredients', 'unsure'],
  properties: {
    name: { type: 'string', description: 'Brand and product name, e.g. "Brand Zinc Complex". Empty if not visible.' },
    per: { type: 'string', enum: ['capsule', 'tablet', 'softgel', 'scoop', 'serve', 'gummy', 'sachet'], description: 'What the ingredient amounts are per.' },
    size: { type: 'integer', description: 'Units in the bottle (e.g. 60 capsules). 0 if not shown.' },
    expires: { type: 'string', description: 'Use-by date as YYYY-MM-DD; month-only dates use the last day of that month. Empty if not shown.' },
    price: { type: 'string', description: 'Current price as a plain number, e.g. "29.99". Empty if not shown.' },
    ingredients: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['ingredient', 'amount', 'unit', 'counts_as', 'part_of_total'],
        properties: {
          ingredient: { type: 'string', description: 'As printed, without Latin names, e.g. "Zinc gluconate".' },
          amount: { type: 'number', description: 'Amount per unit that counts, e.g. the elemental or "equivalent to" amount.' },
          unit: { type: 'string', enum: ['mg', 'g', 'mcg', 'IU', 'billion CFU'] },
          counts_as: { type: 'string', description: 'Plain supplement name, e.g. "Zinc", "Vitamin C", "Ginger".' },
          part_of_total: { type: 'boolean', description: 'True when this line is a form already included in a total line (e.g. a zinc salt under "Total elemental zinc").' },
        },
      },
    },
    unsure: { type: 'array', items: { type: 'string' }, description: 'Short notes on anything hard to read or missing.' },
  },
} as const;

const INSTRUCTIONS = `You read dietary supplement labels and product pages and return the active ingredients per single unit (capsule, tablet, scoop...).
- If the label lists amounts per serving of several units, divide to get the amount per unit and say so in "unsure".
- For mineral salts, use the elemental amount ("equiv. zinc 10 mg" means 10 mg). When a "total elemental" line exists, list it, and mark the individual salts as part_of_total.
- For herbal extracts, use the "equivalent to" dry herb amount when given.
- Skip excipients ("also contains...").
- Only report what is shown. Never guess a price or a date.`;

type Body = { image?: string; front?: string; url?: string };

function imageBlock(dataUrl: string): Anthropic.Beta.BetaImageBlockParam | null {
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m || m[2].length * 0.75 > MAX_IMAGE_BYTES) return null;
  return { type: 'image', source: { type: 'base64', media_type: m[1] as 'image/jpeg' | 'image/png' | 'image/webp', data: m[2] } };
}

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  if (!(await accessOk(request, env))) return json({ on: false }, 403);
  return json({ on: !!env.ANTHROPIC_API_KEY });
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!(await accessOk(request, env))) return json({ error: 'Not signed in through Access.' }, 403);
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'AI reading is not set up yet.' }, 503);
  let body: Body;
  try { body = (await request.json()) as Body; } catch { return json({ error: 'Bad request.' }, 400); }

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const d of [body.image, body.front]) {
    if (!d) continue;
    const b = imageBlock(d);
    if (!b) return json({ error: 'That photo is too large or not a JPEG, PNG or WebP.' }, 400);
    content.push(b);
  }
  if (body.url) {
    const u = safeUrl(body.url);
    if (!u) return json({ error: 'Use a normal https:// product page link.' }, 400);
    try { content.push({ type: 'text', text: `Product page ${u.hostname}:\n\n${await pageText(u)}` }); } catch (e) {
      return json({ error: `Couldn’t open that page: ${e instanceof Error ? e.message : String(e)}` }, 502);
    }
  }
  if (!content.length) return json({ error: 'Send a label photo or a product link.' }, 400);
  content.push({ type: 'text', text: 'Read this supplement and fill in the details.' });

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: INSTRUCTIONS,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA as unknown as Record<string, unknown> } },
      messages: [{ role: 'user', content }],
    });
    if (res.stop_reason === 'refusal') return json({ error: 'The AI declined to read this one. Enter it by hand.' }, 422);
    const text = res.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')?.text ?? '';
    return json({ read: JSON.parse(text) });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'The API key was refused. Check the secret in Cloudflare.' }, 502);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Too many requests just now. Try again in a minute.' }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: `The AI service answered ${e.status}.` }, 502);
    if (e instanceof SyntaxError) return json({ error: 'The answer could not be read. Try again.' }, 502);
    return json({ error: 'Something went wrong reading that.' }, 500);
  }
}
