import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { backUpNow, backupState, connectDropbox, disconnectDropbox, redirectUri } from '../data/dropbox';
import { databaseLeads } from '../data/leads';

// Settings: the daily backup to Dropbox, for this device.

const when = (t: number) => new Date(t).toLocaleString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const mb = (n: number) => (n >= 1e5 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export function BackupCard() {
  const { model, config, saveSettings, signedIn, toast } = useApp();
  const saved = model?.settings.raw.dropbox_app_key?.trim() ?? '';
  const [key, setKey] = useState(saved);
  useEffect(() => setKey((k) => k || saved), [saved]);
  const [state, setState] = useState(backupState);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // The day's own backup runs in the background: show its result when it's in.
    const t = setInterval(() => setState(backupState()), 3000);
    return () => clearInterval(t);
  }, []);

  const connect = async () => {
    const k = key.trim();
    if (!/^[a-z0-9]{8,40}$/i.test(k)) return toast("That doesn't look like a Dropbox app key.");
    setBusy(true);
    try {
      if (k !== saved) await saveSettings({ dropbox_app_key: k });
      await connectDropbox(k);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  const now = async () => {
    if (!config.healthSheetId) return;
    setBusy(true);
    const s = await backUpNow(config.healthSheetId);
    setState(s);
    setBusy(false);
    toast(s?.error ? `Backup didn't work: ${s.error}` : 'Backup saved to Dropbox.');
  };

  const steps = (
    <>
      <ol class="small" style={{ margin: 0, paddingLeft: '20px' }}>
        <li>Open the <a href="https://www.dropbox.com/developers/apps/create" target="_blank" rel="noreferrer">Dropbox App Console</a>. Choose Scoped access, then <b>App folder</b>, and give it any name.</li>
        <li>Under Permissions tick <b>files.content.write</b> and submit.</li>
        <li>Under Settings add this redirect URI: <code>{redirectUri()}</code>, and check that public clients (PKCE) are allowed.</li>
        <li>Copy the <b>App key</b> (not the secret) into the box here.</li>
      </ol>
      <label class="field">Dropbox app key<input type="text" value={key} autocomplete="off" autocapitalize="off" onInput={(e) => setKey((e.target as HTMLInputElement).value)} /></label>
      <button class="btn primary" onClick={connect} disabled={busy || !key.trim() || !signedIn}>{busy ? 'Opening Dropbox…' : 'Connect Dropbox'}</button>
    </>
  );

  // Once your own database leads, that is what's backed up, by the server. It only takes one device to connect it.
  if (databaseLeads()) {
    return (
      <div class="card stack" id="backup">
        <h2>Daily backup to Dropbox</h2>
        <div class="small muted">Your whole database goes to the app's own folder in Dropbox the first time you open the dashboard each day, on any device. <a href="#/setup/database">Your own database</a> shows when the last one was made.</div>
        {!state && (
          <details>
            <summary class="small">Connect Dropbox</summary>
            <div class="stack" style={{ marginTop: '8px' }}>
              <div class="small muted">Only if it isn't connected yet. It needs a Dropbox app that only you use, which takes a few minutes to make once:</div>
              {steps}
            </div>
          </details>
        )}
      </div>
    );
  }

  return (
    <div class="card stack" id="backup">
      <h2>Daily backup to Dropbox</h2>
      {state ? (
        <>
          <div class="small">
            {state.at ? <span class="good" style={{ fontWeight: 600 }}>Last backup {when(state.at)}, {mb(state.bytes ?? 0)}.</span> : <span class="muted">Connected. No backup made yet.</span>}
          </div>
          {state.error && <div class="alert" role="alert"><b>The last try didn't work</b><p>{state.error}</p></div>}
          <div class="small muted">The first time you open the dashboard each day it saves a copy of your whole sheet to the app's own folder in Dropbox: one for each weekday, replaced every week, and one for each month. <a href="#/setup/database">Your own database</a> has a backup of its own, which doesn't depend on this device.</div>
          <div class="row" style={{ flexWrap: 'wrap' }}>
            <button class="btn primary" onClick={now} disabled={busy || !signedIn}>{busy ? 'Backing up…' : 'Back up now'}</button>
            <button class="btn" onClick={() => { disconnectDropbox('backup'); setState(null); }} disabled={busy}>Disconnect</button>
          </div>
        </>
      ) : (
        <>
          <div class="small muted">Saves a copy of your whole sheet to your own Dropbox the first time you open the dashboard each day. It needs a Dropbox app that only you use, which takes a few minutes to make once:</div>
          {steps}
          <div class="small muted">This also turns on the daily backup of <a href="#/setup/database">your own database</a>, if you have one.</div>
        </>
      )}
    </div>
  );
}
