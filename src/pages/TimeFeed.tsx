import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { formatWithYear } from '../data/dates';
import { connectDropbox, disconnectDropbox, redirectUri } from '../data/dropbox';
import { bringInTime, timeFeedState } from '../data/timeSpentFeed';

// Settings: how you spent your time, from LifeData's daily files in Dropbox.

export function TimeFeedCard() {
  const { model, config, saveSettings, signedIn, refresh, toast } = useApp();
  const saved = model?.settings.raw.lifedata_app_key?.trim() ?? '';
  const [key, setKey] = useState(saved);
  useEffect(() => setKey((k) => k || saved), [saved]);
  const [state, setState] = useState(timeFeedState);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // The day's own look runs in the background: show its result when it's in.
    const t = setInterval(() => setState(timeFeedState()), 3000);
    return () => clearInterval(t);
  }, []);
  const days = model?.timeSpent ?? [];
  const last = days[days.length - 1]?.date;

  const connect = async () => {
    const k = key.trim();
    if (!/^[a-z0-9]{8,40}$/i.test(k)) return toast("That doesn't look like a Dropbox app key.");
    setBusy(true);
    try {
      if (k !== saved) await saveSettings({ lifedata_app_key: k });
      await connectDropbox(k, 'time');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  const now = async () => {
    if (!config.healthSheetId || !model) return;
    setBusy(true);
    const n = await bringInTime(config.healthSheetId, model);
    const s = timeFeedState();
    setState(s);
    setBusy(false);
    toast(s?.error ? `That didn't work: ${s.error}` : n ? `${n} ${n === 1 ? 'day' : 'days'} brought in.` : 'Nothing new.');
    if (n) void refresh();
  };

  return (
    <div class="card stack" id="time-spent">
      <h2>Time spent, from LifeData</h2>
      <div class="small muted">Brings in how many minutes a day went to each group (Home, Work and so on), so Findings can look for links with your sleep, weight and the rest. Only those minutes are kept, in the {model?.settings.tabs.timeSpent} tab: not where you were.</div>
      {days.length > 0 && <div class="small"><b>{days.length} {days.length === 1 ? 'day' : 'days'}</b>, up to {formatWithYear(last!)}.{days.length < 60 && ' Findings needs about 60 before it can say anything.'}</div>}
      {state ? (
        <>
          {state.error && <div class="alert" role="alert"><b>The last look didn't work</b><p>{state.error}</p></div>}
          <div class="small muted">This device looks for new and corrected days once a day, when you open the dashboard. Your other devices get them from there.</div>
          <div class="row" style={{ flexWrap: 'wrap' }}>
            <button class="btn primary" onClick={now} disabled={busy || !signedIn}>{busy ? 'Looking…' : 'Look now'}</button>
            <button class="btn" onClick={() => { disconnectDropbox('time'); setState(null); }} disabled={busy}>Disconnect</button>
          </div>
        </>
      ) : (
        <>
          <div class="small muted">One device is enough: pick the one you open most.</div>
          <ol class="small" style={{ margin: 0, paddingLeft: '20px' }}>
            <li>In LifeData, open Your data › Feed your own apps and turn on the daily file with <b>Time by group</b>.</li>
            <li>Open LifeData's app in the <a href="https://www.dropbox.com/developers/apps" target="_blank" rel="noreferrer">Dropbox App Console</a>. Under Permissions, check that <b>files.metadata.read</b> and <b>files.content.read</b> are ticked.</li>
            <li>Under Settings add this redirect URI: <code>{redirectUri()}</code>, and check that public clients (PKCE) are allowed.</li>
            <li>Copy its <b>App key</b> (not the secret) into the box here.</li>
          </ol>
          <label class="field">LifeData's Dropbox app key<input type="text" value={key} autocomplete="off" autocapitalize="off" onInput={(e) => setKey((e.target as HTMLInputElement).value)} /></label>
          <button class="btn primary" onClick={connect} disabled={busy || !key.trim() || !signedIn}>{busy ? 'Opening Dropbox…' : 'Connect'}</button>
          <div class="small muted">Dropbox gives this device read-only access to LifeData's folder and nothing else of yours. The app only opens the daily files in it.</div>
        </>
      )}
    </div>
  );
}
