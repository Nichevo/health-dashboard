import { isoToSerial, serialToIso } from '../data/dates';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface DateTick {
  x: number; // date serial
  label: string;
}

type Step = { days: number } | { months: number };
const STEPS: Step[] = [{ days: 1 }, { days: 2 }, { days: 7 }, { days: 14 }, { months: 1 }, { months: 2 }, { months: 3 }, { months: 6 }, { months: 12 }, { months: 24 }];

/** About the right number of x-axis dates for a range: days or weeks for short views, months with years for long ones. */
export function dateTicks(x0: number, x1: number, plotWidth: number, minGap = 64): DateTick[] {
  const span = Math.max(1, x1 - x0);
  const most = Math.max(2, Math.floor(plotWidth / minGap));
  const withYear = span > 300;
  for (const step of STEPS) {
    const ticks = 'days' in step ? dayTicks(x0, x1, step.days) : monthTicks(x0, x1, step.months, withYear);
    if (ticks.length <= most) return ticks;
  }
  return [];
}

function dayTicks(x0: number, x1: number, every: number): DateTick[] {
  const out: DateTick[] = [];
  // Weekly steps land on Mondays (serial 2 was a Monday).
  let s = Math.ceil(x0);
  if (every >= 7) s += (((2 - s) % 7) + 7) % 7;
  for (; s <= x1; s += every) {
    const [, m, d] = serialToIso(s).split('-').map(Number);
    out.push({ x: s, label: `${d} ${MONTHS[m - 1]}` });
  }
  return out;
}

function monthTicks(x0: number, x1: number, every: number, withYear: boolean): DateTick[] {
  const out: DateTick[] = [];
  let [y, m] = serialToIso(Math.ceil(x0)).split('-').map(Number);
  // Start at the next first-of-month that sits on the step (Jan, Apr, Jul... for 3 months).
  let idx = y * 12 + (m - 1);
  if (isoToSerial(`${y}-${String(m).padStart(2, '0')}-01`) < x0) idx += 1;
  idx = Math.ceil(idx / every) * every;
  for (; ; idx += every) {
    y = Math.floor(idx / 12);
    m = (idx % 12) + 1;
    const s = isoToSerial(`${y}-${String(m).padStart(2, '0')}-01`);
    if (s > x1) break;
    const label = every >= 12 ? String(y) : withYear ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1];
    out.push({ x: s, label });
  }
  return out;
}
