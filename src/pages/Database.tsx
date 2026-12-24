import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { LoginEnded, NotSetUp, readOverview, resetTime, stillToCopy, yourTabs, type Overview, type TabResult, type TabState } from '../data/database';
import { compare, compareSums, comparisons } from '../data/databaseSync';
import { checkOwnRead } from '../data/ownCheck';
import { databaseLeads, goBy } from '../data/leads';
import { tabCopies } from '../data/snapshot';
import { dayShare } from '../calc/status';
import { formatShort } from '../data/dates';
import { BackupsCard, PutBackCard } from './DatabaseBackups';
import { CheckCard, ConnectFeedCard, DevicesCard, FeedCard, SumsCard } from './DatabaseCheck';
import { SheetCard, TakeOverCard } from './DatabaseLead';
import { PhoneCard } from './DatabasePhone';
import { Differences, Working, num, rowsOf, said, tabsOf, useWork, when } from './databaseParts';
import { BULK, FREE, type Usage } from '../../server/limits';

// Settings › Your own database. While the sheet leads: whether the database
// keeps up with it, copying the sheet into it by hand, and what it takes before
// the database can take over. After that: whether the sheet follows. And always
// its backups, and how much of the free plan it uses.

const share = (n: number, of: number) => (n > 0 && n / of < 0.01 ? 'under 1%' : `${Math.round((n / of) * 100)}%`);
const used = (u: Usage) => `${num(u.written)} rows written (${share(u.written, FREE.written)} of the free ${num(FREE.written)}) and ${num(u.read)} read (${share(u.read, FREE.read)} of ${num(FREE.read)})`;

/** Copying from the sheet, and comparing with it, for useWork. */
const COPY = 'copy';

export function DatabasePage() {
  const { config, model, signedIn, refresh, toast } = useApp();
  const [state, setState] = useState<Overview>();
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string>();
  const [loginEnded, setLoginEnded] = useState(false);
  const [waiting, setWaiting] = useState<string[]>();
  const [results, setResults] = useState<TabResult[]>([]);
  const alive = useRef(true);
  const id = config.healthSheetId;

  /** Shows what is wrong with the page as a whole. False when it isn't about that. */
  const failed = (e: unknown): boolean => {
    if (e instanceof NotSetUp) setMissing(true);
    else if (e instanceof LoginEnded) setLoginEnded(true);
    else return false;
    return true;
  };
  const work = useWork(failed);
  /** True once the database answers. */
  const load = async (): Promise<boolean> => {
    try {
      const s = await readOverview();
      if (!alive.current) return true;
      setState(s);
      setMissing(false);
      // The switch was made on another device, so this one goes along.
      if ((s.leads === 'database') !== databaseLeads()) { goBy(s.leads); void refresh(); }
      return true;
    } catch (e) {
      if (alive.current && !failed(e)) setError(said(e));
      return false;
    }
  };
  const again = async () => {
    setError(undefined);
    if (!(await load()) && alive.current) toast('Not connected yet. After a redeploy it can take a minute or two.');
  };
  useEffect(() => {
    void load();
    // The daily one may finish while this page is open.
    const ended = () => void load();
    comparisons.addEventListener('end', ended);
    return () => { alive.current = false; comparisons.removeEventListener('end', ended); };
  }, []);

  const own = state ? state.leads === 'database' : databaseLeads();
  // Tabs that no copy has reached yet. Without this the list below would look complete when it isn't.
  useEffect(() => {
    if (!state || own || !signedIn || !id) return;
    stillToCopy(id, state.tabs).then((names) => { if (alive.current) setWaiting(names); }, () => {});
  }, [state, own, signedIn, id]);

  const go = (copy: boolean) => void work.start(COPY, copy ? 'Copy and check' : 'Check only', async ({ signal, onStep }) => {
    if (!id) return '';
    setError(undefined);
    setResults([]);
    const copies = model && tabCopies(model.snapshot);
    const all = await compare(id, copies, { copy, signal, onStep, onResult: (r) => setResults((rs) => [...rs, r]) });
    onStep({ tab: '', index: 1, of: 1, doing: 'checking' });
    // Their cards say how these went, and on which day. What can't be done now is done tomorrow.
    if (copies) await compareSums(id, copies).catch(() => {});
    if (copies && copy) await checkOwnRead(id, copies).then(load, () => {});
    const off = all.filter((r) => r.differences || r.empty).length;
    return off ? `${num(all.length - off)} of ${tabsOf(all.length)} match. The others are listed below.` : `All ${tabsOf(all.length)} match the sheet, cell by cell.`;
  });

  const tabs = yourTabs(state?.tabs ?? []);
  return (
    <div class="page" style={{ maxWidth: '720px' }}>
      <a href="#/setup" style={{ fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' }}>‹ Settings</a>
      <div>
        <h1>Your own database</h1>
        <p class="muted" style={{ margin: 0 }}>{own
          ? 'Everything you enter is saved here, and the dashboard reads it from here. Your Google Sheet is kept up to date from it.'
          : 'Being tested. Your Google Sheet is still the master: keep entering and fixing things as you do now. Nothing here changes the sheet.'}</p>
      </div>

      {loginEnded && (
        <div class="alert" role="alert">
          <b>Your dashboard login has run out</b>
          <p><a href={`/api/auth/login?back=${encodeURIComponent('#/setup/database')}`}>Log in again</a>. It brings you straight back here.</p>
        </div>
      )}
      {error && <div class="alert" role="alert"><b>That didn't work</b><p>{error}</p></div>}

      {missing ? <SetUp onAgain={again} /> : (
        <>
          {!own && state?.sheet && state.sheet !== id && (
            <div class="alert" role="status"><b>This is a copy of another sheet</b><p>So nothing goes into it by itself from this device. Copy and check replaces it with the sheet you have connected here.</p></div>
          )}
          {state && own && <SheetCard state={state} work={work} onChange={load} />}
          {state && !own && tabs.length > 0 && <TakeOverCard state={state} waiting={waiting} work={work} onChange={load} />}
          {state && !own && tabs.length > 0 && <CheckCard state={state} waiting={waiting} />}
          {!own && state?.sums && <SumsCard sums={state.sums} />}
          {!own && !!state?.devices?.length && <DevicesCard devices={state.devices} />}
          {state?.healthsync ? <FeedCard feed={state.healthsync} own={own} /> : tabs.length > 0 && <ConnectFeedCard />}
          {state && tabs.length > 0 && <PhoneCard phone={state.phone} own={own} onChange={load} />}
          {!own && (
            <div class="card stack">
              <h2>Copy from the sheet</h2>
              <div class="small muted">Copies every tab, then reads it all back and compares each cell. Only rows that changed since last time are sent. The first copy is the big one and may need a second day. After that it happens by itself once a day, and this does it now.</div>
              <Working work={work} by={COPY} note="If it's interrupted, the next copy carries on from there.">
                <div class="row wrap">
                  <button class="btn primary" onClick={() => go(true)} disabled={!!work.on || !signedIn || !state}>Copy and check</button>
                  <button class="btn" onClick={() => go(false)} disabled={!!work.on || !signedIn || !tabs.length}>Check only</button>
                </div>
                {!signedIn && <div class="small muted">Sign in to Google first, so the app can read the sheet.</div>}
              </Working>
            </div>
          )}

          {!own && results.some((r) => r.differences || r.empty) && <Differences results={results} from="sheet" />}
          {state && <Tabs tabs={tabs} waiting={own ? [] : waiting ?? []} busy={!!work.on} />}
          {state && <BackupsCard state={state} onChange={load} />}
          {tabs.length > 0 && <PutBackCard />}
          {state && <Allowance state={state} />}
        </>
      )}
    </div>
  );
}

function Allowance({ state }: { state: Overview }) {
  const busiest = [...state.days].sort((a, b) => dayShare(b) - dayShare(a))[0];
  return (
    <div class="card stack" style={{ gap: '4px' }}>
      <h2>Free allowance</h2>
      <div class="small">Today: {used(state.usage)}.</div>
      {busiest && state.days.length > 1 && <div class="small">Busiest day lately, {formatShort(busiest.day)}: {used(busiest)}.</div>}
      <div class="small">Size: {(state.bytes / 1e6).toFixed(1)} MB of {FREE.bytes / 1e6} MB.</div>
      <div class="small muted">The allowance is shared with your other Cloudflare apps, so copies and checks stop for the day at {num(BULK.written)} rows written or {num(BULK.read)} read. It starts again each day at {resetTime()}. The Status page warns you if everyday use creeps up.</div>
    </div>
  );
}

function Tabs({ tabs, waiting, busy }: { tabs: TabState[]; waiting: string[]; busy: boolean }) {
  if (!tabs.length) return busy ? null : <div class="card muted">Nothing has been copied yet.</div>;
  return (
    <div class="card">
      <div class="card-title"><h2>In the database</h2><span class="small muted">{rowsOf(tabs.reduce((n, t) => n + t.rows, 0))} in {tabsOf(tabs.length)}</span></div>
      {waiting.length > 0 && (
        <div class="status-row">
          <div class="grow">
            <div><b>{waiting.length === 1 ? '1 tab is' : `${waiting.length} tabs are`} still to come</b></div>
            <div class="small muted">{waiting.join(', ')}</div>
          </div>
          <span class="status-pill warn">Not copied yet</span>
        </div>
      )}
      {tabs.map((t) => (
        <div class="status-row" key={t.name}>
          <div class="grow">
            <div>{t.name}</div>
            <div class="small muted">{rowsOf(t.rows)}{t.checkedAt ? ` · checked ${when(t.checkedAt)}` : ''}</div>
          </div>
          <span class={`status-pill ${t.differences ? 'warn' : 'good'}`}>{t.differences ? `${num(t.differences)} ${t.differences === 1 ? 'differs' : 'differ'}` : 'Matches'}</span>
        </div>
      ))}
    </div>
  );
}

function SetUp({ onAgain }: { onAgain: () => Promise<void> }) {
  return (
    <div class="card stack">
      <h2>Set it up once in Cloudflare</h2>
      <div class="small muted">The database is on Cloudflare's free plan, and only this site can reach it, after your Cloudflare login.</div>
      <ol class="small" style={{ margin: 0, paddingLeft: '20px' }}>
        <li>In the <a href="https://dash.cloudflare.com/?to=/:account/workers/d1" target="_blank" rel="noreferrer">Cloudflare dashboard</a> open <b>D1 SQL database</b> and choose <b>Create Database</b>. Give it any name, and pick the location nearest you.</li>
        <li>Open <b>Workers &amp; Pages</b>, then this dashboard's project, then <b>Settings › Bindings › Add › D1 database</b>, for Production.</li>
        <li>Type <code>HEALTH_DB</code> as the variable name, choose the new database, and save.</li>
        <li>Under <b>Deployments</b>, open the menu on the newest production one and choose <b>Retry deployment</b>.</li>
      </ol>
      <button class="btn primary" onClick={() => void onAgain()}>I've done that, check again</button>
    </div>
  );
}

/** The link to this page in Settings. */
export function DatabaseLink() {
  return (
    <a class="card between" href="#/setup/database" style={{ color: 'inherit' }}>
      <div>
        <h2 style={{ margin: 0 }}>Your own database</h2>
        <div class="small muted">{databaseLeads() ? 'Where everything is saved. Your sheet is kept up to date from it' : 'Being tested. Keeps up with your sheet by itself, with a daily check'}</div>
      </div>
      <span aria-hidden="true">›</span>
    </a>
  );
}
