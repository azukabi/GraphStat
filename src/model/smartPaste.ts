// Paste with preview (0.22): text copied from anywhere is checked for its separator, decimal commas,
// a header row and a long layout (a column of group names beside a column of values), and turned into
// the columns of a new table.
import { pasteCellText } from './paste';

export interface PasteOptions {
  sep: 'tab' | 'comma' | 'semicolon' | 'space';
  decimalComma: boolean;
  header: boolean;
  layout: 'wide' | 'long';
  /** Long layout: the column holding group names, and the column of values. */
  labelCol: number;
  valueCol: number;
}

export interface PastePlan {
  grid: string[][];
  opts: PasteOptions;
}

export interface PasteResult {
  titles: string[];
  columns: (number | null)[][];
  /** Cells that were not empty but could not be read as numbers. */
  skipped: number;
}

const SEPS: Record<PasteOptions['sep'], string | RegExp> = { tab: '\t', comma: ',', semicolon: ';', space: /\s+/ };

export function splitText(text: string, sep: PasteOptions['sep']): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '');
  return lines.map((l) => (sep === 'space' ? l.trim() : l).split(SEPS[sep]).map((c) => c.trim().replace(/^"(.*)"$/, '$1')));
}

function readNumber(cell: string, decimalComma: boolean): number | null | undefined {
  let c = cell.trim();
  if (c === '') return null;
  if (decimalComma) c = c.replace(/\./g, '').replace(',', '.');
  const t = pasteCellText(c);
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** Guess how the pasted text is laid out. */
export function detectPaste(text: string): PastePlan {
  const t = text.replace(/\r\n?/g, '\n');
  const first = t.split('\n').filter((l) => l.trim() !== '').slice(0, 50);
  const has = (ch: string) => first.filter((l) => l.includes(ch)).length;
  let sep: PasteOptions['sep'] = 'tab';
  if (!has('\t')) {
    // Decimal commas in a one-column paste ("1,5") must not be read as a separator.
    const commaDecimals = first.filter((l) => /^\s*-?\d+,\d+\s*$/.test(l)).length;
    if (has(';')) sep = 'semicolon';
    else if (has(',') && commaDecimals < first.length / 2) sep = 'comma';
    else if (first.some((l) => /\S\s+\S/.test(l.trim()))) sep = 'space';
  }
  const grid = splitText(t, sep);
  const cells = grid.slice(0, 200).flat();
  const commaNum = cells.filter((c) => /^-?\d{1,3}(\.\d{3})*,\d+$|^-?\d+,\d+$/.test(c)).length;
  const dotNum = cells.filter((c) => /^-?\d+\.\d+$/.test(c) && !/^-?\d{1,3}\.\d{3}$/.test(c)).length;
  const decimalComma = sep !== 'comma' && commaNum > 0 && commaNum >= dotNum;
  const isNum = (c: string) => typeof readNumber(c, decimalComma) === 'number';
  const row0 = grid[0] ?? [];
  const row1 = grid[1] ?? [];
  const header = grid.length > 1 && row0.some((c) => c !== '' && !isNum(c)) && row1.filter(isNum).length >= row0.filter(isNum).length;
  const body = header ? grid.slice(1) : grid;
  const ncol = Math.max(0, ...grid.map((r) => r.length));
  // Long layout: one mostly-text column with repeated names and at least one numeric column.
  let layout: PasteOptions['layout'] = 'wide';
  let labelCol = 0;
  let valueCol = 1;
  if (ncol >= 2 && body.length >= 4) {
    const textCols: number[] = [];
    const numCols: number[] = [];
    for (let c = 0; c < ncol; c++) {
      const col = body.map((r) => r[c] ?? '').filter((x) => x !== '');
      const nums = col.filter(isNum).length;
      if (col.length && nums === 0) textCols.push(c);
      else if (col.length && nums >= col.length * 0.9) numCols.push(c);
    }
    if (textCols.length >= 1 && numCols.length >= 1) {
      const lc = textCols[0];
      const names = body.map((r) => r[lc] ?? '').filter((x) => x !== '');
      const distinct = new Set(names).size;
      if (distinct >= 2 && distinct <= names.length / 2) {
        layout = 'long';
        labelCol = lc;
        valueCol = numCols[numCols.length - 1];
      }
    }
  }
  return { grid, opts: { sep, decimalComma, header, layout, labelCol, valueCol } };
}

/** Turn the pasted grid into titled columns of numbers. */
export function buildPaste(grid: string[][], o: PasteOptions): PasteResult {
  const titlesRow = o.header ? grid[0] ?? [] : [];
  const body = o.header ? grid.slice(1) : grid;
  let skipped = 0;
  const num = (c: string | undefined) => {
    const v = readNumber(c ?? '', o.decimalComma);
    if (v === undefined) {
      skipped++;
      return null;
    }
    return v;
  };
  if (o.layout === 'long') {
    const order: string[] = [];
    const by = new Map<string, (number | null)[]>();
    for (const r of body) {
      const name = (r[o.labelCol] ?? '').trim();
      if (!name) continue;
      const v = num(r[o.valueCol]);
      if (v === null) continue;
      if (!by.has(name)) {
        by.set(name, []);
        order.push(name);
      }
      by.get(name)!.push(v);
    }
    return { titles: order, columns: order.map((n) => by.get(n)!), skipped };
  }
  const ncol = Math.max(0, ...grid.map((r) => r.length));
  const titles = Array.from({ length: ncol }, (_, c) => titlesRow[c]?.trim() || `Data set ${c + 1}`);
  const columns = Array.from({ length: ncol }, (_, c) => body.map((r) => num(r[c])));
  // Drop columns that are entirely empty.
  const keep = columns.map((col) => col.some((v) => v !== null));
  return { titles: titles.filter((_, i) => keep[i]), columns: columns.filter((_, i) => keep[i]), skipped };
}
