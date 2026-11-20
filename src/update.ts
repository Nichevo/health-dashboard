import { registerSW } from 'virtual:pwa-register';

// Keeps the installed app up to date. iPad and phone home-screen apps rarely
// look for a new version on their own, so the app checks each time it comes
// back to the front, and shows an "Update ready" bar instead of waiting for a
// quiet moment that may never come.

type Listener = (ready: boolean) => void;
let ready = false;
let registration: ServiceWorkerRegistration | undefined;
const listeners = new Set<Listener>();

const updateSW = registerSW({
  onNeedRefresh() {
    ready = true;
    listeners.forEach((l) => l(true));
  },
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    registration = reg;
    const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
    setInterval(check, 30 * 60 * 1000);
  },
});

export function onUpdateReady(l: Listener): () => void {
  listeners.add(l);
  l(ready);
  return () => listeners.delete(l);
}

/**
 * Switches to the new version and reloads the page.
 *
 * The plugin's own updateSW(true) only reloads for a version found while the
 * page was loading. A version found later (by the checks above, which is the
 * usual case) is "external" to it: it activated the new version but never
 * reloaded, so the button seemed to do nothing. So: tell the waiting version
 * to take over, reload as soon as it does, and reload anyway after a few
 * seconds in case it already had.
 */
let applying = false;
export function applyUpdate(): void {
  if (applying) return;
  applying = true;
  const reload = () => window.location.reload();
  navigator.serviceWorker?.addEventListener('controllerchange', reload, { once: true });
  registration?.waiting?.postMessage({ type: 'SKIP_WAITING' });
  void updateSW(true).catch(() => {});
  setTimeout(reload, 4000);
}

/** When this copy of the app was built, e.g. "17 Nov 2026 20:58". */
export const BUILT = new Date(__BUILD_TIME__).toLocaleString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
