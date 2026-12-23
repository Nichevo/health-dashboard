// Finds columns by their header text instead of by letter, so inserting or
// moving a column in the sheet doesn't silently break the app.
//
// The Tracking tab has up to three header rows:
//   row 1: group labels that span several columns (e.g. "Pushups" over Target/Actual)
//   row 2: plan tags for supplement columns (e.g. "Daily_AM")
//   row 3: the column names, starting with "Date" in column A
// The row holding "Date" in column A is treated as the name row; the rows
// above it are the group row (first) and plan row (just above the names).

export interface Column {
  index: number; // 0-based
  letter: string;
  name: string;
  group: string; // carried forward from the group row
  plan: string; // plan tag, if any
}

export interface HeaderMap {
  headerRowCount: number; // rows to skip before data
  columns: Column[];
}

export interface ColumnRef {
  header: string;
  group?: string;
}

export function columnLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** "A" is 1, "AZ" is 52. */
export const columnNumber = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export function buildHeaderMap(rows: unknown[][]): HeaderMap {
  const nameRow = rows.findIndex((r) => norm(r?.[0]) === 'date');
  if (nameRow < 0) throw new Error('Could not find a header row with "Date" in column A.');
  const names = rows[nameRow] ?? [];
  const groups = nameRow > 0 ? rows[0] ?? [] : [];
  const plans = nameRow > 1 ? rows[nameRow - 1] ?? [] : [];
  const width = Math.max(names.length, groups.length, plans.length);
  const columns: Column[] = [];
  let group = '';
  for (let i = 0; i < width; i++) {
    const g = String(groups[i] ?? '').trim();
    if (g) group = g;
    columns.push({
      index: i,
      letter: columnLetter(i),
      name: String(names[i] ?? '').trim(),
      group,
      plan: String(plans[i] ?? '').trim(),
    });
  }
  return { headerRowCount: nameRow + 1, columns };
}

/** Parses "Group › Header", "Group > Header" or just "Header". */
export function parseColumnRef(text: string): ColumnRef {
  const parts = text.split(/\s*(?:›|>)\s*/);
  if (parts.length >= 2) return { group: parts[0].trim(), header: parts.slice(1).join(' ').trim() };
  return { header: text.trim() };
}

export function describeRef(ref: ColumnRef): string {
  return ref.group ? `${ref.group} › ${ref.header}` : ref.header;
}

/**
 * Finds a column. With a group, both must match. Without one, the header must
 * be unique; if it appears more than once the first match is returned and
 * `ambiguous` is set so the setup screen can flag it.
 */
export function findColumn(map: HeaderMap, ref: ColumnRef): { column?: Column; ambiguous: boolean } {
  const matches = map.columns.filter(
    (c) => norm(c.name) === norm(ref.header) && (!ref.group || norm(c.group) === norm(ref.group)),
  );
  return { column: matches[0], ambiguous: matches.length > 1 };
}
