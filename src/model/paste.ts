import { parseDelimited } from '../file/importData';
import { parseNumber } from './table';

/** Spreadsheet error codes and common missing-value marks: pasted as empty cells. */
const MISSING = /^(#N\/A|#NA|#DIV\/0!|#VALUE!|#REF!|#NAME\?|#NUM!|#NULL!|NA|N\/A|NaN|\.|-|–|—)$/i;

/**
 * Text copied from Excel, LibreOffice or Google Sheets as it shows on screen, made into a plain number where it is one:
 * 1,234.5 → 1234.5, 12% → 12, (3.2) → -3.2, −4 (Unicode minus) → -4, $5 → 5, non-breaking spaces dropped.
 * Returns '' for an empty or missing cell, and the text itself when it is not a number.
 */
export function pasteCellText(raw: string): string {
  let t = raw.replace(/[\u00a0\u2007\u202f]/g, ' ').trim();
  if (t === '' || MISSING.test(t)) return '';
  let s = t.replace(/[\u2212\u2012\u2013]/g, '-');
  let neg = false;
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) {
    neg = true;
    s = paren[1].trim();
  }
  s = s.replace(/^([-+]?)\s*[$€£¥₹]\s*/, '$1').replace(/\s*[$€£¥₹]$/, '');
  s = s.replace(/\s*%$/, '');
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?([eE][-+]?\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^[-+]?\d{1,3}( \d{3})+(\.\d+)?$/.test(s)) s = s.replace(/ /g, '');
  const n = parseNumber(s);
  if (n === undefined || n === null) return t;
  t = String(neg ? -n : n);
  return t;
}

export interface Pasted {
  /** Titles from a first row of words above numbers, else null. */
  titles: string[] | null;
  rows: string[][];
}

/** Tab-separated text from the clipboard, with quoted cells (tabs or line breaks inside) kept whole. */
export function parsePasted(text: string): Pasted {
  const grid = parseDelimited(text.replace(/\r\n?/g, '\n').replace(/\n+$/, ''), '\t');
  const rows = grid.map((r) => r.map(pasteCellText));
  if (rows.length < 2) return { titles: null, rows };
  const isNum = (x: string) => x !== '' && parseNumber(x) !== undefined;
  const first = grid[0];
  // The first row holds words and no numbers (a title row).
  const firstHasWords = first.some((x) => x.trim() !== '') && first.every((x, j) => x.trim() === '' || !isNum(rows[0][j]));
  // Below the first row, at least half the filled cells are numbers (a column of row labels may hold words).
  const rest = rows.slice(1);
  const filled = rest.flatMap((r) => r.slice(rest.some((x) => x[0] !== '' && !isNum(x[0])) ? 1 : 0)).filter((x) => x !== '');
  const numeric = filled.filter(isNum).length;
  const header = firstHasWords && filled.length > 0 && numeric / filled.length >= 0.5;
  return header ? { titles: first.map((x) => x.trim()), rows: rest } : { titles: null, rows };
}
