import { isoToSerial, todayIso } from '../data/dates';
import { lastDay } from '../data/lifeEvents';
/** Life events as chart bands, in date serials (what LineChart and dayX use). */
export function eventBands(events, today = todayIso()) {
    return (events ?? []).map((e) => ({ x0: isoToSerial(e.from), x1: isoToSerial(lastDay(e, today)), kind: e.kind }));
}
