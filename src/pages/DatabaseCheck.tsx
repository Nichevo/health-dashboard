import type { Overview } from '../data/database';
import { keptUp, type KeptUp } from '../calc/status';
import { PROVEN_DAYS } from '../calc/takeOver';
import { formatShort, formatWithDay } from '../data/dates';
import { brief, cellsOf, num, place, rowsOf, shown, tabsOf, when } from './databaseParts';
import { deviceId } from '../data/device';
import type { DeviceCheck, SumsCheck } from '../../server/database';
import type { FeedNote } from '../../server/feed';

// Settings › Your own database: whether it keeps up with the sheet, and what it
// missed when it didn't. Also whether the app can work out what the sheet's
// formulas do, whether each device gets the same from both, and how healthsync
// is doing.

/** How it stands, in one line. */
function standing(k: KeptUp | null, waiting: string[] | undefined) {
  if (k?.missed != null) {
    if (!k.days) return `Last compared ${formatShort(k.last)}.`;
    return <b>Nothing missed since {formatShort(k.since!)}. That's {k.days >= PROVEN_DAYS ? `${k.days} days.` : `${k.days} of the ${PROVEN_DAYS} days it needs to prove itself.`}</b>;
  }
  if (!waiting) return null;
  if (waiting.length) return `The first copy isn't finished: ${tabsOf(waiting.length)} still to come. It carries on by itself, or press Copy and check.`;
  if (!k) return 'Not compared yet. That happens by itself, the next time you open the dashboard.';
  return `Everything was copied on ${formatShort(k.last)}. From the next day on, this also shows whether anything was missed.`;
}

/** `waiting` are the tabs no copy has reached yet, once that is known. */
export function CheckCard({ state, waiting }: { state: Overview; waiting: string[] | undefined }) {
  const k = keptUp(state.checks);
  const line = standing(k, waiting);
  const missed = state.checks.filter((c) => c.missed).slice(0, 5);
  return (
    <div class="card stack">
      <div class="card-title">
        <h2>Keeping up with your sheet</h2>
        {!!k?.missed && <span class="status-pill warn">{rowsOf(k.missed)} differed</span>}
        {k?.missed === 0 && !waiting?.length && <span class="status-pill good">Match</span>}
      </div>
      {line && <div class="small">{line}</div>}
      <div class="small muted">What you enter in the app or type in the sheet is sent here as soon as the app sees it. Once a day, on the first device you open, everything is also compared cell by cell, and whatever is missing is copied.</div>
      {missed.map((c) => (
        <div key={c.day}>
          <b class="small">{formatWithDay(c.day)}: {rowsOf(c.missed!)} differed, put right</b>
          <ul class="small" style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
            {c.cells.slice(0, 8).map((x) => (
              <li key={`${x.tab} ${x.cell}`}>{place(x)}: sheet {shown(x.sheet)}, database {shown(x.database)}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const HARMLESS = 'What your sheet has is what the app uses, so nothing goes wrong. It has to be put right before the database can take over.';

/** What the app gets for the columns with formulas, against what the sheet gets. */
export function SumsCard({ sums: s }: { sums: SumsCheck }) {
  return (
    <div class="card stack">
      <div class="card-title">
        <h2>What your sheet works out</h2>
        {s.other ? <span class="status-pill warn">{cellsOf(s.other)} differ{s.other === 1 && 's'}</span> : <span class="status-pill good">Same</span>}
      </div>
      <div class="small">
        <b>{s.other ? `The app gets something else in ${cellsOf(s.other)}.` : `The app gets the same answers${s.since && s.since !== s.day ? `, every day since ${formatShort(s.since)}` : ''}.`}</b>
        {' '}Compared on {formatShort(s.day)}: {cellsOf(s.cells)}.
        {!!s.other && ` ${HARMLESS}`}
      </div>
      {!!s.other && (
        <ul class="small" style={{ margin: 0, paddingLeft: '18px' }}>
          {s.examples.map((x) => <li key={`${x.tab} ${x.cell}`}>{place(x)}: sheet {brief(x.sheet)}, app {brief(x.app)}</li>)}
        </ul>
      )}
      <div class="small muted">Columns such as Chg, Kg FCST, Fast hours and the food scores come from formulas in your sheet. They have to carry on without it, so the app works them out too, and holds its answers against the sheet's once a day.</div>
      {s.own > 0 && <div class="small muted">{cellsOf(s.own)} {s.own === 1 ? 'holds' : 'hold'} something you put there by hand instead. {s.own === 1 ? 'That stays as it is.' : 'Those stay as they are.'}</div>}
    </div>
  );
}

/** Whether each device gets the same from the database as from the sheet, and what it saves comes out the same. */
export function DevicesCard({ devices }: { devices: DeviceCheck[] }) {
  const off = devices.filter((d) => d.other);
  const entered = devices.filter((d) => d.entered.cells);
  const total = entered.reduce((n, d) => n + d.entered.cells, 0);
  const wrong = entered.reduce((n, d) => n + d.entered.other, 0);
  const me = deviceId();
  return (
    <div class="card stack">
      <div class="card-title">
        <h2>Reading from your database</h2>
        {off.length ? <span class="status-pill warn">{rowsOf(off.reduce((n, d) => n + d.other, 0))} differ</span> : <span class="status-pill good">Same</span>}
      </div>
      <div class="small muted">Once a day, each device you use also reads everything the app shows from the database, the way it will when that takes over. After the first time it only asks for the rows that changed.</div>
      <div>
        {devices.map((d) => (
          <div class="status-row" key={d.id}>
            <div class="grow">
              <div>{d.name}{d.id === me && ' (this one)'}</div>
              <div class="small muted">{d.since && d.since !== d.day && `Same as the sheet since ${formatShort(d.since)}. `}Last looked on {formatShort(d.day)}: {d.asked < d.rows ? `${num(d.asked)} of ${rowsOf(d.rows)} had changed.` : `${rowsOf(d.rows)}.`}</div>
              {d.examples.map((x) => <div class="small" key={`${x.tab} ${x.cell}`}>{place(x)}: sheet {brief(x.sheet)}, database {brief(x.database)}</div>)}
            </div>
            <span class={`status-pill ${d.other ? 'warn' : 'good'}`}>{d.other ? `${rowsOf(d.other)} differ` : 'Same'}</span>
          </div>
        ))}
      </div>
      {total > 0 && <div class="small">What you save is checked too. {wrong ? <b>The app would have stored {num(wrong)} of {cellsOf(total)} differently.</b> : `The app would have stored all ${cellsOf(total)} the way the sheet did.`}</div>}
      {wrong > 0 && (
        <ul class="small" style={{ margin: 0, paddingLeft: '18px' }}>
          {entered.flatMap((d) => d.entered.examples.map((x) => <li key={`${d.id} ${x.cell}`}>{x.cell}: entered {brief(x.typed)}, sheet {brief(x.sheet)}, app {brief(x.app)}</li>))}
        </ul>
      )}
      {(off.length > 0 || wrong > 0) && <div class="small">{HARMLESS}</div>}
    </div>
  );
}

/** What to do once, so that healthsync can put its rows in here. Its key is a service token of Cloudflare Access. */
export function ConnectFeedCard() {
  return (
    <div class="card stack">
      <div class="card-title">
        <h2>Oura and FatSecret</h2>
        <span class="status-pill">Not connected</span>
      </div>
      <div class="small">healthsync, the program on your computer that fetches these every morning, only fills your sheet so far. Connect it once and it fills both. It gets a key of its own, which opens nothing but the tabs that it fills.</div>
      <details>
        <summary class="small">Connect it, on that computer</summary>
        <ol class="small" style={{ margin: 0, paddingLeft: '20px' }}>
          <li>Open <a href="https://one.dash.cloudflare.com/?to=/:account/access/service-auth/service-tokens" target="_blank" rel="noreferrer">Service Tokens in Cloudflare</a> (Zero Trust, Access controls, Service credentials) and choose <b>Create Service Token</b>. Name it <b>healthsync</b> and generate it. Leave that page open, because it shows the secret only once.</li>
          <li>In another tab, open <b>Applications</b> under Access controls and edit this dashboard. Add a new policy: name it <b>healthsync</b>, with the action <b>Service Auth</b>, and Include, Service Token, healthsync. Save the policy, then the application. Leave the policy for yourself as it is.</li>
          <li>In the folder of healthsync, double-click <b>update.bat</b> and then <b>connect_database.bat</b>.</li>
          <li>That asks for the address of your dashboard, which is <code>{location.origin}</code>, and for the Client ID and Client Secret of step 1.</li>
        </ol>
      </details>
    </div>
  );
}

/** How the last run of healthsync went, and whether what it had sent before was still the same here. */
export function FeedCard({ feed: { at, how, notes, before, since, waiting }, own }: { feed: FeedNote; own: boolean }) {
  const other = before?.other ?? 0;
  return (
    <div class="card stack">
      <div class="card-title">
        <h2>Oura and FatSecret</h2>
        {how === 'failed' ? <span class="status-pill warn">Failed</span> : other ? <span class="status-pill warn">{rowsOf(other)} differed</span> : how === 'warning' ? <span class="status-pill warn">With a note</span> : <span class="status-pill good">Fine</span>}
      </div>
      <div class="small">
        <b>healthsync last ran {when(at)}{how === 'failed' ? ', and couldn\'t finish.' : '.'}</b>
        {before && ` ${other ? `Of the ${rowsOf(before.rows)} it had sent before, ${rowsOf(other)} had something else on ${formatShort(before.day)}.` : `The ${rowsOf(before.rows)} it had sent before were all the same here${since && since !== before.day ? `, every time since ${formatShort(since)}` : ''}.`}`}
      </div>
      {(notes.length > 0 || other > 0) && (
        <ul class="small" style={{ margin: 0, paddingLeft: '18px' }}>
          {notes.map((n) => <li key={n}>{n}</li>)}
          {before?.examples.map((x) => <li key={`${x.tab} ${x.cell}`}>{place(x)}: healthsync {brief(x.sent)}, database {brief(x.database)}</li>)}
        </ul>
      )}
      {waiting > 0 && <div class="small">{num(waiting)} {waiting === 1 ? 'day' : 'days'} of food {waiting === 1 ? 'is' : 'are'} still to come from FatSecret. Each run brings in some of them.</div>}
      <div class="small muted">healthsync is the program on your computer that fetches these every morning. {own ? 'It puts them straight in here, and your sheet gets them from here.' : 'It puts them in your sheet and in here. Before each run it looks whether what it sent the last time is still the same.'}</div>
    </div>
  );
}
