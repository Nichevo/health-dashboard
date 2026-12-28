import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { AllowanceUsed, readOverview, resetTime, stillToCopy } from '../data/database';
import { RECENT_DAYS } from '../data/store';
import { todayIso } from '../data/dates';
import { ROADMAP_COLUMNS } from '../data/roadmap';
import { loginEnds } from '../google/auth';
import { backupState } from '../data/dropbox';
import { timeFeedState } from '../data/timeSpentFeed';
import { swapState } from '../data/lifeHelper';
import { databaseLeads } from '../data/leads';
import { backupRow, buildStatus, databaseBackupRow, databaseMatchRow, databaseRows, feedRows, loginRows, phoneRows, sheetRow, sumsRows, swapRow, timeFeedRow, type Level, type StatusRow } from '../calc/status';

const LEVEL_LABEL: Record<Level, string> = { ok: 'Fine', due: 'Due', late: 'Behind', info: 'Note' };

function Row({ r }: { r: StatusRow }) {
  const body = (
    <>
      <span class={`dot ${r.level}`} role="img" aria-label={LEVEL_LABEL[r.level]} />
      <div class="grow">
        <div>{r.label}</div>
        <div class="small muted">{r.how}</div>
      </div>
      <div class="end">
        <div class={`val ${r.level}`}>{r.value}</div>
        {r.sub && <div class="small muted">{r.sub}</div>}
      </div>
    </>
  );
  return r.href ? <a class="status-row" href={r.href}>{body}</a> : <div class="status-row">{body}</div>;
}

export function StatusPage() {
  const { model, loading, refreshAll } = useApp();
  if (!model) return <div class="page"><h1>Status</h1><div class="card muted">Your data hasn't loaded yet.</div></div>;
  const st = buildStatus(model, todayIso());
  const tabName = model.settings.tabs.roadmap;

  return (
    <div class="page" style={{ maxWidth: '720px' }}>
      <a href="#/setup" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Settings</a>
      <div>
        <h1>Status</h1>
        <p class="muted" style={{ margin: 0 }}>What needs updating, what's missing, and what's planned.</p>
      </div>

      <div class="card">
        <div class="card-title"><h2>Needs updating</h2><span class="small muted">{st.toDo ? `${st.toDo} to do` : 'All up to date'}</span></div>
        {st.updates.length ? st.updates.map((r) => <Row key={r.key} r={r} />) : <div class="small muted">Nothing to track yet.</div>}
        <div class="small muted" style={{ marginTop: '8px' }}>How often each one is expected is set under Status reminders in Settings.</div>
      </div>

      <div class="card">
        <div class="card-title"><h2>Missing</h2><span class="small muted">{st.missing.length ? `${st.missing.length}` : 'Nothing'}</span></div>
        {st.missing.length ? st.missing.map((r) => <Row key={r.key} r={r} />) : <div class="small muted">Nothing missing.</div>}
      </div>

      <div class="card">
        <div class="card-title"><h2>This device</h2></div>
        {/* Once your own database leads, that has the backup. */}
        {[...loginRows(loginEnds(), Date.now()), ...(databaseLeads() ? [] : [backupRow(backupState(), todayIso())]), ...timeFeedRow(timeFeedState(), model.timeSpent[model.timeSpent.length - 1]?.date, todayIso()), ...swapRow(swapState(), model.moods[model.moods.length - 1]?.date, todayIso())].map((r) => <Row key={r.key} r={r} />)}
        <div class="small muted" style={{ marginTop: '8px' }}>When the dashboard login runs out, the app goes through Cloudflare's login and comes straight back. If Cloudflare asks who you are, that one time needs a tap.</div>
      </div>

      <DatabaseUse />

      <SheetReads model={model} loading={loading} refreshAll={refreshAll} />

      <div class="card">
        <div class="card-title"><h2>Planned</h2><span class="small muted">from the {tabName} tab</span></div>
        {!st.roadmapTab ? (
          <p class="small" style={{ margin: 0 }}>Add a tab called <b>{tabName}</b> with the columns {ROADMAP_COLUMNS.join(', ')}. Status can be Next, Later, Idea or Done. Each row shows up here.</p>
        ) : !st.planned.length ? (
          <div class="small muted">Nothing planned yet. Add rows to the {tabName} tab.</div>
        ) : (
          st.planned.map((p) => (
            <div class="status-row" key={p.item}>
              <span class="dot plan" aria-hidden="true" />
              <div class="grow">
                <div>{p.item}</div>
                <div class="small muted">{[p.area, p.notes].filter(Boolean).join(' · ')}</div>
              </div>
              <div class="end"><div class="val">{p.status || '–'}</div></div>
            </div>
          ))
        )}
        {st.done.length > 0 && (
          <details style={{ marginTop: '8px' }}>
            <summary class="small">Done ({st.done.length})</summary>
            <ul class="small" style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
              {st.done.map((d) => <li key={d.item}>{d.item}{d.area ? <span class="muted"> · {d.area}</span> : null}</li>)}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}

/** Whether your own database and the sheet keep up with each other, how much of the free plan it uses, and its last backup. Hidden while there is no database, or it can't be reached. */
function DatabaseUse() {
  const { config, signedIn } = useApp();
  const [rows, setRows] = useState<StatusRow[]>([]);
  useEffect(() => {
    let live = true;
    const show = (found: StatusRow[]) => { if (live) setRows(found); };
    readOverview().then(
      async (o) => {
        const together = async () => {
          if (o.leads === 'database') return [sheetRow(o, new Date())];
          const waiting = signedIn && config.healthSheetId ? await stillToCopy(config.healthSheetId, o.tabs).catch(() => []) : [];
          return [databaseMatchRow(o.checks, todayIso(), waiting.length), ...sumsRows(o.sums)];
        };
        show([...await together(), ...feedRows(o.healthsync, todayIso()), ...phoneRows(o.phone, o.leads, todayIso()), databaseBackupRow(o.backups, todayIso()), ...databaseRows(o, new Date(), resetTime())]);
      },
      (e) => { if (e instanceof AllowanceUsed) show(databaseRows(databaseLeads() ? 'database' : 'sheet', new Date(), resetTime())); },
    );
    return () => { live = false; };
  }, [signedIn, config.healthSheetId]);
  if (!rows.length) return null;
  return (
    <div class="card">
      <div class="card-title"><h2>Your own database</h2>{!databaseLeads() && <span class="small muted">being tested</span>}</div>
      {rows.map((r) => <Row key={r.key} r={r} />)}
    </div>
  );
}

const kb = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** How the last refresh went, and a button to read every row again. */
function SheetReads({ model, loading, refreshAll }: { model: NonNullable<ReturnType<typeof useApp>['model']>; loading: boolean; refreshAll: () => Promise<void> }) {
  const { lastRead: r, fullReadAt: full, own } = model.snapshot;
  return (
    <div class="card">
      <div class="card-title"><h2>Reading your {own ? 'database' : 'sheet'}</h2></div>
      {r ? (
        <div class="small">
          Last refresh at {clock(r.at)}: {r.kind === 'full' ? 'every row' : own ? 'what had changed' : `the last ${RECENT_DAYS} days`}{own ? '' : `, ${kb(r.bytes)}`} in {secs(r.ms)}.
        </div>
      ) : <div class="small muted">No refresh measured yet.</div>}
      <div class="small muted" style={{ marginTop: '4px' }}>
        {own ? 'This device keeps a copy, and only asks for the rows that changed.' : `Older rows come from the copy on this device. Every row is read again once a day${full ? ` (last at ${clock(full)})` : ''}.`}
      </div>
      <button class="btn" style={{ marginTop: '8px' }} onClick={() => void refreshAll()} disabled={loading}>{loading ? 'Reading…' : 'Reload everything'}</button>
    </div>
  );
}
