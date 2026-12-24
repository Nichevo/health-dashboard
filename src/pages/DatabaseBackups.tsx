import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { AllowanceUsed, type Overview, type Step, type TabResult } from '../data/database';
import { backUpDatabase, putBack, readBackup, shareDropbox, stopBackups, type BackupFile } from '../data/databaseBackup';
import { backupState } from '../data/dropbox';
import { databaseLeads } from '../data/leads';
import { Differences, Progress, num, rowsOf, said, when } from './databaseParts';

// Settings › Your own database: the daily backup in Dropbox, and testing or
// putting back one.

export function BackupsCard({ state, onChange }: { state: Overview; onChange: () => Promise<unknown> }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const { on, last, error } = state.backups;
  const here = backupState();
  const total = state.tabs.reduce((n, t) => n + t.rows, 0);

  const act = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setSent(0);
    try { await what(); toast(done); } catch (e) { toast(said(e)); }
    await onChange();
    setBusy(false);
  };

  return (
    <div class="card stack">
      <h2>Daily backup in Dropbox</h2>
      {last && <div class="small good" style={{ fontWeight: 600 }}>Last backup {when(last.at)}: {rowsOf(last.rows)}, {(last.bytes / 1e6).toFixed(1)} MB, in "{last.file}".</div>}
      {on && !last && <div class="small muted">Connected. No backup made yet.</div>}
      {error && <div class="alert" role="alert"><b>The last try didn't work</b><p>{error} {/connect/i.test(error) && <a href="#/setup">Open Settings</a>}</p></div>}
      <div class="small muted">Cloudflare sends the whole database to your Dropbox the first time you open the dashboard each day, on any device. There is a file for each weekday, replaced every week, and one for each month.</div>
      {busy && on && <div class="progress"><div style={{ width: `${Math.min(100, (sent / Math.max(1, total)) * 100)}%` }} /></div>}
      {on ? (
        <div class="row" style={{ flexWrap: 'wrap' }}>
          <button class="btn primary" onClick={() => act(() => backUpDatabase(undefined, setSent), 'Backup saved to Dropbox.')} disabled={busy || !total}>{busy ? 'Working…' : 'Back up now'}</button>
          <button class="btn" onClick={() => act(stopBackups, 'Daily backups are off. The ones in Dropbox stay there.')} disabled={busy}>Turn off</button>
        </div>
      ) : here ? (
        <button class="btn primary" onClick={() => act(() => shareDropbox(here.appKey, here.refresh), 'Daily backups are on.')} disabled={busy}>Turn on</button>
      ) : (
        <div class="small">First connect Dropbox: <a href="#/setup">Settings › Daily backup to Dropbox</a>. That takes a few minutes, once, and turns this on too.</div>
      )}
    </div>
  );
}

/** Tests a backup against the database, and puts it back if that's wanted. */
export function PutBackCard() {
  const [backup, setBackup] = useState<BackupFile>();
  const [step, setStep] = useState<Step>();
  const [results, setResults] = useState<TabResult[]>([]);
  const [notice, setNotice] = useState<string>();
  const stop = useRef<AbortController>();
  useEffect(() => () => stop.current?.abort(), []);

  const go = async (b: BackupFile, write: boolean) => {
    const ctl = new AbortController();
    stop.current = ctl;
    setNotice(undefined);
    setResults([]);
    setStep({ tab: '', index: 0, of: 1, doing: 'checking' });
    try {
      const all = await putBack(b, { write, signal: ctl.signal, onStep: setStep });
      const off = all.filter((r) => r.differences).length;
      setResults(all);
      setNotice(off ? `${num(all.length - off)} of ${num(all.length)} tabs match this backup.` : `All ${num(all.length)} tabs match this backup, cell by cell.`);
    } catch (e) {
      if (ctl.signal.aborted) return;
      setNotice(e instanceof AllowanceUsed ? 'Not finished: it reached today\'s share of the free allowance. Choose the backup again tomorrow; it carries on from here.' : said(e));
    } finally {
      if (!ctl.signal.aborted) setStep(undefined);
    }
  };
  const pick = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setBackup(undefined);
    setResults([]);
    setNotice(undefined);
    try {
      const b = await readBackup(file);
      setBackup(b);
      await go(b, false);
    } catch (err) {
      setNotice(said(err));
    }
  };

  const differ = results.reduce((n, r) => n + r.differences, 0);
  return (
    <>
      <div class="card stack">
        <h2>Test or restore a backup</h2>
        <div class="small muted">Choose a "Database" file from your Dropbox. It is compared with the database first, and nothing changes until you say so.</div>
        {backup && <div class="small">Made {when(backup.made)}: {rowsOf(backup.rows)} in {backup.tabs.size} {backup.tabs.size === 1 ? 'tab' : 'tabs'}.</div>}
        {step ? <Progress step={step} /> : <label class="btn">Choose a backup<input type="file" class="sr-only" onChange={(e) => void pick(e)} /></label>}
        {notice && <div class="small" role="status" style={{ fontWeight: 600 }}>{notice}</div>}
        {backup && differ > 0 && !step && (
          <>
            <button class="btn" onClick={() => void go(backup, true)}>Put {rowsOf(differ)} back</button>
            <div class="small muted">{databaseLeads() ? 'Your sheet keeps what it has. Once the two have been compared again, you choose here which of them is right.' : 'While your sheet is the master, the next daily comparison brings the sheet\'s values back.'}</div>
          </>
        )}
      </div>
      {differ > 0 && <Differences results={results} from="backup" />}
    </>
  );
}
