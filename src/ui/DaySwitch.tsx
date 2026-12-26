import { addDays, formatWithDay, todayIso, type IsoDate } from '../data/dates';

// Going back a day on Today and Supplements.

/** "Today", "Yesterday" or "Thu 24 Dec". */
export function dayName(date: IsoDate): string {
  const today = todayIso();
  return date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : formatWithDay(date);
}

/** Yesterday or today, with arrows for older days. `home` is the page for today, `days` what an earlier date is added to. */
export function DaySwitch({ date, home = '#/today', days = '#/today/' }: { date: IsoDate; home?: string; days?: string }) {
  const today = todayIso();
  const past = date < today;
  const other = past ? date : addDays(today, -1);
  const href = (d: IsoDate) => (d >= today ? home : `${days}${d}`);
  return (
    <div class="day-switch">
      <a class="btn" href={href(addDays(date, -1))} aria-label="Day before">‹</a>
      <div class="seg wide" role="group" aria-label="Day">
        <a class="seg-link" href={href(other)} aria-current={past ? 'date' : undefined}>{dayName(other)}</a>
        <a class="seg-link" href={home} aria-current={past ? undefined : 'date'}>Today</a>
      </div>
      {past ? <a class="btn" href={href(addDays(date, 1))} aria-label="Day after">›</a> : <span class="btn off" aria-hidden="true">›</span>}
    </div>
  );
}
