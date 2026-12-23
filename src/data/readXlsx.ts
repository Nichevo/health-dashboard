import { serialToIso } from './dates';
import { columnNumber } from './headers';
import { parseText } from './pasted';

// Reads an Excel file (.xlsx): a zip file with a few XML files in it. Each cell
// comes out as you would type it, 2026-12-17, 07:30 or 21.4%, whatever format it
// has there, so it goes the same way as copied cells and CSV files.

export interface FileSheet { name: string; read: () => Promise<string[][]> }

/** Unpacked, a part of the file bigger than this isn't a table to upload here. */
const MOST_BYTES = 80_000_000;

// ---------- the zip ----------

async function unpacked(data: Uint8Array<ArrayBuffer>, how: number): Promise<string> {
  if (how === 0) return new TextDecoder().decode(data);
  if (how !== 8 || typeof DecompressionStream === 'undefined') throw new Error("This browser can't open Excel files. Save it as CSV first.");
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

/** The files in a zip by name, each unpacked when it's asked for. */
function openZip(buffer: ArrayBuffer): Map<string, () => Promise<string>> {
  const v = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This isn't an Excel file (.xlsx).");
  const out = new Map<string, () => Promise<string>>();
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const [how, size, full] = [v.getUint16(at + 10, true), v.getUint32(at + 20, true), v.getUint32(at + 24, true)];
    const [title, extra, note, from] = [v.getUint16(at + 28, true), v.getUint16(at + 30, true), v.getUint16(at + 32, true), v.getUint32(at + 42, true)];
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, title));
    out.set(name.replace(/^\//, ''), async () => {
      if (full > MOST_BYTES) throw new Error('This file is too big to read here.');
      const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true);
      return unpacked(new Uint8Array(buffer, start, size), how);
    });
    at += 46 + title + extra + note;
  }
  return out;
}

// ---------- the XML ----------

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, n, x, name) => (n || x ? String.fromCodePoint(n ? Number(n) : parseInt(x, 16)) : NAMED[name] ?? all)).replace(/_x000D_/g, '');
/** Every element of a name: what's in its tag, and what's inside. Some programs put a prefix before each name. */
function* each(xml: string, name: string): Generator<{ tag: string; body: string }> {
  for (const m of xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?=[\\s/>])((?:"[^"]*"|'[^']*'|[^>"'])*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g'))) yield { tag: m[1], body: m[2] ?? '' };
}
const attribute = (tag: string, name: string): string | undefined => { const m = tag.match(new RegExp(`(?:^|\\s)(?:\\w+:)?${name}=(?:"([^"]*)"|'([^']*)')`)); return m ? plain(m[1] ?? m[2]) : undefined; };
/** All text in a cell, without the reading aids that Japanese files have. */
const textIn = (xml: string) => [...each(xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't')].map((x) => plain(x.body)).join('');

// ---------- how numbers are shown ----------

type Shown = 'date' | 'datetime' | 'time' | 'percent' | undefined;

/** What a number stands for, from the format of its cell. */
function shownAs(id: number, code: string | undefined): Shown {
  if (id === 9 || id === 10) return 'percent';
  if (id >= 14 && id <= 17) return 'date';
  if (id === 22) return 'datetime';
  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return 'time';
  if (!code) return undefined;
  // Without words in quotes, colours and what follows for numbers below zero.
  const bare = code.split(';')[0].replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').toLowerCase();
  if (bare.includes('%')) return 'percent';
  const [day, clock] = [/[dy]/.test(bare), /[hs]/.test(bare)];
  return day && clock ? 'datetime' : day ? 'date' : clock ? 'time' : undefined;
}

const two = (n: number) => String(n).padStart(2, '0');
const neat = (n: number) => String(Number(n.toPrecision(15)));

function say(n: number, as: Shown, late: number): string {
  if (as === 'percent') return `${neat(n * 100)}%`;
  if (!as || n < 0) return neat(n);
  const s = Math.round((n - Math.floor(n)) * 86400);
  const whole = Math.floor(n) + (s === 86400 ? 1 : 0);
  const [h, m, sec] = [Math.floor((s % 86400) / 3600), Math.floor(s / 60) % 60, s % 60];
  const clock = `${two(as === 'time' ? h + whole * 24 : h)}:${two(m)}${sec ? `:${two(sec)}` : ''}`;
  return as === 'time' ? clock : `${serialToIso(whole + late)}${as === 'datetime' && s % 86400 ? ` ${clock}` : ''}`;
}

// ---------- the file ----------

/** The sheets of an Excel file that aren't hidden. */
export async function openXlsx(buffer: ArrayBuffer): Promise<FileSheet[]> {
  const files = openZip(buffer);
  const part = async (name: string) => (await files.get(name)?.()) ?? '';
  const book = await part('xl/workbook.xml');
  if (!book) throw new Error("This isn't an Excel file (.xlsx).");
  const targets = new Map([...each(await part('xl/_rels/workbook.xml.rels'), 'Relationship')].map((x) => [attribute(x.tag, 'Id'), attribute(x.tag, 'Target') ?? '']));
  const pathOf = (id: string | undefined) => { const t = targets.get(id) ?? ''; return t.startsWith('/') ? t.slice(1) : `xl/${t}`; };
  // Files from old Macs count days from 1904.
  const late = [...each(book, 'workbookPr')].some((x) => /^(1|true)$/.test(attribute(x.tag, 'date1904') ?? '')) ? 1462 : 0;

  let shared: Promise<{ words: string[]; looks: Shown[] }> | undefined;
  const sharedParts = () => (shared ??= (async () => {
    const [strings, styles] = await Promise.all([part('xl/sharedStrings.xml'), part('xl/styles.xml')]);
    const codes = new Map([...each(styles, 'numFmt')].map((x) => [Number(attribute(x.tag, 'numFmtId')), attribute(x.tag, 'formatCode')]));
    const xfs = [...each(styles, 'cellXfs')][0]?.body ?? '';
    return { words: [...each(strings, 'si')].map((x) => textIn(x.body)), looks: [...each(xfs, 'xf')].map((x) => { const id = Number(attribute(x.tag, 'numFmtId') ?? 0); return shownAs(id, codes.get(id)); }) };
  })());

  return [...each(book, 'sheet')].filter((x) => !/hidden/i.test(attribute(x.tag, 'state') ?? '')).map(({ tag }) => ({
    name: attribute(tag, 'name') ?? '',
    read: async () => {
      const [sheet, { words, looks }] = await Promise.all([part(pathOf(attribute(tag, 'id'))), sharedParts()]);
      const out: string[][] = [];
      for (const r of each(sheet, 'row')) {
        const row: string[] = [];
        for (const c of each(r.body, 'c')) {
          const ref = attribute(c.tag, 'r')?.match(/^[A-Z]+/)?.[0];
          const type = attribute(c.tag, 't') ?? 'n';
          const v = [...each(c.body, 'v')][0]?.body;
          const text = type === 's' ? words[Number(v)] ?? '' : type === 'inlineStr' ? textIn(c.body) : type === 'e' || !v ? '' : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE')
            : type === 'n' ? say(Number(v), looks[Number(attribute(c.tag, 's') ?? 0)], late) : plain(v);
          const i = ref ? columnNumber(ref) - 1 : row.length;
          while (row.length < i) row.push('');
          row[i] = text.replace(/\s*\n\s*/g, ' ').trim();
        }
        const n = Number(attribute(r.tag, 'r') ?? out.length + 1);
        // Far-off rows that only have a colour or a border aren't worth the blanks before them.
        if (!row.some(Boolean)) continue;
        for (let gap = Math.min(n - 1 - out.length, 100); gap > 0; gap--) out.push([]);
        out.push(row);
      }
      return out;
    },
  }));
}

/** What a file holds: the sheets of an Excel file, or one table for a text file. */
export async function openTable(file: File): Promise<FileSheet[]> {
  const buffer = await file.arrayBuffer();
  const first = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  if (first[0] === 0x50 && first[1] === 0x4b) return openXlsx(buffer);
  if ((first[0] === 0xd0 && first[1] === 0xcf) || first[0] === 0x25) throw new Error(first[0] === 0x25 ? "This is a PDF. A table needs an Excel (.xlsx) or CSV file." : 'This is an old Excel file (.xls). Open it in Excel, save it as .xlsx and choose that one.');
  // Files from older Windows programs aren't in UTF-8.
  let text: string;
  try { text = new TextDecoder(first[0] === 0xff && first[1] === 0xfe ? 'utf-16le' : 'utf-8', { fatal: true }).decode(buffer); } catch { text = new TextDecoder('windows-1252').decode(buffer); }
  if (text.includes('\u0000')) throw new Error("This isn't a table. Choose an Excel (.xlsx) or CSV file.");
  return [{ name: file.name, read: async () => parseText(text) }];
}
