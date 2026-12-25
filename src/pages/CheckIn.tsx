import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { todayIso } from '../data/dates';
import type { Model } from '../data/store';
import { ALLERGY_SYMPTOMS, PART_LABEL, answerText, checkItemsFrom, itemsFor, parseWhen, partKey, partNow, tagsFrom, type CheckItem, type Part } from '../data/checkins';
import { allergyLevel } from '../calc/allergy';
import { keyOf } from '../calc/supplements';
import { useTicks } from './Supplements';
import { STOOL_TYPES, StoolPic } from '../ui/StoolPics';

// The check-in (wake up, mid-morning, midday, evening): every item optional, tap what you feel like and save.
// Saved to the Check-ins tab; once saved the card folds to one line.

const scale = (it: CheckItem) => {
  const out: number[] = [];
  for (let v = it.min; v <= it.max; v++) out.push(v);
  return out;
};

function ItemRow({ it, value, onPick }: { it: CheckItem; value: number | undefined; onPick: (v: number | undefined) => void }) {
  if (it.key === 'stool') return <StoolRow it={it} value={value} onPick={onPick} />;
  if (it.words) {
    return (
      <div class="check-item">
        <div class="between small"><b>{it.label}</b>{value != null && <span class="muted">{it.words[value - it.min]}</span>}</div>
        <div class="check-scale words" role="group" aria-label={it.label}>
          {scale(it).map((v) => (
            <button key={v} type="button" class="chip" aria-pressed={value === v ? 'true' : 'false'} onClick={() => onPick(value === v ? undefined : v)}>{it.words![v - it.min]}</button>
          ))}
        </div>
      </div>
    );
  }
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

// Allergy, Mild or worse: what's going on (symptom chips) and an antihistamine
// tick that goes to the supplements like any other tick.
function AllergyExtras({ model, date, symptoms, setSymptoms }: { model: Model; date: string; symptoms: string[]; setSymptoms: (s: string[]) => void }) {
  const ticks = useTicks();
  const item = model.supps.items.find((i) => /antihist/i.test(i.name));
  const taken = !!item && (model.supps.log.some((t) => t.date === date && keyOf(t.name) === item.key) || !!(item.column && model.byDate.get(date)?.supps[item.column.name]));
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (!item) return;
    setBusy(true);
    try { await (taken ? ticks.untake(item, null) : ticks.takeUsual(item, 'any')); } finally { setBusy(false); }
  };
  return (
    <div class="stack" style={{ gap: '8px' }}>
      <div class="small muted">What have you had today? (tap any)</div>
      <div class="chips">
        {ALLERGY_SYMPTOMS.map((t) => {
          const on = symptoms.includes(t);
          return <button key={t} type="button" class="chip" aria-pressed={on ? 'true' : 'false'} onClick={() => setSymptoms(on ? symptoms.filter((x) => x !== t) : [...symptoms, t])}>{t}</button>;
        })}
      </div>
      {item && date === todayIso() ? (
        <button type="button" class="chip" aria-pressed={taken ? 'true' : 'false'} disabled={busy} onClick={toggle} style={{ justifyContent: 'flex-start' }}>
          {taken ? 'Antihistamine taken today' : 'Took an antihistamine'}
        </button>
      ) : !item ? <div class="small muted">Add Antihistamine to My supplements to tick it here.</div> : null}
    </div>
  );
}

export function CheckInForm({ model, date, part: part0, onSaved }: { model: Model; date: string; part?: Part; onSaved?: () => void }) {
  const { saveCheckIn, toast } = useApp();
  const all = checkItemsFrom(model.settings.checkinItems);
  const when = parseWhen(model.settings.checkinWhen);
  const part = part0 ?? partNow(all, when, new Date().getHours());
  const items = itemsFor(all, when, part);
  const withTags = when.tags === part;
  const saved = model.checkins.find((c) => c.date === date);
  const [values, setValues] = useState<Record<string, number>>(() => {
    const out: Record<string, number> = {};
    for (const it of items) {
      const v = saved?.values[partKey(it.key, part)];
      if (v != null) out[it.key] = v;
    }
    return out;
  });
  const [tags, setTags] = useState<string[]>(saved?.tags ?? []);
  const [symptoms, setSymptoms] = useState<string[]>(saved?.symptoms ?? []);
  const asksAllergy = items.some((it) => it.key === 'allergy');
  const [note, setNote] = useState(saved?.note ?? '');
  const [busy, setBusy] = useState(false);
  const offered = [...new Set([...tagsFrom(model.settings.checkinTags), ...tags])];
  const answered = Object.keys(values).length + (withTags ? tags.length + (note.trim() ? 1 : 0) : 0);
  const partSaved = !!saved && (items.some((it) => saved.values[partKey(it.key, part)] != null) || (withTags && (saved.tags.length > 0 || !!saved.note)));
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
      const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      // Keep the other parts' answers; replace this part's.
      const merged: Record<string, number> = { ...(saved?.values ?? {}) };
      for (const it of items) delete merged[partKey(it.key, part)];
      for (const [k, v] of Object.entries(values)) merged[partKey(k, part)] = v;
      await saveCheckIn({
        date,
        time: part === 'morning' ? saved?.time || hm : saved?.time ?? '',
        ...(part === 'mid_morning' ? { mmTime: saved?.mmTime || hm } : saved?.mmTime ? { mmTime: saved.mmTime } : {}),
        ...(part === 'midday' ? { midTime: saved?.midTime || hm } : saved?.midTime ? { midTime: saved.midTime } : {}),
        ...(part === 'evening' ? { eveTime: saved?.eveTime || hm } : saved?.eveTime ? { eveTime: saved.eveTime } : {}),
        values: merged,
        tags: withTags ? tags : saved?.tags ?? [],
        // One list for the day: clear in the evening keeps the symptoms ticked in the morning.
        symptoms: !asksAllergy ? saved?.symptoms ?? [] : (values.allergy ?? 0) > 0 ? symptoms : (allergyLevel({ values: merged }) ?? 0) > 0 ? saved?.symptoms ?? [] : [],
        note: withTags ? note.trim() : saved?.note ?? '',
      });
      toast(`${PART_LABEL[part]} check-in saved`);
      onSaved?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack" style={{ gap: '12px' }}>
      {items.map((it) => (
        <div key={it.key} class="stack" style={{ gap: '8px' }}>
          <ItemRow it={it} value={values[it.key]} onPick={pick(it.key)} />
          {it.key === 'allergy' && (values.allergy ?? 0) > 0 && <AllergyExtras model={model} date={date} symptoms={symptoms} setSymptoms={setSymptoms} />}
        </div>
      ))}
      {withTags && (
        <>
          <div class="small"><b>Today is</b> <span class="muted">(tap any)</span></div>
          <div class="chips">
            {offered.map((t) => {
              const on = tags.includes(t);
              return <button key={t} type="button" class="chip" aria-pressed={on ? 'true' : 'false'} onClick={() => setTags(on ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</button>;
            })}
          </div>
          <label class="field">Note (optional)<input type="text" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="e.g. busy day, slept badly" /></label>
        </>
      )}
      <button class="btn primary block" type="button" disabled={busy || !answered} onClick={save}>{busy ? 'Saving…' : partSaved ? `Update ${PART_LABEL[part].toLowerCase()} check-in` : `Save ${PART_LABEL[part].toLowerCase()} check-in`}</button>
      <div class="small muted">Skip anything you like. Blanks are left blank. Which questions come when is in <a href="#/setup">Settings</a>, under Check-in.</div>
    </div>
  );
}

/** One-line summary of what was answered in a part. */
export function partSummary(model: Model, date: string, part: Part): string {
  const saved = model.checkins.find((c) => c.date === date);
  if (!saved) return '';
  const when = parseWhen(model.settings.checkinWhen);
  const items = itemsFor(checkItemsFrom(model.settings.checkinItems), when, part);
  const bits = items.filter((it) => saved.values[partKey(it.key, part)] != null).slice(0, 4).map((it) => {
    const v = saved.values[partKey(it.key, part)];
    return `${it.label.replace(' (Bristol)', '')} ${answerText(it, v)}${it.key === 'allergy' && v > 0 && saved.symptoms?.length ? ` (${saved.symptoms.join(', ').toLowerCase()})` : ''}`;
  });
  if (when.tags === part) bits.push(...saved.tags);
  return bits.join(' · ');
}

/** On Today: a one-line prompt that opens the form, or a one-line summary once saved. */
export function CheckInCard({ model }: { model: Model }) {
  const today = todayIso();
  const [open, setOpen] = useState(false);
  const part = partNow(checkItemsFrom(model.settings.checkinItems), parseWhen(model.settings.checkinWhen), new Date().getHours());
  if (open) {
    return (
      <div class="card stack">
        <div class="between"><div class="section-label">{PART_LABEL[part]} check-in</div><button class="btn" type="button" onClick={() => setOpen(false)}>Close</button></div>
        <CheckInForm model={model} date={today} part={part} onSaved={() => setOpen(false)} />
      </div>
    );
  }
  const summary = partSummary(model, today, part);
  const saved = !!summary;
  return (
    <button type="button" class="card between check-line" onClick={() => setOpen(true)} style={{ textAlign: 'left', width: '100%' }}>
      <span style={{ minWidth: 0 }}>
        <b>{saved ? `${PART_LABEL[part]} check-in done` : `${PART_LABEL[part]} check-in`}</b>
        <span class="small muted" style={{ display: 'block' }}>{saved ? summary : 'All optional.'}</span>
      </span>
      <span aria-hidden="true">{saved ? 'Edit' : '›'}</span>
    </button>
  );
}
