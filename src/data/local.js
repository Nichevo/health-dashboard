// Device-local configuration. The sheet IDs are kept only on this device
// (localStorage), never in the code or the repo.
const KEY = 'hd.config';
export function loadLocalConfig() {
    try {
        return JSON.parse(localStorage.getItem(KEY) ?? '{}');
    }
    catch {
        return {};
    }
}
export function saveLocalConfig(c) {
    try {
        localStorage.setItem(KEY, JSON.stringify(c));
    }
    catch { /* storage unavailable: config lasts for this session only */ }
}
export function clearLocalConfig() {
    try {
        localStorage.removeItem(KEY);
    }
    catch { /* ignore */ }
}
