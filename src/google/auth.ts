// Google sign-in with Google Identity Services (token model). The access
// token stays in memory only; nothing is written to storage. The OAuth client
// ID comes from the build environment (VITE_GOOGLE_CLIENT_ID), never the repo.

const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  // Read-only Drive access, used later for the archived export files.
  'https://www.googleapis.com/auth/drive.readonly',
].join(' ');

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  callback: (r: TokenResponse) => void;
  error_callback?: (e: { type: string; message?: string }) => void;
  requestAccessToken: (o?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }) => TokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

let client: TokenClient | null = null;
let token: { value: string; expiresAt: number } | null = null;
let scriptPromise: Promise<void> | null = null;
const SIGNED_IN_FLAG = 'hd.signedInBefore';

export function clientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';
}

function loadScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load Google sign-in. Check your connection.'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

async function getClient(): Promise<TokenClient> {
  if (client) return client;
  const id = clientId();
  if (!id) throw new Error('This build has no Google client ID. Set VITE_GOOGLE_CLIENT_ID (see docs/SETUP-GOOGLE.md).');
  await loadScript();
  client = window.google!.accounts.oauth2.initTokenClient({ client_id: id, scope: SCOPES, callback: () => {} });
  return client;
}

/**
 * Gets an access token. With interactive=false it tries a silent refresh
 * (works when the user signed in before and is still signed in to Google).
 */
export async function getToken(interactive = false): Promise<string> {
  if (token && Date.now() < token.expiresAt - 60_000) return token.value;
  const c = await getClient();
  return new Promise((resolve, reject) => {
    c.callback = (r) => {
      if (r.error || !r.access_token) {
        reject(new Error(r.error_description || r.error || 'Sign-in failed'));
        return;
      }
      token = { value: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 };
      try { localStorage.setItem(SIGNED_IN_FLAG, '1'); } catch { /* storage unavailable */ }
      resolve(r.access_token);
    };
    c.error_callback = (e) => reject(new Error(e.message || e.type || 'Sign-in was closed'));
    c.requestAccessToken({ prompt: interactive && !hasSignedInBefore() ? 'consent' : '' });
  });
}

export function hasSignedInBefore(): boolean {
  try { return localStorage.getItem(SIGNED_IN_FLAG) === '1'; } catch { return false; }
}

export function isSignedIn(): boolean {
  return !!token && Date.now() < token.expiresAt;
}

export function signOut(): void {
  if (token && window.google) window.google.accounts.oauth2.revoke(token.value);
  token = null;
  try { localStorage.removeItem(SIGNED_IN_FLAG); } catch { /* ignore */ }
}
