// A save that couldn't happen because the dashboard login had run out. The
// page has to go away to the login and come back, so what you entered is kept
// on this device for the round trip and saved when you're back.

const KEY = 'hd.afterLogin';
/** Older than this it's dropped: the sheet may have moved on. */
const KEEP_MS = 12 * 60 * 60_000;

/** The app actions that can be kept: their arguments are plain data. */
export interface KeptSave {
  name: 'saveSettings' | 'addTest' | 'addTests' | 'setTestStatus' | 'addLabs' | 'saveCheckIn' | 'addExLog' | 'saveExperiment' | 'saveReview'
    | 'addLifeEvent' | 'endLifeEvent' | 'saveSleepTap' | 'saveSuppSettings' | 'saveBottle' | 'finishBottle' | 'saveFast';
  args: unknown[];
  at: number;
}

export function keepForAfterLogin(s: Omit<KeptSave, 'at'> & { at?: number }): void {
  // JSON has no "undefined": an argument that was left out has to stay left out.
  const args = [...s.args];
  while (args.length && args[args.length - 1] === undefined) args.pop();
  try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), ...s, args })); } catch { /* storage unavailable */ }
}

/** The kept save, removed from the device so it can't run twice. */
export function takeAfterLogin(): KeptSave | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as KeptSave | null;
    localStorage.removeItem(KEY);
    return s && typeof s.name === 'string' && Array.isArray(s.args) && Date.now() - s.at < KEEP_MS ? s : null;
  } catch {
    return null;
  }
}

export function dropAfterLogin(): void {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
