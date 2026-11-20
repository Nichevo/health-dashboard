import { Fragment } from 'preact';
import { BUILT } from '../update';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { clientId, hasSignedInBefore } from '../google/auth';
import { findHealthSheets, listSpreadsheets, type SheetFile } from '../google/drive';
import { parseSheetId } from '../google/sheets';
import { SETTING_SPECS, date as settingDate } from '../data/settings';
import { TRACKING_FIELDS } from '../data/fields';
import { clearLocalConfig } from '../data/local';
import { todayIso } from '../data/dates';
import { buildStatus } from '../calc/status';

export function SetupPage() {
  const app = useApp();
  const { config, setConfig, model, signedIn, signIn, signOut, loading, error, saveSettings, toast } = app;
  const [health, setHealth] = useState('');
  const [grocery, setGrocery] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // A date saved from here becomes a real date cell, which reads back as a day
    // number; the date box needs yyyy-mm-dd or it shows empty (and saving again would clear it).
    if (model) setValues(Object.fromEntries(SETTING_SPECS.map((s) => {
      const v = model.settings.raw[s.key] ?? s.default ?? '';
      return [s.key, s.kind === 'date' ? (settingDate(v) ?? v) : v];
    })));
  }, [model]);

  const connect = async () => {
    const id = parseSheetId(health);
    if (!id) return toast('That doesn\'t look like a Google Sheets link.');
    const g = grocery ? parseSheetId(grocery) : undefined;
    setConfig({ healthSheetId: id, grocerySheetId: g ?? undefined });
    setHealth('');
    setGrocery('');
    // Signed in already: the new sheet loads by itself. Otherwise sign in, which loads it.
    if (!signedIn) await signIn();
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveSettings(values);
      toast('Settings saved to your sheet.');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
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

  return (
    <div class="page" style={{ maxWidth: '720px' }}>
      {config.healthSheetId && <a href="#/today" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Back</a>}
      <h1>{config.healthSheetId ? 'Settings' : 'Set up this device'}</h1>
      <p class="muted" style={{ margin: 0 }}>Everything here stays on this device or in your own Google account. None of it is stored with the app's code.</p>

      {missingClient && <div class="alert"><b>Google sign-in isn't configured</b><p>This build has no Google client ID. See docs/SETUP-GOOGLE.md.</p></div>}
      {model && <StatusLink />}

      {error && <div class="alert" role="alert"><b>Something went wrong</b><p>{error}</p></div>}

      <div class="card stack">
        <div class="between"><h2>1. Google account</h2><span class={`small ${signedIn ? 'good' : 'muted'}`} style={{ fontWeight: 600 }}>{signedIn ? 'Signed in' : hasSignedInBefore() ? 'Signed out' : 'Not signed in'}</span></div>
        <div class="small muted">The app asks for access to Google Sheets (read and write) and read-only Drive. You can remove access any time in your Google account settings.</div>
        {!signedIn && <button class="btn primary" onClick={signIn} disabled={missingClient}>Sign in with Google</button>}
      </div>

      <div class="card stack">
        <h2>2. Your sheets</h2>
        {signedIn && !config.healthSheetId && <SheetPicker onPick={(id) => setConfig({ ...config, healthSheetId: id })} />}
        {config.healthSheetId && <div class="small good" style={{ fontWeight: 600 }}>Health sheet connected{model ? `: found ${model.snapshot.tabs.length} tabs` : ''}.</div>}
        <label class="field">{config.healthSheetId ? 'Change health sheet link' : 'Health sheet link'}<input type="url" value={health} placeholder="Paste the Google Sheets link" onInput={(e) => setHealth((e.target as HTMLInputElement).value)} /></label>
        <label class="field">Grocery sheet link (optional){config.grocerySheetId && ' · connected'}<input type="url" value={grocery} placeholder="Paste the Google Sheets link" onInput={(e) => setGrocery((e.target as HTMLInputElement).value)} /></label>
        <button class="btn primary" onClick={connect} disabled={!health || loading}>{loading ? 'Loading…' : 'Connect'}</button>
        <div class="small muted">The links are saved only on this device. On first connect the app adds a Settings tab and a Tests tab to your sheet if they aren't there.</div>
      </div>

      {model && (
        <div class="card stack">
          <h2>3. Your settings</h2>
          <div class="small muted">Saved in the Settings tab of your sheet, so every device picks them up.</div>
          <div class="form-grid">
            {SETTING_SPECS.map((s, i) => (
              <Fragment key={s.key}>
                {s.section !== SETTING_SPECS[i - 1]?.section && <h3 class="settings-section">{s.section}</h3>}
                <label class="field">
                  {s.label}
                  <input type={s.kind === 'date' ? 'date' : 'text'} inputMode={s.kind === 'number' ? 'decimal' : undefined} value={values[s.key] ?? ''} onInput={(e) => setValues({ ...values, [s.key]: (e.target as HTMLInputElement).value })} />
                  <span class="small muted">{s.note}</span>
                </label>
              </Fragment>
            ))}
          </div>
          <button class="btn primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</button>
        </div>
      )}

      {model && (
        <div class="card stack">
          <h2>4. Column check</h2>
          <div class="small muted">Columns are found by their header name in the Tracking tab, so adding or moving columns is safe. To use a different column, add a row to the Settings tab: key <code>column.&lt;field&gt;</code>, value the header (or "Group › Header").</div>
          {model.cols.problems.length === 0 ? <div class="good small" style={{ fontWeight: 600 }}>All columns matched.</div> : (
            <ul style={{ margin: 0, paddingLeft: '18px' }}>
              {model.cols.problems.map((p) => <li key={p.key}><b>{p.label}</b>: {p.issue === 'missing' ? 'no column' : 'more than one column'} called "{p.wanted}" (key <code>column.{p.key}</code>)</li>)}
            </ul>
          )}
          <details>
            <summary class="small">Show matched columns</summary>
            <div class="table-wrap"><table class="data">
              <tbody>
                {TRACKING_FIELDS.map((f) => <tr key={f.key}><td>{f.label}</td><td>{model.cols.fields[f.key]?.letter ?? '–'}</td><td class="muted">{model.cols.fields[f.key]?.name ?? ''}</td></tr>)}
                {model.cols.exercises.map((e) => <tr key={e.def.key}><td>{e.def.label}</td><td>{e.actual?.letter ?? '–'}</td><td class="muted">target {e.target?.letter ?? '–'}</td></tr>)}
                <tr><td>Supplements</td><td>{model.cols.supplements.length}</td><td class="muted">{model.cols.supplements[0]?.letter}–{model.cols.supplements[model.cols.supplements.length - 1]?.letter}</td></tr>
              </tbody>
            </table></div>
          </details>
        </div>
      )}

      {config.healthSheetId && (
        <div class="card stack">
          <h2>This device</h2>
          <div class="small muted">Install: in Chrome on Android choose "Add to Home screen"; on iPad use Share › Add to Home Screen.</div>
          {/android/i.test(navigator.userAgent) && (
            <div class="stack" style={{ gap: '6px' }}>
              <a class="btn primary" href={androidConnectLink(config.healthSheetId)}>Connect Android app</a>
              <div class="small muted">For the home-screen widgets and pull-down tiles. Install the Health Android app first; this sends it your dashboard's address and sheet, nothing else.</div>
            </div>
          )}
          <button class="btn" onClick={forget}>Sign out and remove data from this device</button>
          <div class="small muted">App version: built {BUILT}</div>
        </div>
      )}
    </div>
  );
}

/** Opens the Android app's setup with this dashboard's address and sheet (never typed, never built into the app). */
export function androidConnectLink(sheetId: string): string {
  const q = `host=${encodeURIComponent(location.host)}&sheet=${encodeURIComponent(sheetId)}`;
  return `intent://connect?${q}#Intent;scheme=healthdash;package=app.healthdash;end`;
}

function SheetPicker({ onPick }: { onPick: (id: string) => void }) {
  const [files, setFiles] = useState<SheetFile[] | null>(null);
  const [err, setErr] = useState<string>();
  useEffect(() => {
    let live = true;
    listSpreadsheets()
      .then((f) => findHealthSheets(f))
      .then((f) => { if (live) setFiles(f); })
      .catch((e) => { if (live) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, []);
  if (err) return <div class="small bad">{err} Paste the link below instead.</div>;
  if (!files) return <div class="small muted">Looking for your sheets…</div>;
  if (!files.length) return <div class="small muted">No sheets found. Paste the link below instead.</div>;
  return (
    <div class="stack" style={{ gap: '6px' }}>
      <div class="small muted">Tap your health sheet. Sheets with a Tracking tab are listed first.</div>
      {files.slice(0, 12).map((f) => (
        <button key={f.id} class={`btn${f.hasTracking ? ' primary' : ''}`} style={{ justifyContent: 'space-between' }} onClick={() => onPick(f.id)}>
          <span>{f.name}</span>
          <span class="small">{f.hasTracking ? 'Has a Tracking tab' : f.modified ? f.modified.slice(0, 10) : ''}</span>
        </button>
      ))}
      <div class="small muted">Or paste a link:</div>
    </div>
  );
}

function StatusLink() {
  const { model } = useApp();
  if (!model) return null;
  const st = buildStatus(model, todayIso());
  return (
    <a class="card between" href="#/setup/status" style={{ color: 'inherit' }}>
      <div>
        <h2 style={{ margin: 0 }}>Status</h2>
        <div class="small muted">What needs updating, what's missing, and what's planned</div>
      </div>
      <span class={`status-pill${st.toDo ? ' warn' : ' good'}`}>{st.toDo ? `${st.toDo} to do` : 'Up to date'} ›</span>
    </a>
  );
}
