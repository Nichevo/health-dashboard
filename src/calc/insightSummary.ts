import { addDays, formatShort, type IsoDate } from '../data/dates';
import type { Model } from '../data/store';
import { timeGroups } from '../data/timeSpent';
import { averages } from './moodTime';

// One short line per Insights tile, so the tiles say something before you open them.

const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const avg = (xs: (number | null)[]): number | null => {
  const ok = xs.filter((x): x is number => x != null);
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
};
const nz = (x: number, dp = 0) => x.toLocaleString('en-NZ', { maximumFractionDigits: dp, minimumFractionDigits: dp });
const hm = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`;

/** The last `days` dates up to yesterday (today is usually not finished). */
function lastDays(today: IsoDate, days: number): IsoDate[] {
  const out: IsoDate[] = [];
  for (let i = days; i >= 1; i--) out.push(addDays(today, -i));
  return out;
}

export function topicSummary(model: Model, id: string, today: IsoDate): string | null {
  const week = lastDays(today, 7);
  const oura = (k: 'sleepMin' | 'steps' | 'lowestHr' | 'hrv' | 'sleepScore') => avg(week.map((d) => {
    const o = model.oura.byDate.get(d);
    if (!o) return null;
    if (k === 'sleepMin' && !o.nightOk) return null;
    return o[k];
  }));
  switch (id) {
    case 'weight': {
      const ws = model.days.filter((d) => n(d.f.weight) != null);
      const last = ws[ws.length - 1];
      if (!last) return null;
      const kg = n(last.f.weight)!;
      const back = [...ws].reverse().find((d) => d.date <= addDays(last.date, -28));
      const diff = back ? kg - n(back.f.weight)! : null;
      return `${nz(kg, 1)} kg${diff != null ? ` · ${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${nz(Math.abs(diff), 1)} in 4 weeks` : ''}`;
    }
    case 'sleep': {
      const m = oura('sleepMin'); const sc = oura('sleepScore');
      return m != null ? `${hm(m)} a night${sc != null ? ` · score ${Math.round(sc)}` : ''}` : null;
    }
    case 'activity': {
      const s = oura('steps');
      return s != null ? `${nz(Math.round(s / 100) * 100)} steps a day` : null;
    }
    case 'heart': {
      const lo = oura('lowestHr'); const hrv = oura('hrv');
      return lo != null ? `Lowest ${Math.round(lo)} bpm${hrv != null ? ` · HRV ${Math.round(hrv)}` : ''}` : null;
    }
    case 'bp': {
      const last = [...model.days].reverse().find((d) => n(d.f.bpAmSys) != null || n(d.f.bpPmSys) != null);
      if (!last) return null;
      const am = n(last.f.bpAmSys) != null;
      return `${n(am ? last.f.bpAmSys : last.f.bpPmSys)}/${n(am ? last.f.bpAmDia : last.f.bpPmDia) ?? '–'} on ${formatShort(last.date)}`;
    }
    case 'labs': {
      const last = model.labs[model.labs.length - 1];
      if (!last) return 'No results yet';
      const out = model.labs.filter((r) => r.date === last.date && r.value != null && ((r.low != null && r.value < r.low) || (r.high != null && r.value > r.high))).length;
      return `${formatShort(last.date)} · ${out ? `${out} outside range` : 'all in range'}`;
    }
    case 'feel': {
      const c = model.checkins.filter((x) => x.date >= addDays(today, -6)).length;
      return c ? `${c} check-in${c === 1 ? '' : 's'} this week` : 'No check-ins this week';
    }
    case 'mood': {
      const last = model.moods[model.moods.length - 1];
      if (!last) return 'Nothing in yet';
      const m = avg(model.moods.filter((x) => x.date > addDays(today, -7)).map((x) => x.mood));
      return m != null ? `${nz(m, 1)} out of 5 this week` : `Last on ${formatShort(last.date)}`;
    }
    case 'time': {
      const days = model.timeSpent.filter((x) => x.date >= addDays(today, -7));
      if (!days.length) return model.timeSpent.length ? `Last on ${formatShort(model.timeSpent[model.timeSpent.length - 1].date)}` : 'Nothing in yet';
      return averages(days, timeGroups(days).slice(0, 2)).filter((r) => r.group !== 'Everything else').map((r) => `${r.group} ${nz(r.all / 60, 1)} h`).join(' · ') + ' a day';
    }
    case 'patterns': return 'By weekday and season';
    case 'journeys': {
      const j = new Set(model.history.map((h) => h.journey)).size;
      return j ? `${j} past journeys to compare` : null;
    }
    case 'food': {
      const k = avg(week.map((d) => model.food.byDate.get(d)?.kcal ?? null));
      return k != null ? `${nz(Math.round(k / 10) * 10)} kcal a day` : null;
    }
    case 'histamine': {
      const h = avg(week.map((d) => n(model.byDate.get(d)?.f.histamine)));
      const fm = avg(week.map((d) => n(model.byDate.get(d)?.f.fodmap)));
      return h != null || fm != null ? [h != null && `Histamine ${nz(h, 1)}`, fm != null && `FODMAP ${nz(fm, 1)}`].filter(Boolean).join(' · ') + ' a day' : null;
    }
    case 'portions': return 'How big your usual meals are';
    case 'fasting': {
      const h = avg(week.map((d) => model.fastDaily.get(d) ?? null));
      return h != null ? `${nz(h, 1)} h fasting a day` : null;
    }
    case 'drinks': {
      const ml = model.food.drinks.filter((x) => x.date === today).reduce((a, x) => a + (x.ml ?? 0), 0);
      return ml ? `${nz(ml / 1000, 1)} L so far today` : 'Nothing logged today';
    }
    case 'supplements': {
      const c = model.supps.items.length;
      return c ? `${c} on your list` : null;
    }
    case 'glucose': {
      const full = model.glucose.filter((g) => g.full && g.avg != null);
      const last = full[full.length - 1];
      return last ? `${nz(last.avg!, 1)} avg on ${formatShort(last.date)}` : null;
    }
  }
  return null;
}
