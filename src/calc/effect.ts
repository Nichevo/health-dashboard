import { phi } from './stats';

// How big an effect is, and how sure: shared by findings, focused tests,
// combinations and early warnings.
//
// Three things keep the numbers honest with years of daily data:
//  - similar days count less: neighbouring days are alike (you walk in runs,
//    sleep this week is like last week), so a gap's uncertainty is widened by
//    how much the habit and the outcome each echo the days before
//    (Bartlett's formula), and the data is "worth" fewer separate days;
//  - lucky pairs are pulled back: with hundreds of habit and outcome pairs
//    checked, the biggest gaps are partly luck, so every gap is shrunk toward
//    zero by how spread out the gaps of all pairs are (empirical Bayes);
//  - size, not just direction: besides "how sure there's any effect", each
//    read says how sure it's at least the smallest change you'd notice.

/** 80% of the time the real gap falls inside lo..hi. */
const Z80 = 1.2816;
const MAX_LAG = 14;

/** Autocorrelation at lags 1..MAX_LAG, from the pairs of days where both are known. */
export function acf(xs: (number | null)[], maxLag = MAX_LAG): number[] {
  const vals = xs.filter((v): v is number => v != null);
  if (vals.length < 20) return [];
  const m = vals.reduce((a, b) => a + b, 0) / vals.length;
  const v0 = vals.reduce((a, x) => a + (x - m) ** 2, 0) / vals.length;
  if (!v0) return [];
  const out: number[] = [];
  for (let k = 1; k <= maxLag; k++) {
    let s = 0;
    let n = 0;
    for (let i = 0; i + k < xs.length; i++) {
      const a = xs[i];
      const b = xs[i + k];
      if (a == null || b == null) continue;
      s += (a - m) * (b - m);
      n++;
    }
    out.push(n >= 10 ? s / n / v0 : 0);
  }
  return out;
}

/**
 * How much wider a gap's uncertainty is because days aren't independent:
 * 1 + 2 Σ ρhabit(k) ρoutcome(k). A habit done at random on any day barely
 * widens it; one done in runs, against an outcome that drifts, widens it a lot.
 */
export function inflationOf(habitAcf: number[], outcomeAcf: number[]): number {
  let s = 0;
  for (let k = 0; k < Math.min(habitAcf.length, outcomeAcf.length); k++) s += habitAcf[k] * outcomeAcf[k];
  return Math.min(25, Math.max(1, 1 + 2 * s));
}

/** The same, straight from a habit and an outcome series in date order. */
export function inflation(on: (boolean | null)[], v: (number | null)[]): number {
  const x = on.map((m, i) => (m == null || v[i] == null ? null : m ? 1 : 0));
  const y = on.map((m, i) => (m == null ? null : v[i]));
  return inflationOf(acf(x), acf(y));
}

export interface Size {
  /** Best guess at the real gap, after pulling back for luck. */
  gap: number;
  se: number;
  /** 80% likely range. */
  lo: number;
  hi: number;
  /** 0.5 to 1: how sure the gap isn't zero (in its own direction). */
  sure: number;
  /** The smallest change you'd notice, in the outcome's units. */
  notice: number;
  /** How sure the gap is at least `notice`, in its own direction. */
  pNotice: number;
}

/**
 * Pulls a gap back toward zero. `tau` is how big real gaps typically are
 * (in the same units); with no tau the gap is left as it is.
 */
export function shrink(gap: number, se: number, tau?: number | null): { gap: number; se: number } {
  if (tau == null || !(tau > 0) || !(se > 0)) return { gap, se };
  const k = (tau * tau) / (tau * tau + se * se);
  return { gap: gap * k, se: Math.sqrt(k) * se };
}

export function sizeOf(gap: number, se: number, notice: number, tau?: number | null): Size {
  const s = shrink(gap, se, tau);
  const g = s.gap;
  const e = s.se || 1e-9;
  return { gap: g, se: e, lo: g - Z80 * e, hi: g + Z80 * e, sure: phi(Math.abs(g) / e), notice, pNotice: atLeast({ gap: g, se: e }, notice) };
}

/** How sure the gap is at least x (in its own direction). */
export function atLeast(s: { gap: number; se: number }, x: number): number {
  return phi((Math.abs(s.gap) - x) / (s.se || 1e-9));
}

/**
 * How big real gaps typically are, from every pair checked: the spread of the
 * gaps beyond what chance alone would give (method of moments), in units of
 * each outcome's own spread. Never below a small floor, so nothing is shrunk to nothing.
 */
export function typicalSpread(zs: { d: number; s: number }[]): number {
  if (zs.length < 8) return 0.35;
  const excess = zs.reduce((a, z) => a + z.d * z.d - z.s * z.s, 0) / zs.length;
  return Math.max(0.05, Math.sqrt(Math.max(0, excess)));
}

// ---------- the smallest change you'd notice ----------

export interface NoticeSpec {
  /** In the units you type in Settings. */
  value: number;
  unit: string;
  /** Multiply the typed value by this to get the outcome's own units. */
  scale?: number;
  label: string;
}

/** Defaults, per outcome. Anything else uses a fifth of the outcome's usual spread. */
export const NOTICE: Record<string, NoticeSpec> = {
  sleep_hours_night: { value: 10, unit: 'min', scale: 1 / 60, label: 'Sleep time' },
  sleep_score_night: { value: 2, unit: 'pts', label: 'Sleep score' },
  hrv_night: { value: 3, unit: 'ms', label: 'HRV' },
  lowest_hr_night: { value: 1, unit: 'bpm', label: 'Lowest heart rate' },
  awake_night: { value: 5, unit: 'min', label: 'Minutes awake' },
  latency_night: { value: 3, unit: 'min', label: 'Time to fall asleep' },
  readiness_next: { value: 2, unit: 'pts', label: 'Readiness' },
  stress_same: { value: 15, unit: 'min', label: 'High-stress minutes' },
  daytime_hr_same: { value: 2, unit: 'bpm', label: 'Daytime heart rate' },
  steps_same: { value: 1000, unit: 'steps', label: 'Steps' },
  steps_next: { value: 1000, unit: 'steps', label: 'Steps, next day' },
  walk_same: { value: 10, unit: 'min', label: 'Walking minutes' },
  weight_change_next: { value: 0.1, unit: 'kg', label: 'Weight, next morning' },
  weight_change_3: { value: 0.2, unit: 'kg', label: 'Weight, 3 mornings later' },
  ketosis_next: { value: 0.3, unit: '', label: 'Ketosis' },
  ketosis_2: { value: 0.3, unit: '', label: 'Ketosis, 2 mornings later' },
  ketosis_same: { value: 0.3, unit: '', label: 'Ketosis that day' },
  net_carbs_same: { value: 10, unit: 'g', label: 'Net carbs' },
  caffeine_same: { value: 50, unit: 'mg', label: 'Caffeine' },
  caffeine_next: { value: 50, unit: 'mg', label: 'Caffeine, next day' },
  caffeine_bed_same: { value: 20, unit: 'mg', label: 'Caffeine at bedtime' },
  alcohol_same: { value: 0.5, unit: 'std drinks', label: 'Alcohol' },
  kcal_same: { value: 100, unit: 'kcal', label: 'Calories (FatSecret)' },
  calories_same: { value: 100, unit: 'kcal', label: 'Calories' },
  fast_hours_same: { value: 1, unit: 'h', label: 'Fast length' },
  bp_am_sys_next: { value: 3, unit: 'mmHg', label: 'Morning systolic' },
  glucose_avg_same: { value: 0.2, unit: 'mmol/L', label: 'Average glucose' },
  glucose_in_range_same: { value: 5, unit: '%', label: 'Glucose time in range' },
  check_mood_next: { value: 0.5, unit: '', label: 'Mood' },
  lifehelper_mood_same: { value: 0.3, unit: '', label: 'Mood (LifeHelper)' },
  check_energy_next: { value: 0.5, unit: '', label: 'Energy' },
  check_hunger_next: { value: 0.5, unit: '', label: 'Hunger' },
  check_digestion_next: { value: 0.5, unit: '', label: 'Digestion' },
  check_sleep_felt_next: { value: 0.5, unit: '', label: 'Sleep felt' },
  check_eczema_next: { value: 0.5, unit: '', label: 'Eczema' },
  check_night_water_next: { value: 0.5, unit: '', label: 'Night water' },
  check_allergy_next: { value: 0.5, unit: '', label: 'Allergy' },
  check_stool_next: { value: 0.5, unit: '', label: 'Stool, distance from type 4' },
};

export const noticeKey = (outcome: string) => `notice_${outcome}`;

/** The smallest change you'd notice for an outcome, in its own units. */
export function noticeFor(outcome: string, raw: Record<string, string> | undefined, sd?: number | null): number {
  const spec = NOTICE[outcome];
  const typed = Number(raw?.[noticeKey(outcome)]);
  if (spec) return (Number.isFinite(typed) && typed > 0 ? typed : spec.value) * (spec.scale ?? 1);
  return sd && sd > 0 ? sd / 5 : 1;
}

// ---------- reading numbers ----------

/** Hours shown as minutes when that reads better. */
export const asMinutes = (unit: string) => unit === 'h';

/** "+14 min", "−2.1 bpm", "+3". */
export function sizeText(x: number | null | undefined, unit: string, dp?: number): string {
  if (x == null || !Number.isFinite(x)) return '–';
  let v = x;
  let u = unit;
  if (asMinutes(unit) && Math.abs(x) < 3) { v = x * 60; u = 'min'; }
  const d = dp ?? (Math.abs(v) >= 20 ? 0 : Math.abs(v) >= 2 ? (Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1) : Math.abs(v) >= 0.2 ? 1 : 2);
  const r = Math.abs(v).toFixed(d);
  if (Number(r) === 0) return `0${u ? ` ${u}` : ''}`;
  return `${v > 0 ? '+' : '−'}${r}${u ? ` ${u}` : ''}`;
}

/** "10 min", "1 bpm": a threshold, without a sign. */
export function amountText(x: number, unit: string): string {
  return sizeText(x, unit).replace(/^[+−]/, '');
}

/** Never shows 0% or 100%: there's always some doubt. */
export const pct = (p: number) => `${Math.max(1, Math.min(99, Math.round(p * 100)))}%`;
