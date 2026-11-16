import { addDays, type IsoDate } from './dates';
import { readTable, toDate } from './oura';

// Life events (sick, travel, holiday...) live in an optional "Life events" tab,
// one row each, found by header name: Kind, From, To, Note, Leave out of tests.
// An empty To means it's still going. The app creates the tab on first save.

export const LIFE_EVENTS_TAB = 'Life events';
export const LIFE_EVENT_COLUMNS = ['Kind', 'From', 'To', 'Note', 'Leave out of tests'] as const;

export const LIFE_KINDS = ['Sick', 'Travel', 'Holiday', 'Injury', 'Stressful', 'Other'] as const;
/** Kinds that are left out of tests unless the row says otherwise. */
export const LEAVE_OUT_BY_DEFAULT = new Set(['Sick', 'Travel', 'Injury']);

export interface LifeEvent {
  kind: string;
  from: IsoDate;
  /** Last day, or null while it's still going. */
  to: IsoDate | null;
  note: string;
  leaveOut: boolean;
  /** Sheet row number (1-based), for ending an event. */
  row: number;
}

const yes = (v: unknown, kind: string) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return LEAVE_OUT_BY_DEFAULT.has(kind);
  return ['yes', 'y', 'true', '1', 'x'].includes(s) || v === true;
};

export function parseLifeEvents(rows: unknown[][]): LifeEvent[] {
  const t = readTable(rows);
  const out: LifeEvent[] = [];
  t.rows.forEach((get, i) => {
    const from = toDate(get('From'));
    if (!from) return;
    const raw = String(get('Kind') ?? '').trim();
    const kind = LIFE_KINDS.find((k) => k.toLowerCase() === raw.toLowerCase()) ?? (raw || 'Other');
    const to = toDate(get('To'));
    out.push({ kind, from, to: to && to >= from ? to : null, note: String(get('Note') ?? '').trim(), leaveOut: yes(get('Leave out of tests'), kind), row: i + 2 });
  });
  return out.sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : 0));
}

/** The last day an event covers: its To, or today while it's still going. */
export const lastDay = (e: LifeEvent, today: IsoDate): IsoDate => e.to ?? (e.from > today ? e.from : today);

/** Every date covered by events that are left out of tests, with the event kind. */
export function leftOutDays(events: LifeEvent[], today: IsoDate): Map<IsoDate, string> {
  const out = new Map<IsoDate, string>();
  for (const e of events) {
    if (!e.leaveOut) continue;
    const end = lastDay(e, today);
    for (let d = e.from; d <= end; d = addDays(d, 1)) if (!out.has(d)) out.set(d, e.kind);
  }
  return out;
}

/** Events that overlap a date range. */
export const eventsBetween = (events: LifeEvent[], from: IsoDate, to: IsoDate, today: IsoDate) =>
  events.filter((e) => e.from <= to && lastDay(e, today) >= from);

export function eventToRow(e: Omit<LifeEvent, 'row'>): string[] {
  return [e.kind, e.from, e.to ?? '', e.note, e.leaveOut ? 'yes' : 'no'];
}
