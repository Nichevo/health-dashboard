// Device-local configuration. The sheet IDs are kept only on this device
// (localStorage), never in the code or the repo.

export interface LocalConfig {
  healthSheetId?: string;
  grocerySheetId?: string;
}

const KEY = 'hd.config';

export function loadLocalConfig(): LocalConfig {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as LocalConfig;
  } catch {
    return {};
  }
}

export function saveLocalConfig(c: LocalConfig): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch { /* storage unavailable: config lasts for this session only */ }
}

export function clearLocalConfig(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
