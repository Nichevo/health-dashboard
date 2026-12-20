import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { BUSY, useApp } from '../state';
import { IconRefresh } from './icons';
/** Sign-in prompt, sync state and errors, shown at the top of each page. */
export function StatusBar() {
    const { signedIn, loading, error, pending, model, signIn, refresh } = useApp();
    const age = model ? Math.round((Date.now() - model.snapshot.loadedAt) / 60000) : null;
    return (_jsxs("div", { class: "stack", style: { gap: '8px' }, children: [!signedIn && (_jsxs("div", { class: "banner between", children: [_jsx("span", { children: model ? 'Showing the copy saved on this device.' : 'Sign in to load your sheet.' }), _jsx("button", { class: "btn primary", onClick: signIn, children: "Sign in" })] })), error === BUSY ? _jsx("div", { class: "banner", children: BUSY }) : error && _jsxs("div", { class: "alert", role: "alert", children: [_jsx("b", { children: "Couldn't reach your sheet" }), _jsx("p", { children: error })] }), pending > 0 && _jsxs("div", { class: "banner", children: [pending, " log ", pending === 1 ? 'entry is' : 'entries are', " saved on this device and will sync when you're back online."] }), signedIn && (_jsxs("div", { class: "between small muted", children: [_jsx("span", { children: loading ? 'Updating from your sheet…' : age != null ? `Updated ${age < 1 ? 'just now' : `${age} min ago`}` : '' }), _jsx("button", { class: "btn", style: { minHeight: '36px', padding: '0 10px' }, onClick: refresh, disabled: loading, "aria-label": "Refresh from sheet", children: _jsx(IconRefresh, {}) })] }))] }));
}
