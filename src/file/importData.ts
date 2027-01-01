// Read CSV, TSV, plain text and Excel (.xlsx) files into a grid of strings.
// The .xlsx reader handles the parts a data file needs: shared strings, inline
// strings, numbers and booleans on any sheet. It does not evaluate formulas;
// it uses the value Excel saved with them.
import { strFromU8, unzipSync } from 'fflate';
import { readDta, readJsonData, readOds, readSav, readXpt } from './statFiles';

export type Grid = string[][];

export interface ImportedFile {
  name: string;
  /** Where the file is on disk, when it was picked from disk (0.15: for linking). */
  path?: string;
  sheets: { name: string; grid: Grid }[];
  /** From a statistics program or JSON (0.16): offer a multiple variables table, which keeps text. */
  fromStats?: boolean;
}

// ---------------- delimited text ----------------

export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  let best = ',';
  let bestScore = -1;
  for (const d of ['\t', ',', ';', '|']) {
    const counts = lines.map((l) => splitLine(l, d).length);
    if (!counts.length) continue;
    // Instrument files open with a few lines of header that hold no delimiter at all, so judge a
    // delimiter by the width most of its lines agree on, not by the width of the first line.
    const tally = new Map<number, number>();
    for (const c of counts) if (c > 1) tally.set(c, (tally.get(c) ?? 0) + 1);
    let width = 0;
    let consistent = 0;
    for (const [c, n] of tally) if (n > consistent || (n === consistent && c > width)) ((consistent = n), (width = c));
    const score = width > 1 ? consistent * 100 + width : 0;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function splitLine(line: string, d: string): string[] {
  return parseDelimited(line, d)[0] ?? [];
}

/** RFC 4180 style: quotes around fields, doubled quotes inside, newlines inside quotes. */
export function parseDelimited(text: string, d: string): Grid {
  const rows: Grid = [];
  let row: string[] = [];
  let field = '';
  let i = 0;
  let quoted = false;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      quoted = true;
      i++;
    } else if (ch === d) {
      row.push(field);
      field = '';
      i++;
    } else if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      field += ch;
      i++;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return trimGrid(rows);
}

export function trimGrid(g: Grid): Grid {
  const rows = g.map((r) => r.map((c) => c.trim()));
  while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
  const width = Math.max(0, ...rows.map((r) => {
    let w = r.length;
    while (w > 0 && r[w - 1] === '') w--;
    return w;
  }));
  return rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
}

// ---------------- xlsx ----------------

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decodeXml(m[1]) : null;
}

/** Text of every <t> inside a fragment (rich text runs are joined). */
function texts(fragment: string): string {
  let out = '';
  for (const m of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) out += m[1] ? decodeXml(m[1]) : '';
  return out;
}

function colIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function resolvePath(target: string): string {
  const t = target.replace(/^\//, '');
  return t.startsWith('xl/') ? t : `xl/${t}`;
}

export function parseXlsx(bytes: Uint8Array): { name: string; grid: Grid }[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This file is not a valid Excel workbook (.xlsx).');
  }
  const read = (p: string) => (files[p] ? strFromU8(files[p]) : null);
  const wb = read('xl/workbook.xml');
  if (!wb) throw new Error('This file is not a valid Excel workbook (.xlsx). Older .xls files must be saved as .xlsx or .csv first.');
  const rels = read('xl/_rels/workbook.xml.rels') ?? '';
  const relMap = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id');
    const target = attr(m[0], 'Target');
    if (id && target) relMap.set(id, resolvePath(target));
  }
  const shared: string[] = [];
  const ss = read('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(texts(m[1]));

  const sheets: { name: string; grid: Grid }[] = [];
  let n = 0;
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    n++;
    const name = attr(m[0], 'name') ?? `Sheet${n}`;
    const rid = attr(m[0], 'r:id');
    const path = (rid && relMap.get(rid)) || `xl/worksheets/sheet${n}.xml`;
    const xml = read(path);
    if (!xml) continue;
    const grid: Grid = [];
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rAttr = attr(`<row${rm[1]}>`, 'r');
      const r = rAttr ? Number(rAttr) - 1 : grid.length;
      const cells: string[] = [];
      let next = 0;
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const open = `<c${cm[1]}>`;
        const ref = attr(open, 'r');
        const c = ref ? colIndex(ref) : next;
        next = c + 1;
        const t = attr(open, 't');
        const inner = cm[2] ?? '';
        const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let text = '';
        if (t === 's') text = v !== undefined ? shared[Number(v)] ?? '' : '';
        else if (t === 'inlineStr') text = texts(inner);
        else if (t === 'b') text = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : '';
        else if (t === 'e') text = '';
        else text = v !== undefined ? decodeXml(v) : '';
        cells[c] = text;
      }
      grid[r] = Array.from({ length: cells.length }, (_, i) => cells[i] ?? '');
    }
    for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = [];
    sheets.push({ name, grid: trimGrid(grid) });
  }
  if (!sheets.length) throw new Error('No worksheets were found in this workbook.');
  return sheets;
}

// ---------------- into a table ----------------

export function readImportFile(name: string, bytes: Uint8Array): ImportedFile {
  const lower = name.toLowerCase();
  const ext = lower.slice(lower.lastIndexOf('.'));
  if (ext === '.sav' || ext === '.zsav') return { name, sheets: readSav(bytes), fromStats: true };
  if (ext === '.dta') return { name, sheets: readDta(bytes), fromStats: true };
  if (ext === '.xpt' || ext === '.xport') return { name, sheets: readXpt(bytes), fromStats: true };
  if (ext === '.ods') return { name, sheets: readOds(bytes) };
  if (ext === '.json') return { name, sheets: readJsonData(new TextDecoder('utf-8').decode(bytes)), fromStats: true };
  if (ext === '.sas7bdat') throw new Error('SAS .sas7bdat files are read by the statistics engine.');
  if (ext === '.prism' || ext === '.pzfx') throw new Error('Prism files come in with File > Import Data.');
  if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) return { name, sheets: parseXlsx(bytes) };
  if (lower.endsWith('.xls')) throw new Error('Old .xls workbooks cannot be read. Save the file as .xlsx or .csv in your spreadsheet program first.');
  const text = new TextDecoder('utf-8').decode(bytes);
  const d = lower.endsWith('.tsv') || lower.endsWith('.tab') ? '\t' : detectDelimiter(text);
  return { name, sheets: [{ name: 'Data', grid: parseDelimited(text, d) }] };
}

/** A number from a spreadsheet cell: accepts 1,234.5 and a decimal comma such as 3,7. */
export function cellNumber(text: string, decimalComma: boolean): number | null | undefined {
  let t = text.trim().replace(/\s/g, '');
  if (t === '') return null;
  if (decimalComma) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

export interface ImportPlan {
  titlesInFirstRow: boolean;
  rowTitlesInFirstColumn: boolean;
  decimalComma: boolean;
}

/** Guess the layout: a header row if the first row has text over numbers; row titles if column one is text. */
export function guessPlan(grid: Grid): ImportPlan {
  const isNum = (s: string, dc: boolean) => typeof cellNumber(s, dc) === 'number';
  const body = grid.slice(1, 30);
  const commaLooksDecimal = grid.flat().some((c) => /^-?\d+,\d{1,2}$|^-?\d+,\d{4,}$/.test(c.trim())) && !grid.flat().some((c) => /^-?\d+\.\d+$/.test(c.trim()));
  const dc = commaLooksDecimal;
  const first = grid[0] ?? [];
  const firstText = first.filter((c) => c !== '' && !isNum(c, dc)).length;
  const titlesInFirstRow = firstText > 0 && firstText >= first.filter((c) => c !== '').length / 2;
  const rows = titlesInFirstRow ? body : grid.slice(0, 30);
  const col0 = rows.map((r) => r[0] ?? '').filter((c) => c !== '');
  const rowTitlesInFirstColumn = (grid[0]?.length ?? 0) > 1 && col0.length > 0 && col0.filter((c) => !isNum(c, dc)).length >= col0.length / 2;
  return { titlesInFirstRow, rowTitlesInFirstColumn, decimalComma: dc };
}

export interface ImportResult {
  titles: string[];
  rowTitles: (string | null)[];
  columns: (number | null)[][];
  skipped: number; // cells with text that is not a number
}

export function gridToColumns(grid: Grid, plan: ImportPlan): ImportResult {
  const body = plan.titlesInFirstRow ? grid.slice(1) : grid;
  const header = plan.titlesInFirstRow ? grid[0] ?? [] : [];
  const c0 = plan.rowTitlesInFirstColumn ? 1 : 0;
  const width = Math.max(0, ...grid.map((r) => r.length)) - c0;
  const titles: string[] = [];
  const columns: (number | null)[][] = [];
  let skipped = 0;
  for (let c = 0; c < width; c++) {
    titles.push(header[c + c0] || `Column ${c + 1}`);
    columns.push(
      body.map((r) => {
        const v = cellNumber(r[c + c0] ?? '', plan.decimalComma);
        if (v === undefined) {
          skipped++;
          return null;
        }
        return v;
      }),
    );
  }
  // Drop columns that hold no numbers at all.
  const keep = columns.map((col) => col.some((v) => v !== null));
  return {
    titles: titles.filter((_, i) => keep[i]),
    columns: columns.filter((_, i) => keep[i]),
    rowTitles: plan.rowTitlesInFirstColumn ? body.map((r) => r[0] || null) : body.map(() => null),
    skipped,
  };
}
