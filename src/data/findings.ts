import type { IsoDate } from './dates';
import { date as readDate } from './settings';

// The Findings tab remembers what the app has found, so phone and iPad agree
// and nothing is lost: each finding's group, since when, and whether you
// archived it. The numbers themselves are worked out fresh from the sheet.

export const FINDINGS_TAB = 'Findings';
export const FINDING_COLUMNS = ['key', 'name', 'group', 'since', 'sure', 'archived_on'] as const;

export type FindingGroup = 'confirmed' | 'building' | 'faded' | 'focus';

export interface FindingRecord {
  key: string;
  name: string;
  group: FindingGroup | '';
  since?: IsoDate;
  /** Last confidence, 0.5 to 1, kept for archived findings. */
  sure: number | null;
  archivedOn?: IsoDate;
  /** 1-based sheet row. */
  row: number;
}

export function parseFindings(rows: unknown[][]): FindingRecord[] {
  if (!rows.length) return [];
  const header = rows[0].map((h) => String(h ?? '').trim().toLowerCase());
  const at = (r: unknown[], k: string) => {
    const i = header.indexOf(k);
    return i >= 0 ? String(r[i] ?? '').trim() : '';
  };
  const out: FindingRecord[] = [];
  rows.slice(1).forEach((r, i) => {
    const key = at(r, 'key');
    if (!key) return;
    const sure = Number(at(r, 'sure'));
    out.push({
      key,
      name: at(r, 'name'),
      group: (at(r, 'group') as FindingGroup) || '',
      since: readDate(at(r, 'since')),
      sure: Number.isFinite(sure) && sure > 0 ? sure : null,
      archivedOn: readDate(at(r, 'archived_on')),
      row: i + 2,
    });
  });
  return out;
}

export function findingToRow(f: Omit<FindingRecord, 'row'>): (string | number)[] {
  const m: Record<(typeof FINDING_COLUMNS)[number], string | number> = {
    key: f.key,
    name: f.name,
    group: f.group,
    since: f.since ?? '',
    sure: f.sure != null ? Math.round(f.sure * 1000) / 1000 : '',
    archived_on: f.archivedOn ?? '',
  };
  return FINDING_COLUMNS.map((c) => m[c]);
}
