import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { checkItemsFrom, tagsFrom, type CheckItem } from '../data/checkins';
import { STOOL_TYPES, StoolPic } from '../ui/StoolPics';

// The morning check-in: every item optional, tap what you feel like and save.
// Saved to the Check-ins tab; once saved the card folds to one line.

const scale = (it: CheckItem) => {
  const out: number[] = [];
  for (let v = it.min; v <= it.max; v++) out.push(v);
  return out;
};

function ItemRow({ it, value, onPick }: { it: CheckItem; value: number | undefined; onPick: (v: number | undefined) => void }) {
  if (it.key === 'stool') return <StoolRow it={it} value={value} onPick={onPick} />;
  return (
    <div class="check-item">
      <div class="between small"><b>{it.label}</b><span class="muted">{it.min} {it.low} · {it.max} {it.high}</span></div>
      <div class="check-scale" role="group" aria-label={it.label}>
        {it.skip && <button type="button" class="chip" aria-pressed={value === 0 ? 'true' : 'false'} onClick={() => onPick(value === 0 ? undefined : 0)}>{it.skip}</button>}
        {scale(it).map((v) => (
          <button key={v} type="button" class="chip" aria-pressed={value === v ? 'true' : 'false'} onClick={() => onPick(value === v ? undefined : v)}>{v}</button>
        ))}
      </div>
    </div>
  );
}

// Stool: plain numbers by default; "Show pictures" opens the seven Bristol
// drawings with names, a hard/normal/loose band and a one-line description.
function StoolRow({ it, value, onPick }: { it: CheckItem; value: number | undefined; onPick: (v: number | undefined) => void }) {
  const [pics, setPics] = useState(false);
  const toggle = (v: number) => onPick(value === v ? undefined : v);
  const picked = value != null && value > 0 ? STOOL_TYPES[value] : undefined;
  return (
    <div class="check-item">
      <div class="between small">
        <b>Stool</b>
        <button type="button" class="btn stool-pics-btn" aria-pressed={pics ? 'true' : 'false'} onClick={() => setPics(!pics)}>{pics ? 'Hide pictures' : 'Show pictures'}</button>
      </div>
      {pics ? (
        <>
          <div class="stool-grid" role="group" aria-label={it.label}>
            {[1, 2, 3, 4, 5, 6, 7].map((v) => (
              <button key={v} type="button" class="stool-tile" aria-pressed={value === v ? 'true' : 'false'} aria-label={`Type ${v}, ${STOOL_TYPES[v].name.toLowerCase()}`} onClick={() => toggle(v)}>
                <StoolPic type={v} />
                <b>{v}</b>
                <span>{STOOL_TYPES[v].name}</span>
              </button>
            ))}
            {it.skip && <button type="button" class="stool-tile stool-none" aria-pressed={value === 0 ? 'true' : 'false'} onClick={() => toggle(0)}>{it.skip} today</button>}
          </div>
          <div class="stool-bands small" aria-hidden="true"><span class="hard">1–2 hard</span><span class="normal">3–4 normal</span><span class="loose">5–7 loose</span></div>
          <div class={`stool-info small ${picked ? picked.group : ''}`}>
            {picked ? `Type ${value} · ${picked.desc}` : value === 0 ? 'None today. Saved as none, not counted as a type.' : 'Tap the picture that looks closest. Skip it if you like.'}
          </div>
        </>
      ) : (
        <>
          <div class="check-scale" role="group" aria-label={it.label}>
            {it.skip && <button type="button" class="chip" aria-pressed={value === 0 ? 'true' : 'false'} onClick={() => toggle(0)}>{it.skip}</button>}
            {scale(it).map((v) => (
              <button key={v} type="button" class="chip" aria-pressed={value === v ? 'true' : 'false'} onClick={() => toggle(v)}>{v}</button>
            ))}
          </div>
          <div class="small muted">{picked ? `Type ${value} · ${picked.name}` : '1 hard · 4 ideal · 7 watery'}</div>
        </>
      )}
    </div>
  );
}

export function CheckInForm({ model, date, onSaved }: { model: Model; date: string; onSaved?: () => void }) {
  const { saveCheckIn, toast } = useApp();
  const items = checkItemsFrom(model.settings.checkinItems);
  const saved = model.checkins.find((c) => c.date === date);
  const [values, setValues] = useState<Record<string, number>>(saved?.values ?? {});
  const [tags, setTags] = useState<string[]>(saved?.tags ?? []);
  const [note, setNote] = useState(saved?.note ?? '');
  const [busy, setBusy] = useState(false);
  const offered = [...new Set([...tagsFrom(model.settings.checkinTags), ...tags])];
  const answered = Object.keys(values).length + tags.length + (note.trim() ? 1 : 0);
  const pick = (k: string) => (v: number | undefined) => {
    const next = { ...values };
    if (v == null) delete next[k];
    else next[k] = v;
    setValues(next);
  };
  const save = async () => {
    setBusy(true);
    try {
      const now = new Date();
      await saveCheckIn({ date, time: saved?.time || `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, values, tags, note: note.trim() });
      toast('Check-in saved');
      onSaved?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack" style={{ gap: '12px' }}>
      {items.map((it) => <ItemRow key={it.key} it={it} value={values[it.key]} onPick={pick(it.key)} />)}
      <div class="small"><b>Today is</b> <span class="muted">(tap any)</span></div>
      <div class="chips">
        {offered.map((t) => {
          const on = tags.includes(t);
          return <button key={t} type="button" class="chip" aria-pressed={on ? 'true' : 'false'} onClick={() => setTags(on ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</button>;
        })}
      </div>
      <label class="field">Note (optional)<input type="text" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="e.g. busy day, slept badly" /></label>
      <button class="btn primary block" type="button" disabled={busy || !answered} onClick={save}>{busy ? 'Saving…' : saved ? 'Update check-in' : 'Save check-in'}</button>
      <div class="small muted">Skip anything you like. Blanks are left blank, not counted as anything.</div>
    </div>
  );
}

/** On Today: a one-line prompt that opens the form, or a one-line summary once saved. */
export function CheckInCard({ model }: { model: Model }) {
  const today = todayIso();
  const saved = model.checkins.find((c) => c.date === today);
  const [open, setOpen] = useState(false);
  const items = checkItemsFrom(model.settings.checkinItems);
  if (open) {
    return (
      <div class="card stack">
        <div class="between"><div class="section-label">Morning check-in</div><button class="btn" type="button" onClick={() => setOpen(false)}>Close</button></div>
        <CheckInForm model={model} date={today} onSaved={() => setOpen(false)} />
      </div>
    );
  }
  const summary = saved
    ? items.filter((it) => saved.values[it.key] != null).map((it) => `${it.label.replace(' (Bristol)', '')} ${saved.values[it.key] === 0 && it.skip ? it.skip.toLowerCase() : saved.values[it.key]}`).concat(saved.tags).join(' · ')
    : '';
  return (
    <button type="button" class="card between check-line" onClick={() => setOpen(true)} style={{ textAlign: 'left', width: '100%' }}>
      <span style={{ minWidth: 0 }}>
        <b>{saved ? 'Checked in' : 'Morning check-in'}</b>
        <span class="small muted" style={{ display: 'block' }}>{saved ? summary || 'Saved' : 'How you feel, skin and gut, and what kind of day. All optional.'}</span>
      </span>
      <span aria-hidden="true">{saved ? 'Edit' : '›'}</span>
    </button>
  );
}
