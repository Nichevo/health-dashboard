import { useState } from 'preact/hooks';
import { useApp } from '../../state';
import { addDays, nowLocal } from '../../data/dates';
import { plusMonths, targetsOn, type Target } from '../../data/targets';
import { MONTHS } from '../../calc/periodReview';
import { STATUS_LABEL, changesIn, dateText, judge, measureFor, statusWord, targetText, weekBars, yearView, type Status, type TargetData } from '../../calc/targets';
import { shortDate } from '../../ui/format';
import { WeekBars } from './charts';

// Looking back: a month at a time, each judged by the targets as they were
// then, with your note and what you decided, or the whole year at a glance.

export const TONE: Record<Status, string> = { met: 'good', close: 'warn', missed: 'bad', open: '', unsure: '' };
const GLYPH: Record<Status, string> = { met: '✓', close: '~', missed: '✕', open: '·', unsure: '?' };
const monthOf = (year: number, m: number) => `${year}-${String(m + 1).padStart(2, '0')}-01`;
const KEPT = 'Kept as it is: ';

function YearTable({ x, year, onPick }: { x: TargetData; year: number; onPick: (m: number) => void }) {
  const rows = yearView(x, year);
  if (!rows.length) return <div class="card muted">Nothing to look back on in {year} yet.</div>;
  return (
    <section class="card">
      <div class="tg-months">
        <table>
          <thead><tr><th></th>{MONTHS.map((n) => <th key={n} scope="col" title={n}>{n.slice(0, 1)}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{targetText(x, r.target)}{r.target.by ? ` by ${shortDate(r.target.by)}` : ''}</td>
                {r.months.map((v, m) => <td key={m}>{v && <button type="button" class={`tg-mark ${v.status}`} title={`${MONTHS[m]}: ${STATUS_LABEL[v.status]}${v.figure ? `, ${v.figure}` : ''}`} aria-label={`${MONTHS[m]}: ${STATUS_LABEL[v.status]}${v.figure ? `, ${v.figure}` : ''}`} onClick={() => onPick(m)}>{GLYPH[v.status]}</button>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="small muted" style={{ marginTop: '10px' }}>✓ met, ~ close, ✕ missed, · not due yet, ? too little logged. Tap one to open that month.</div>
    </section>
  );
}

export function Review({ x, year, onEdit }: { x: TargetData; year: number; onEdit: (t: Target) => void }) {
  const nowMonth = Number(x.today.slice(0, 4)) === year ? Number(x.today.slice(5, 7)) - 1 : Number(x.today.slice(0, 4)) > year ? 11 : -1;
  const [m, setM] = useState(nowMonth);
  const [whole, setWhole] = useState(false);
  if (nowMonth < 0) return <div class="card muted">{year} starts on 1 January. The first month shows here as it goes.</div>;
  return (
    <div class="stack" style={{ gap: '14px' }}>
      <div class="seg wide" role="group" aria-label="What to look back on" style={{ maxWidth: '360px' }}>
        <button type="button" aria-pressed={whole ? 'false' : 'true'} onClick={() => setWhole(false)}>A month</button>
        <button type="button" aria-pressed={whole ? 'true' : 'false'} onClick={() => setWhole(true)}>All of {year}</button>
      </div>
      {whole ? <YearTable x={x} year={year} onPick={(k) => { setM(k); setWhole(false); }} /> : (
        <>
          <div class="between review-step">
            <button class="btn quiet" type="button" disabled={m <= 0} onClick={() => setM(m - 1)} aria-label="Earlier">‹</button>
            <select class="tg-month" value={String(m)} aria-label="Month" onChange={(e) => setM(Number((e.target as HTMLSelectElement).value))}>
              {MONTHS.slice(0, nowMonth + 1).map((n, i) => <option key={n} value={String(i)}>{n} {year}{i === nowMonth && x.today.startsWith(String(year)) ? ' so far' : ''}</option>).reverse()}
            </select>
            <button class="btn quiet" type="button" disabled={m >= nowMonth} onClick={() => setM(m + 1)} aria-label="Later">›</button>
          </div>
          <Month key={`${year}-${m}`} x={x} year={year} m={m} onEdit={onEdit} />
        </>
      )}
    </div>
  );
}

function Month({ x, year, m, onEdit }: { x: TargetData; year: number; m: number; onEdit: (t: Target) => void }) {
  const { model, saveReview, toast } = useApp();
  const from = monthOf(year, m);
  const to = addDays(plusMonths(from, 1), -1);
  const end = to < x.today ? to : x.today;
  const targets = targetsOn(x.model.targets, year, end);
  const now = targetsOn(x.model.targets, year, x.today);
  const saved = model?.reviews.find((r) => r.period === 'month' && r.week === from);
  const [note, setNote] = useState((saved?.note ?? '').split('\n').filter((l) => !l.startsWith(KEPT)).join('\n'));
  const [kept, setKept] = useState((saved?.note ?? '').split('\n').filter((l) => l.startsWith(KEPT)).map((l) => l.slice(KEPT.length)));
  const [busy, setBusy] = useState(false);
  if (!targets.length) return <div class="card muted">No targets were set in {MONTHS[m]}.</div>;
  const rows = targets.map((t) => ({ t, v: judge(x, t, targets, { from, to }) }));
  const count = (s: Status) => rows.filter((r) => r.v.status === s).length;
  const save = async (keep = kept) => {
    setBusy(true);
    try {
      // The month's own "one thing for next month" sits in the same row and stays.
      await saveReview({ week: from, period: 'month', saved: nowLocal(), onTrack: `${count('met')} of ${rows.filter((r) => r.v.status !== 'open' && r.v.status !== 'unsure').length}`, inTheWay: saved?.inTheWay ?? [], focus: saved?.focus ?? '', note: [note.trim(), ...keep.map((k) => KEPT + k)].filter(Boolean).join('\n') });
      setKept(keep);
      toast('Saved');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  return (
    <>
      <div class="banner">{[count('met') && `${count('met')} met`, count('close') && `${count('close')} close`, count('missed') && `${count('missed')} ${to > x.today ? 'behind' : 'missed'}`].filter(Boolean).join(', ') || 'Nothing to judge yet'}{to > x.today ? ' so far' : ''}.</div>
      <section class="card">
        {rows.map(({ t, v }) => {
          const text = targetText(x, t);
          const current = now.find((n) => n.id === t.id);
          const changes = changesIn(x, x.model.targets, t.id, from, to);
          return (
            <div key={t.id} class="tg-row">
              <div class="between"><b>{text}{t.by ? ` by ${dateText(t.by)}` : ''}</b><span class={`status-pill ${TONE[v.status]}`}>{statusWord(v.status, to > x.today || (!!t.by && t.by > to))}</span></div>
              {(v.figure || v.note) && <div class="small muted">{[v.figure, v.note].filter(Boolean).join(' · ')}</div>}
              {t.kind === 'days' && v.status !== 'open' && <WeekBars bars={weekBars(x, t, end, 13)} night={measureFor(x, t).night} />}
              {changes.map((c) => <div key={c.saved + c.text} class="small">{shortDate(c.saved)}: {c.text}</div>)}
              {(v.status === 'missed' || v.status === 'close') && current && (kept.includes(text)
                ? <div class="small good">You kept it as it is.</div>
                : <div class="tg-acts"><button class="btn small-btn" type="button" onClick={() => onEdit(current)}>{t.by ? 'Move the date or number' : 'Change the number'}</button><button class="btn small-btn quiet" type="button" disabled={busy} onClick={() => save([...kept, text])}>Keep it</button></div>)}
            </div>
          );
        })}
      </section>
      <section class="card stack" style={{ gap: '8px' }}>
        <label class="field"><span><b>Your note on {MONTHS[m]}</b></span><textarea value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} placeholder="What helped, what got in the way" /></label>
        <button class="btn primary" type="button" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => save()}>{busy ? 'Saving…' : 'Save note'}</button>
        <div class="small muted">Each month is judged by the targets as they were then. <a href="#/reviews/month">See everything else about the month ›</a></div>
      </section>
    </>
  );
}
