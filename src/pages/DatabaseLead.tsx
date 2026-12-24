import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { gates, type Gate } from '../calc/takeOver';
import { bringUpToDate, lookApart, settleApart, type Telling } from '../data/apart';
import type { Overview } from '../data/database';
import { formatShort, todayIso } from '../data/dates';
import { deviceId } from '../data/device';
import { getReady, letDatabaseLead, letSheetLead, type Ready } from '../data/handOver';
import { date as settingDate } from '../data/settings';
import { tabCopies } from '../data/snapshot';
import * as google from '../google/auth';
import type { TabApart } from '../../server/leads';
import { AskFirst, Working, brief, cellsOf, place, rowsOf, said, tabsOf, when, type Work } from './databaseParts';

// Settings › Your own database: the switch from your sheet to the database, how
// the sheet follows after that, and the way back.

interface CardProps {
  state: Overview;
  work: Work;
  /** Reads again how things stand. */
  onChange: () => Promise<unknown>;
}

/** What goes on in these cards. There's only one of them at a time, and how the switch went shows in the other one. */
const LEAD = 'lead';
/** The setting with the day you said that the Data page is as easy as the sheet. */
const YOURS = 'data_page_ready';

const total = (tabs: TabApart[], of: (t: TabApart) => number) => tabs.reduce((n, t) => n + of(t), 0);

// ---------- while your sheet leads ----------

export function TakeOverCard({ state, waiting, work, onChange }: CardProps & { waiting: string[] | undefined }) {
  const { config, model, signedIn, saveSettings, refresh, toast } = useApp();
  const [ready, setReady] = useState<Ready>();
  /** What you just said, until it comes back with your settings. */
  const [saidNow, setSaidNow] = useState<string>();
  const id = config.healthSheetId;
  if (!model || !id) return null;

  const yours = settingDate(saidNow ?? model.settings.raw[YOURS]) ?? null;
  const all = gates(state, waiting, yours, todayIso(), deviceId());
  const left = all.filter((g) => !g.ok).length;
  const say = async (day: string) => {
    setSaidNow(day);
    try { await saveSettings({ [YOURS]: day }); } catch (e) { setSaidNow(undefined); toast(said(e)); }
  };
  const tryOut = () => work.start(LEAD, 'Try it out', async (o) => {
    setReady(undefined);
    const now = await getReady(id, tabCopies(model.snapshot), o);
    setReady(now);
    return `That works. ${readyWith(now)}`;
  });
  const handOver = () => work.start(LEAD, 'Let the database lead', async (o) => {
    const now = await letDatabaseLead(id, tabCopies(model.snapshot), o);
    await refresh();
    await onChange();
    return `Your database leads from now on. ${readyWith(now)}`;
  });

  return (
    <div class="card stack">
      <div class="card-title">
        <h2>When the database can take over</h2>
        <span class={`status-pill${left ? '' : ' good'}`}>{left ? `${left} to go` : 'Ready'}</span>
      </div>
      <div class="small muted">From then on the app saves straight into your own database, opens without Google, and keeps your sheet up to date for you. It only happens when you say so, and you can go back at any time.</div>
      <div>{all.map((g) => <GateRow key={g.key} g={g} onSay={say} />)}</div>
      <Working work={work} by={LEAD} note="It takes a minute or two.">
        <div class="row wrap">
          <button class="btn" onClick={() => void tryOut()} disabled={!!work.on || !signedIn}>Try it out</button>
          {!left && (
            <AskFirst
              primary label="Let the database lead" yes="Yes, let it lead" disabled={!!work.on || !signedIn} onYes={() => void handOver()}
              about="What you enter goes into your database, on every device. Your sheet gets it a few seconds later. What you still type in the sheet itself is brought across once a day."
            />
          )}
        </div>
        <div class="small muted">{signedIn ? 'Try it out does everything the switch needs, but not the switch itself. Your sheet still leads after it.' : 'Sign in to Google first, so the app can read the sheet.'}</div>
      </Working>
      {!!ready?.only.length && !work.on && <OnlySheet only={ready.only} />}
    </div>
  );
}

const readyWith = ({ tabs, rows, worked, byHand }: Ready) => [
  `${tabsOf(tabs)} with ${rowsOf(rows)} are the same on both sides.`,
  worked ? `The app works out ${cellsOf(worked)} itself${byHand ? `, and leaves the ${byHand} alone that you changed by hand` : ''}.` : '',
].filter(Boolean).join(' ');

function GateRow({ g, onSay }: { g: Gate; onSay: (day: string) => Promise<void> }) {
  const mine = g.key === 'yours';
  return (
    <div class="status-row">
      <div class="grow">
        <div>{g.label}</div>
        <div class="small muted">{g.how}{g.href && !g.ok && <> · <a href={g.href}>Settings</a></>}{mine && g.ok && <> · <button class="link-btn" onClick={() => void onSay('')}>Take that back</button></>}</div>
      </div>
      {mine && !g.ok
        ? <button class="btn small-btn" onClick={() => void onSay(todayIso())}>Yes, it is</button>
        : <span class={`status-pill${g.ok ? ' good' : ''}`}>{g.ok ? 'Yes' : 'Not yet'}</span>}
    </div>
  );
}

function OnlySheet({ only }: { only: Ready['only'] }) {
  return (
    <details>
      <summary class="small">Columns that only your sheet works out ({only.reduce((n, t) => n + t.columns.length, 0)})</summary>
      <div class="small muted" style={{ marginTop: '6px' }}>They keep what's in them now. New rows get nothing there once the database leads.</div>
      <ul class="small" style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
        {only.map((t) => <li key={t.tab}><b>{t.tab}</b>: {t.columns.join(', ')}</li>)}
      </ul>
    </details>
  );
}

// ---------- while your own database leads ----------

/** This long behind is more than the few seconds it usually takes (ms). */
const BEHIND_MS = 60 * 60_000;

export function SheetCard({ state: { inSheet, apart }, work, onChange }: CardProps) {
  const { config, refresh, toast } = useApp();
  const [access, setAccess] = useState<Awaited<ReturnType<typeof google.quietSignIn>>>();
  useEffect(() => {
    void google.quietSignIn().then((now) => { setAccess(now); if (now === 'needed') google.warmUp(); });
  }, []);
  const id = config.healthSheetId;
  if (!id) return null;

  /** `use` says what the button does; what the app shows is read again when that can have changed it. */
  const go = (label: string, use: (o: Required<Telling>) => Promise<string>, changes = false) => void work.start(LEAD, label, async (o) => {
    try { return await use(o); } finally {
      if (changes) await refresh();
      await onChange();
    }
  });
  const signIn = () => google.getToken(true).then(() => setAccess('ok'), (e) => toast(said(e)));

  const since = inSheet?.waiting;
  const late = !!since && Date.now() - Date.parse(since) > BEHIND_MS;
  const differ = apart?.apart ?? [];
  const choose = differ.filter((t) => !t.missing);
  return (
    <div class="card stack">
      <div class="card-title">
        <h2>Your Google sheet</h2>
        {choose.length ? <span class="status-pill warn">{tabsOf(choose.length)} to look at</span>
          : since ? <span class={`status-pill${late ? ' warn' : ''}`}>Behind</span> : <span class="status-pill good">Up to date</span>}
      </div>
      <div class="small"><b>{since ? `What you saved since ${when(since)} isn't in it yet.` : 'It has everything you saved.'}</b>{!since && inSheet?.at && ` Last brought up to date ${when(inSheet.at)}.`}</div>
      <div class="small muted">What you enter goes into your database, and a few seconds later into your sheet. So you can look things up there as before, and go back to it at any time.</div>
      {access === 'needed' && (
        <div class="alert" role="status">
          <b>This device isn't signed in to Google</b>
          <p>The dashboard doesn't need that any more. It's only for keeping your sheet up to date, and any device that is signed in does that.</p>
          <button class="btn" style={{ marginTop: '10px' }} onClick={() => void signIn()}>Sign in to Google</button>
        </div>
      )}
      {apart && <Compared day={apart.day} taken={apart.taken} same={!differ.length} />}
      <Working work={work} by={LEAD}>
        {differ.map((t) => (
          <Differs
            key={t.name} t={t} disabled={!!work.on}
            onUse={(use) => go(use === 'sheet' ? 'Use the sheet\'s' : 'Put the sheet right', async (o) => {
              const now = await settleApart(id, t.name, use, o);
              return now.apart.some((x) => x.name === t.name) ? `Something in ${t.name} still isn't the same. What's left is listed here.` : `${t.name} is the same in both again.`;
            }, use === 'sheet')}
          />
        ))}
        <div class="row wrap">
          {since && <button class="btn primary" onClick={() => go('Bring it up to date', async () => { await bringUpToDate(id); return 'Your sheet has everything now.'; })} disabled={!!work.on}>Bring it up to date</button>}
          <button class="btn" onClick={() => go('Compare now', async (o) => told(await lookApart(id, todayIso(), o)), true)} disabled={!!work.on}>Compare now</button>
          <AskFirst
            label="Go back to the sheet" yes="Yes, go back" disabled={!!work.on}
            about="Your sheet leads again, with everything you've entered since the switch. The app saves there, and the database follows, the way it was before."
            onYes={() => go('Go back to the sheet', async (o) => { await letSheetLead(id, o); return 'Your sheet leads again.'; }, true)}
          />
        </div>
      </Working>
    </div>
  );
}

const told = ({ taken, apart }: { taken: TabApart[]; apart: TabApart[] }) => [
  taken.length ? `${cellsOf(total(taken, (t) => t.more))} from your sheet ${total(taken, (t) => t.more) === 1 ? 'has' : 'have'} been taken over.` : '',
  apart.length ? `${tabsOf(apart.length)} ${apart.length === 1 ? 'isn\'t' : 'aren\'t'} the same, listed here.` : taken.length ? '' : 'Both have the same.',
].filter(Boolean).join(' ');

/** How the last comparison went, with what was new in the sheet. */
function Compared({ day, taken, same }: { day: string; taken: TabApart[]; same: boolean }) {
  return (
    <div>
      <div class="small">Last compared on {formatShort(day)}{same ? `: ${taken.length ? 'the same, after this was brought across from your sheet:' : 'the same.'}` : taken.length ? '. New in your sheet, and brought across:' : '.'}</div>
      {taken.length > 0 && (
        <ul class="small" style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
          {taken.map((t) => <li key={t.name}><b>{t.name}</b>, {cellsOf(t.more)}{t.cells.length ? `, such as ${place(t.cells[0])}: ${brief(t.cells[0].sheet)}` : ''}</li>)}
        </ul>
      )}
    </div>
  );
}

/** A tab that isn't the same in the sheet, and what to do about it. */
function Differs({ t, disabled, onUse }: { t: TabApart; disabled: boolean; onUse: (use: 'sheet' | 'database') => void }) {
  if (t.missing) {
    return (
      <div>
        <b class="small">{t.name}</b>
        <div class="small">Your sheet has no tab with this name any more. In the database it has {rowsOf(t.rows)}, and there it stays.</div>
        <button class="btn small-btn" style={{ marginTop: '6px' }} onClick={() => onUse('database')} disabled={disabled}>Put it back in the sheet</button>
      </div>
    );
  }
  const parts = [t.other && `${cellsOf(t.other)} with something else`, t.more && `${cellsOf(t.more)} only in the sheet`, t.less && `${cellsOf(t.less)} only in the database`].filter(Boolean);
  return (
    <div>
      <b class="small">{t.name}: {rowsOf(t.rows)} {t.rows === 1 ? 'isn\'t' : 'aren\'t'} the same</b>
      <div class="small">{parts.join(', ')}. Which of the two is right?</div>
      <ul class="small" style={{ margin: '4px 0 6px', paddingLeft: '18px' }}>
        {t.cells.slice(0, 8).map((x) => <li key={x.cell}>{place(x)}: sheet {brief(x.sheet)}, database {brief(x.database)}</li>)}
      </ul>
      <div class="row wrap">
        <AskFirst label="Use the sheet's" yes="Yes, use the sheet's" disabled={disabled} onYes={() => onUse('sheet')} about={`The database gets what your sheet has in ${t.rows === 1 ? 'this row' : 'these rows'}.${t.less ? ` That clears ${cellsOf(t.less)} that your sheet has nothing in.` : ''}`} />
        <AskFirst label="Put the sheet right" yes="Yes, change the sheet" disabled={disabled} onYes={() => onUse('database')} about={`Your sheet gets what the database has in ${t.rows === 1 ? 'this row' : 'these rows'}.${t.more ? ` That clears ${cellsOf(t.more)} that the database has nothing in.` : ''}`} />
      </div>
    </div>
  );
}
