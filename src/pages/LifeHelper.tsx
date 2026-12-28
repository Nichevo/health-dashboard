import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { formatWithYear } from '../data/dates';
import { connectDropbox, disconnectDropbox, redirectUri } from '../data/dropbox';
import { swapNow, swapState } from '../data/lifeHelper';

// Settings: swapping stress and mood with LifeHelper, through Dropbox.

const when = (t: number) => new Date(t).toLocaleString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

export function LifeHelperCard() {
  const { model, config, saveSettings, signedIn, refresh, toast } = useApp();
  // The same Dropbox app as the backup: the files are in its folder.
  const saved = model?.settings.raw.dropbox_app_key?.trim() ?? '';
  const [key, setKey] = useState(saved);
  useEffect(() => setKey((k) => k || saved), [saved]);
  const [state, setState] = useState(swapState);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // The swap also runs by itself in the background: show its result when it's in.
    const t = setInterval(() => setState(swapState()), 3000);
    return () => clearInterval(t);
  }, []);
  const moods = model?.moods ?? [];
  const last = moods[moods.length - 1]?.date;

  const connect = async () => {
    const k = key.trim();
    if (!/^[a-z0-9]{8,40}$/i.test(k)) return toast("That doesn't look like a Dropbox app key.");
    setBusy(true);
    try {
      if (k !== saved) await saveSettings({ dropbox_app_key: k });
      await connectDropbox(k, 'swap');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  const now = async () => {
    if (!config.healthSheetId || !model) return;
    setBusy(true);
    const n = await swapNow(config.healthSheetId, model);
    const s = swapState();
    setState(s);
    setBusy(false);
    toast(s?.error ? `That didn't all work. ${s.error}` : n ? `Swapped: ${n} ${n === 1 ? 'mood day' : 'mood days'} new or changed.` : 'Swapped. No new moods.');
    if (n) void refresh();
  };

  return (
    <div class="card stack" id="lifehelper">
      <h2>Mood and stress, with LifeHelper</h2>
      <div class="small muted">Sends LifeHelper your high-stress and recovery minutes, HRV, lowest heart rate and readiness for each of the last 400 days, and brings in your average mood per day from there. Findings shows it as "Mood that day (LifeHelper)", apart from the mood in your check-ins here.</div>
      {moods.length > 0 && <div class="small"><b>{moods.length} mood {moods.length === 1 ? 'day' : 'days'}</b>, up to {formatWithYear(last!)}.</div>}
      {state ? (
        <>
          <div class="small">{state.sentAt ? <span class="good" style={{ fontWeight: 600 }}>Stress last sent {when(state.sentAt)}, {state.sentDays} days.</span> : <span class="muted">Connected. Nothing sent yet.</span>}</div>
          {state.sharing === false && <div class="small">LifeHelper isn't sharing your mood. Turn on mood sharing in LifeHelper on your PC, and it comes in here by itself.{moods.length > 0 && ' The days that came in earlier stay.'}</div>}
          {state.error && <div class="alert" role="alert"><b>The last swap didn't all work</b><p>{state.error}</p></div>}
          <div class="small muted">This device swaps when you open the dashboard, at most once an hour. Your other devices get the moods from there.</div>
          <div class="row" style={{ flexWrap: 'wrap' }}>
            <button class="btn primary" onClick={now} disabled={busy || !signedIn}>{busy ? 'Swapping…' : 'Swap now'}</button>
            <button class="btn" onClick={() => { disconnectDropbox('swap'); setState(null); }} disabled={busy}>Disconnect</button>
          </div>
          <div class="small muted">After you disconnect, the last stress file stays in Dropbox until you delete it there.</div>
        </>
      ) : (
        <>
          <div class="small muted">One device is enough: pick the one you open most.</div>
          <ol class="small" style={{ margin: 0, paddingLeft: '20px' }}>
            <li>Open the Dropbox app you made for the daily backup in the <a href="https://www.dropbox.com/developers/apps" target="_blank" rel="noreferrer">Dropbox App Console</a>. None yet? Follow the steps under Daily backup to Dropbox first.</li>
            <li>Check that its folder has <b>health</b> in its name: that's how LifeHelper finds it.</li>
            <li>Under Permissions tick <b>files.content.write</b> and <b>files.content.read</b>, and submit.</li>
            <li>Under Settings check that this redirect URI is listed: <code>{redirectUri()}</code></li>
            <li>Tap Connect here, then turn on mood sharing in LifeHelper on your PC.</li>
          </ol>
          <label class="field">Dropbox app key<input type="text" value={key} autocomplete="off" autocapitalize="off" onInput={(e) => setKey((e.target as HTMLInputElement).value)} /></label>
          <button class="btn primary" onClick={connect} disabled={busy || !key.trim() || !signedIn}>{busy ? 'Opening Dropbox…' : 'Connect'}</button>
          <div class="small muted">Dropbox gives this device access to that app's own folder and nothing else of yours. Nothing is sent before you connect.</div>
        </>
      )}
    </div>
  );
}
