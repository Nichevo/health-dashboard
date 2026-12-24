// Which of your devices this is.

const KEY = 'hd.device';

/** Made up once and kept here, to know this device again. */
export function deviceId(): string {
  try {
    const had = localStorage.getItem(KEY);
    if (had) return had;
    const made = crypto.randomUUID();
    localStorage.setItem(KEY, made);
    return made;
  } catch {
    return 'no-storage';
  }
}

/** What you would call it: "Android phone". */
export function deviceName(ua = navigator.userAgent, touch = navigator.maxTouchPoints): string {
  const kind = /iPhone/.test(ua) ? 'iPhone'
    // An iPad says it is a Mac, but Macs have no touch screen.
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1) ? 'iPad'
    : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet')
    : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /Linux|CrOS/.test(ua) ? 'Linux' : 'Another device';
  const installed = (navigator as { standalone?: boolean }).standalone || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
  return installed ? kind : `${kind}, in the browser`;
}
