// Pins for charts: small marks under a chart's dates for the things you wrote
// or changed that day, so a spike explains itself. Check-in notes, day tags
// (Office day, Travel, Sick…), and the days you started or stopped taking a
// supplement regularly (the same starts and stops Build-up findings read).

import { addDays, isoToSerial, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { switchesOf } from './findings';

export type PinKind = 'note' | 'tag' | 'supp';
export interface Pin { date: IsoDate; x: number; kind: PinKind; text: string }

export const PIN_LABEL: Record<PinKind, string> = { note: 'Notes', tag: 'Day tags', supp: 'Supplement starts' };

export function chartPins(model: Pick<Model, 'checkins' | 'days'>): Pin[] {
  const out: Pin[] = [];
  for (const c of model.checkins) {
    const note = c.note.trim();
    if (note) out.push({ date: c.date, x: isoToSerial(c.date), kind: 'note', text: note.length > 80 ? `${note.slice(0, 77)}…` : note });
    if (c.tags.length) out.push({ date: c.date, x: isoToSerial(c.date), kind: 'tag', text: c.tags.join(', ') });
  }
  const days = model.days;
  if (days.length > 60) {
    const by = new Map(days.map((d) => [d.date, d]));
    const dates: IsoDate[] = [];
    for (let d = days[0].date; d <= days[days.length - 1].date; d = addDays(d, 1)) dates.push(d);
    const names = new Set<string>();
    for (const d of days) for (const k of Object.keys(d.supps)) names.add(k);
    for (const name of names) {
      // A day counts only when some supplement was ticked, so unlogged days stay unknown.
      const on = dates.map((d) => {
        const r = by.get(d);
        if (!r || !Object.values(r.supps).some(Boolean)) return null;
        return !!r.supps[name];
      });
      for (const s of switchesOf(on)) out.push({ date: dates[s.i], x: isoToSerial(dates[s.i]), kind: 'supp', text: `${s.start ? 'Started' : 'Stopped'} ${name}` });
    }
  }
  return out.sort((a, b) => a.x - b.x);
}

/** The pins on one day, as one line for a chart's readout. */
export const pinsText = (pins: Pin[], x: number) => pins.filter((p) => p.x === x).map((p) => p.text).join(' · ');

const cache = new WeakMap<object, Pin[]>();
/** chartPins, worked out once per loaded model. */
export function modelPins(model: Pick<Model, 'checkins' | 'days'>): Pin[] {
  let p = cache.get(model);
  if (!p) { p = chartPins(model); cache.set(model, p); }
  return p;
}
