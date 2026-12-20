import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
import { Fragment } from 'preact';
import { BUILT } from '../update';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { clientId, hasSignedInBefore } from '../google/auth';
import { findHealthSheets, listSpreadsheets } from '../google/drive';
import { parseSheetId } from '../google/sheets';
import { SETTING_SPECS, date as settingDate } from '../data/settings';
import { TRACKING_FIELDS } from '../data/fields';
import { clearLocalConfig } from '../data/local';
import { todayIso } from '../data/dates';
import { buildStatus } from '../calc/status';
import { mergeDrinks, parseWaterExport } from '../data/drinkImport';
export function SetupPage() {
    const app = useApp();
    const { config, setConfig, model, signedIn, signIn, signOut, loading, error, saveSettings, toast } = app;
    const [health, setHealth] = useState('');
    const [grocery, setGrocery] = useState('');
    const [values, setValues] = useState({});
    const [saving, setSaving] = useState(false);
    useEffect(() => {
        // A date saved from here becomes a real date cell, which reads back as a day
        // number; the date box needs yyyy-mm-dd or it shows empty (and saving again would clear it).
        if (model)
            setValues(Object.fromEntries(SETTING_SPECS.map((s) => {
                const v = model.settings.raw[s.key] ?? s.default ?? '';
                return [s.key, s.kind === 'date' ? (settingDate(v) ?? v) : v];
            })));
    }, [model]);
    const connect = async () => {
        const id = parseSheetId(health);
        if (!id)
            return toast('That doesn\'t look like a Google Sheets link.');
        const g = grocery ? parseSheetId(grocery) : undefined;
        setConfig({ healthSheetId: id, grocerySheetId: g ?? undefined });
        setHealth('');
        setGrocery('');
        // Signed in already: the new sheet loads by itself. Otherwise sign in, which loads it.
        if (!signedIn)
            await signIn();
    };
    const save = async () => {
        setSaving(true);
        try {
            await saveSettings(values);
            toast('Settings saved to your sheet.');
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e));
        }
        finally {
            setSaving(false);
        }
    };
    const forget = async () => {
        await signOut();
        clearLocalConfig();
        setConfig({});
        toast('Signed out and removed everything stored on this device.');
    };
    const missingClient = !clientId();
    return (_jsxs("div", { class: "page", style: { maxWidth: '720px' }, children: [config.healthSheetId && _jsx("a", { href: "#/today", style: { fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }, children: "\u2039 Back" }), _jsx("h1", { children: config.healthSheetId ? 'Settings' : 'Set up this device' }), _jsx("p", { class: "muted", style: { margin: 0 }, children: "Everything here stays on this device or in your own Google account. None of it is stored with the app's code." }), missingClient && _jsxs("div", { class: "alert", children: [_jsx("b", { children: "Google sign-in isn't configured" }), _jsx("p", { children: "This build has no Google client ID. See docs/SETUP-GOOGLE.md." })] }), model && _jsx(StatusLink, {}), error && _jsxs("div", { class: "alert", role: "alert", children: [_jsx("b", { children: "Something went wrong" }), _jsx("p", { children: error })] }), _jsxs("div", { class: "card stack", children: [_jsxs("div", { class: "between", children: [_jsx("h2", { children: "1. Google account" }), _jsx("span", { class: `small ${signedIn ? 'good' : 'muted'}`, style: { fontWeight: 600 }, children: signedIn ? 'Signed in' : hasSignedInBefore() ? 'Signed out' : 'Not signed in' })] }), _jsx("div", { class: "small muted", children: "The app asks for access to Google Sheets (read and write) and read-only Drive. You can remove access any time in your Google account settings." }), !signedIn && _jsx("button", { class: "btn primary", onClick: signIn, disabled: missingClient, children: "Sign in with Google" })] }), _jsxs("div", { class: "card stack", children: [_jsx("h2", { children: "2. Your sheets" }), signedIn && !config.healthSheetId && _jsx(SheetPicker, { onPick: (id) => setConfig({ ...config, healthSheetId: id }) }), config.healthSheetId && _jsxs("div", { class: "small good", style: { fontWeight: 600 }, children: ["Health sheet connected", model ? `: found ${model.snapshot.tabs.length} tabs` : '', "."] }), _jsxs("label", { class: "field", children: [config.healthSheetId ? 'Change health sheet link' : 'Health sheet link', _jsx("input", { type: "url", value: health, placeholder: "Paste the Google Sheets link", onInput: (e) => setHealth(e.target.value) })] }), _jsxs("label", { class: "field", children: ["Grocery sheet link (optional)", config.grocerySheetId && ' · connected', _jsx("input", { type: "url", value: grocery, placeholder: "Paste the Google Sheets link", onInput: (e) => setGrocery(e.target.value) })] }), _jsx("button", { class: "btn primary", onClick: connect, disabled: !health || loading, children: loading ? 'Loading…' : 'Connect' }), _jsx("div", { class: "small muted", children: "The links are saved only on this device. On first connect the app adds a Settings tab and a Tests tab to your sheet if they aren't there." })] }), model && (_jsxs("div", { class: "card stack", children: [_jsx("h2", { children: "3. Your settings" }), _jsx("div", { class: "small muted", children: "Saved in the Settings tab of your sheet, so every device picks them up." }), _jsx("div", { class: "form-grid", children: SETTING_SPECS.map((s, i) => (_jsxs(Fragment, { children: [s.section !== SETTING_SPECS[i - 1]?.section && _jsx("h3", { class: "settings-section", children: s.section }), _jsxs("label", { class: "field", children: [s.label, _jsx("input", { type: s.kind === 'date' ? 'date' : 'text', inputMode: s.kind === 'number' ? 'decimal' : undefined, value: values[s.key] ?? '', onInput: (e) => setValues({ ...values, [s.key]: e.target.value }) }), _jsx("span", { class: "small muted", children: s.note })] })] }, s.key))) }), _jsx("button", { class: "btn primary", onClick: save, disabled: saving, children: saving ? 'Saving…' : 'Save settings' })] })), model && _jsx(DrinkImport, {}), model && (_jsxs("div", { class: "card stack", children: [_jsx("h2", { children: "4. Column check" }), _jsxs("div", { class: "small muted", children: ["Columns are found by their header name in the Tracking tab, so adding or moving columns is safe. To use a different column, add a row to the Settings tab: key ", _jsx("code", { children: "column.<field>" }), ", value the header (or \"Group \u203A Header\")."] }), model.cols.problems.length === 0 ? _jsx("div", { class: "good small", style: { fontWeight: 600 }, children: "All columns matched." }) : (_jsx("ul", { style: { margin: 0, paddingLeft: '18px' }, children: model.cols.problems.map((p) => _jsxs("li", { children: [_jsx("b", { children: p.label }), ": ", p.issue === 'missing' ? 'no column' : 'more than one column', " called \"", p.wanted, "\" (key ", _jsxs("code", { children: ["column.", p.key] }), ")"] }, p.key)) })), _jsxs("details", { children: [_jsx("summary", { class: "small", children: "Show matched columns" }), _jsx("div", { class: "table-wrap", children: _jsx("table", { class: "data", children: _jsxs("tbody", { children: [TRACKING_FIELDS.map((f) => _jsxs("tr", { children: [_jsx("td", { children: f.label }), _jsx("td", { children: model.cols.fields[f.key]?.letter ?? '–' }), _jsx("td", { class: "muted", children: model.cols.fields[f.key]?.name ?? '' })] }, f.key)), model.cols.exercises.map((e) => _jsxs("tr", { children: [_jsx("td", { children: e.def.label }), _jsx("td", { children: e.actual?.letter ?? '–' }), _jsxs("td", { class: "muted", children: ["target ", e.target?.letter ?? '–'] })] }, e.def.key)), _jsxs("tr", { children: [_jsx("td", { children: "Supplements" }), _jsx("td", { children: model.cols.supplements.length }), _jsxs("td", { class: "muted", children: [model.cols.supplements[0]?.letter, "\u2013", model.cols.supplements[model.cols.supplements.length - 1]?.letter] })] })] }) }) })] })] })), config.healthSheetId && (_jsxs("div", { class: "card stack", children: [_jsx("h2", { children: "This device" }), _jsx("div", { class: "small muted", children: "Install: in Chrome on Android choose \"Add to Home screen\"; on iPad use Share \u203A Add to Home Screen." }), /android/i.test(navigator.userAgent) && (_jsxs("div", { class: "stack", style: { gap: '6px' }, children: [_jsx("a", { class: "btn primary", href: androidConnectLink(config.healthSheetId), children: "Connect Android app" }), _jsx("div", { class: "small muted", children: "For the home-screen widgets and pull-down tiles. Install the Health Android app first; this sends it your dashboard's address and sheet, nothing else." })] })), _jsx("button", { class: "btn", onClick: forget, children: "Sign out and remove data from this device" }), _jsxs("div", { class: "small muted", children: ["App version: built ", BUILT] })] }))] }));
}
/** Opens the Android app's setup with this dashboard's address and sheet (never typed, never built into the app). */
export function androidConnectLink(sheetId) {
    const q = `host=${encodeURIComponent(location.host)}&sheet=${encodeURIComponent(sheetId)}`;
    return `intent://connect?${q}#Intent;scheme=healthdash;package=app.healthdash;end`;
}
function SheetPicker({ onPick }) {
    const [files, setFiles] = useState(null);
    const [err, setErr] = useState();
    useEffect(() => {
        let live = true;
        listSpreadsheets()
            .then((f) => findHealthSheets(f))
            .then((f) => { if (live)
            setFiles(f); })
            .catch((e) => { if (live)
            setErr(e instanceof Error ? e.message : String(e)); });
        return () => { live = false; };
    }, []);
    if (err)
        return _jsxs("div", { class: "small bad", children: [err, " Paste the link below instead."] });
    if (!files)
        return _jsx("div", { class: "small muted", children: "Looking for your sheets\u2026" });
    if (!files.length)
        return _jsx("div", { class: "small muted", children: "No sheets found. Paste the link below instead." });
    return (_jsxs("div", { class: "stack", style: { gap: '6px' }, children: [_jsx("div", { class: "small muted", children: "Tap your health sheet. Sheets with a Tracking tab are listed first." }), files.slice(0, 12).map((f) => (_jsxs("button", { class: `btn${f.hasTracking ? ' primary' : ''}`, style: { justifyContent: 'space-between' }, onClick: () => onPick(f.id), children: [_jsx("span", { children: f.name }), _jsx("span", { class: "small", children: f.hasTracking ? 'Has a Tracking tab' : f.modified ? f.modified.slice(0, 10) : '' })] }, f.id))), _jsx("div", { class: "small muted", children: "Or paste a link:" })] }));
}
function StatusLink() {
    const { model } = useApp();
    if (!model)
        return null;
    const st = buildStatus(model, todayIso());
    return (_jsxs("a", { class: "card between", href: "#/setup/status", style: { color: 'inherit' }, children: [_jsxs("div", { children: [_jsx("h2", { style: { margin: 0 }, children: "Status" }), _jsx("div", { class: "small muted", children: "What needs updating, what's missing, and what's planned" })] }), _jsxs("span", { class: `status-pill${st.toDo ? ' warn' : ' good'}`, children: [st.toDo ? `${st.toDo} to do` : 'Up to date', " \u203A"] })] }));
}
/** Adds drinks from the old water app's CSV export: only ones not in the sheet yet. */
function DrinkImport() {
    const { model, importDrinks, toast } = useApp();
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    if (!model)
        return null;
    const preview = file ? mergeDrinks(model.snapshot.drinkRows ?? [], file.drinks, model.settings.drinks) : null;
    const span = (list) => {
        const ds = list.map((d) => d.date).sort();
        return ds.length ? `${ds[0]} to ${ds[ds.length - 1]}` : '';
    };
    const pick = async (e) => {
        const f = e.target.files?.[0];
        if (!f)
            return;
        try {
            const drinks = parseWaterExport(await f.text());
            if (!drinks.length)
                return toast('No drinks found in that file.');
            setFile({ drinks, name: f.name });
        }
        catch (err) {
            toast(err instanceof Error ? err.message : String(err));
        }
    };
    const add = async () => {
        if (!file)
            return;
        setBusy(true);
        try {
            const r = await importDrinks(file.drinks);
            toast(r.added.length ? `Added ${r.added.length.toLocaleString()} drinks to your sheet.` : 'Nothing new: every drink was already there.');
            setFile(null);
        }
        catch (err) {
            toast(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { class: "card stack", children: [_jsx("h2", { children: "Import from water app" }), _jsx("div", { class: "small muted", children: "Choose the CSV the water app exports. Only drinks not already in your drinks tab are added, with caffeine and alcohol worked out, and the tab is kept in date order." }), _jsx("input", { type: "file", accept: ".csv,text/csv", onChange: pick }), preview && (_jsxs("div", { class: "stack", style: { gap: '6px' }, children: [_jsxs("div", { children: [_jsx("b", { children: preview.added.length.toLocaleString() }), " new drinks", preview.added.length ? ` (${span(preview.added)})` : '', ", ", _jsx("b", { children: preview.already.toLocaleString() }), " already in the sheet."] }), _jsx("button", { class: "btn primary", onClick: add, disabled: busy || !preview.added.length, children: busy ? 'Adding…' : `Add ${preview.added.length.toLocaleString()} drinks` })] }))] }));
}
