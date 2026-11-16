import { isoToSerial, todayIso } from '../data/dates';
import { lastDay, type LifeEvent } from '../data/lifeEvents';
import type { Band } from './LineChart';

/** Life events as chart bands, in date serials (what LineChart and dayX use). */
export function eventBands(events: LifeEvent[] | undefined, today = todayIso()): Band[] {
  return (events ?? []).map((e) => ({ x0: isoToSerial(e.from), x1: isoToSerial(lastDay(e, today)), kind: e.kind }));
}
