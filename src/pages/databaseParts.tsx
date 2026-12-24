import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { AllowanceUsed, allowanceResets, resetTime, type Cell, type Step, type TabResult } from '../data/database';
import { NotNow, type Telling } from '../data/apart';
import { formatWithDay } from '../data/dates';

// What the cards on Settings › Your own database share: how numbers, times and
// cells are written, and doing something that takes a while.

export const num = (n: number) => n.toLocaleString('en-NZ');
export const rowsOf = (n: number) => `${num(n)} ${n === 1 ? 'row' : 'rows'}`;
export const cellsOf = (n: number) => `${num(n)} ${n === 1 ? 'cell' : 'cells'}`;
export const tabsOf = (n: number) => `${num(n)} ${n === 1 ? 'tab' : 'tabs'}`;
export const when = (iso: string) => new Date(iso).toLocaleString('en-NZ', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
export const shown = (c: Cell) => (c === '' ? 'blank' : typeof c === 'string' && c.length > 40 ? `${c.slice(0, 40)}…` : String(c));
/** The same without the digits nobody needs. */
export const brief = (c: Cell) => shown(typeof c === 'number' ? Number(c.toFixed(3)) : c);
export const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** When the free allowance starts again, e.g. "1:00 pm on Thursday". */
const resetsOn = () => `${resetTime()} on ${allowanceResets().toLocaleDateString('en-NZ', { weekday: 'long' })}`;

/** Where a cell is, in words. */
export const place = (x: { tab?: string; cell: string; day?: string | null; column: string }) =>
  [x.tab, x.day ? formatWithDay(x.day) : `row ${x.cell.replace(/\D/g, '')}`, x.column || `column ${x.cell.replace(/\d/g, '')}`].filter(Boolean).join(', ');

export function Differences({ results, from }: { results: TabResult[]; from: 'sheet' | 'backup' }) {
  return (
    <div class="card stack">
      <h2>What differs</h2>
      <div class="small muted">{from === 'sheet' ? 'Usually these are changes made in the sheet since the last copy. Copy and check brings them across.' : 'Usually these are changes made since the backup.'}</div>
      {results.filter((r) => r.differences || r.empty).map((r) => (
        <div key={r.name}>
          <b>{r.name}</b>
          {r.empty ? <div class="small">The sheet's tab came back empty, so its copy was left alone.</div>
          : r.missing ? <div class="small">The sheet has no tab with this name any more. Its copy ({rowsOf(r.differences)}) was kept.</div> : (
            <>
              <div class="small">{rowsOf(r.differences)} {r.differences === 1 ? 'differs' : 'differ'}.</div>
              <ul class="small" style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                {r.cells.map((c) => <li key={c.cell}>{c.cell}: {from} {shown(c.sheet)}, database {shown(c.database)}</li>)}
              </ul>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- something that takes a while ----------

const DOING: Record<Step['doing'], string> = { reading: 'Reading', copying: 'Copying', checking: 'Checking', looking: 'Looking at the columns of' };

export function Progress({ step }: { step: Step }) {
  const inTab = step.doing === 'reading' || step.doing === 'looking' ? 0 : step.doing === 'checking' ? 0.95 : 0.1 + 0.8 * (step.part ?? 0);
  return (
    <>
      <div class="small" role="status">{step.tab ? `${DOING[step.doing]} ${step.tab} (tab ${step.index + 1} of ${step.of})` : step.index ? 'Almost done…' : 'Starting…'}</div>
      <div class="progress"><div style={{ width: `${((step.index + inTab) / step.of) * 100}%` }} /></div>
    </>
  );
}

/** What's going on, and how the last thing ended, each with the card it belongs to. */
export interface Work {
  on?: { by: string; step: Step };
  ended?: { by: string; title?: string; text: string };
  /** Does it, unless something else is going on: they work on the same tabs. `again` is what to press when the day's allowance runs out. */
  start: (by: string, again: string, work: (o: Required<Telling>) => Promise<string>) => Promise<void>;
  stop: () => void;
}

/** One thing at a time on the page. `failed` gets what is about the whole page, and says whether it was that. */
export function useWork(failed: (e: unknown) => boolean): Work {
  const [on, setOn] = useState<Work['on']>();
  const [ended, setEnded] = useState<Work['ended']>();
  const ctl = useRef<AbortController>();
  useEffect(() => () => ctl.current?.abort(), []);
  return {
    on, ended,
    stop: () => ctl.current?.abort(),
    start: async (by, again, work) => {
      if (on) return;
      const { signal } = (ctl.current = new AbortController());
      setEnded(undefined);
      setOn({ by, step: { tab: '', index: 0, of: 1, doing: 'reading' } });
      const end = (text: string, title?: string) => setEnded({ by, text, title });
      try {
        end(await work({ signal, onStep: (step) => { if (!signal.aborted) setOn({ by, step }); } }));
      } catch (e) {
        if (signal.aborted) end('Stopped.');
        else if (e instanceof AllowanceUsed) end(`It reached today's share of the free allowance. What it has done so far is kept. Press ${again} again after ${resetsOn()}.`, 'Not finished yet');
        else if (e instanceof NotNow) end(e.message, 'Not yet');
        else if (!failed(e)) end(said(e), "That didn't work");
      } finally {
        setOn(undefined);
      }
    },
  };
}

/** The buttons of a card. While one of them is at work that shows instead, and after it how that went. */
export function Working({ work, by, note, children }: { work: Work; by: string; note?: string; children?: ComponentChildren }) {
  const { on, ended, stop } = work;
  if (on?.by === by) {
    return (
      <>
        <Progress step={on.step} />
        <button class="btn" onClick={stop}>Stop</button>
        <div class="small muted">Keep this page open.{note ? ` ${note}` : ''}</div>
      </>
    );
  }
  return (
    <>
      {children}
      {ended?.by === by && (ended.title ? <div class="alert" role="alert"><b>{ended.title}</b><p>{ended.text}</p></div> : <div class="small" role="status" style={{ fontWeight: 600 }}>{ended.text}</div>)}
    </>
  );
}

/** A button that says what it will do, and only does it once you've said yes. */
export function AskFirst({ label, yes, about, primary, disabled, onYes }: { label: string; yes: string; about: ComponentChildren; primary?: boolean; disabled?: boolean; onYes: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button class={`btn${primary ? ' primary' : ''}`} onClick={() => setAsking(true)} disabled={disabled}>{label}</button>;
  return (
    <div class="alert" role="alert" style={{ width: '100%' }}>
      <b>{label}?</b>
      <p>{about}</p>
      <div class="row wrap" style={{ marginTop: '10px' }}>
        <button class="btn primary" onClick={() => { setAsking(false); onYes(); }} disabled={disabled}>{yes}</button>
        <button class="btn" onClick={() => setAsking(false)}>Not now</button>
      </div>
    </div>
  );
}

/** The step in Cloudflare that lets a program in with its service token. Both have the same name. */
export const PolicyStep = ({ name }: { name: string }) => (
  <li>
    In another tab, open <b>Applications</b> under Access controls. Edit the one whose address is <b>{location.host}</b>, with nothing in front of it or after it. Under Policies, create a new one: name it <b>{name}</b>, with the action <b>Service Auth</b>. Under Include, choose <b>Service Token</b>, and pick <b>{name}</b> from the list next to it. Save the policy. If it isn't among the application's policies after that, add it there as an existing one. Then save the application. Leave its other policies as they are.
  </li>
);
