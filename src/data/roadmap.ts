import { readTable } from './oura';

// What's planned lives in an optional "Roadmap" tab in the user's sheet, so
// ideas can be added there without touching this code. Columns, found by
// header name: Item, Area, Status, Notes. Status is free text; Next, Later,
// Idea and Done are sorted in that order.

export const ROADMAP_TAB = 'Roadmap';
export const ROADMAP_COLUMNS = ['Item', 'Area', 'Status', 'Notes'] as const;

export interface RoadmapItem {
  item: string;
  area: string;
  status: string;
  notes: string;
}

const ORDER = ['now', 'next', 'later', 'idea', 'done'];
export const statusRank = (s: string) => {
  const i = ORDER.indexOf(s.trim().toLowerCase());
  return i < 0 ? ORDER.length - 1.5 : i;
};

export function parseRoadmap(rows: unknown[][]): RoadmapItem[] {
  const t = readTable(rows);
  const str = (v: unknown) => String(v ?? '').trim();
  return t.rows
    .map((get) => ({ item: str(get('Item')), area: str(get('Area')), status: str(get('Status')), notes: str(get('Notes')) }))
    .filter((r) => r.item)
    .map((r, i) => ({ r, i }))
    .sort((a, b) => statusRank(a.r.status) - statusRank(b.r.status) || a.i - b.i)
    .map(({ r }) => r);
}

export const isDone = (r: RoadmapItem) => r.status.trim().toLowerCase() === 'done';
