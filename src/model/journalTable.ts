// 0.30: the table a journal asks for — what was estimated, how sure we are, and the P value —
// pulled out of the analyses and laid out once, with the decimals and the P style set in one place.
import type { AnalysisResult, ResultCell, ResultRow } from './types';

export interface JournalRow {
  label: string;
  estimate: number | null;
  lo: number | null;
  hi: number | null;
  p: number | null;
  n: number | null;
  /** A heading row, with no numbers of its own. */
  section?: boolean;
}

export interface JournalStyle {
  decimals: number;
  /** 'three' = 0.004 and <0.001; 'two' = two significant figures; 'exact' = as many digits as it takes. */
  pStyle: 'three' | 'two' | 'exact';
  /** What sits between the two ends of the interval. */
  ciSep: ' to ' | ', ' | ' – ';
  ciLevel: number;
  showN: boolean;
  stars: boolean;
}

export const DEFAULT_STYLE: JournalStyle = { decimals: 2, pStyle: 'three', ciSep: ' to ', ciLevel: 0.95, showN: false, stars: false };

const num = (c: ResultCell | undefined): number | null => {
  if (typeof c === 'number' && Number.isFinite(c)) return c;
  if (c && typeof c === 'object' && typeof (c as { v?: unknown }).v === 'number') return (c as { v: number }).v;
  if (typeof c === 'string') {
    const m = c.match(/-?\d+(\.\d+)?([eE]-?\d+)?/);
    if (m) return Number(m[0]);
  }
  return null;
};

const isP = (s: string) => /^p( value)?$/i.test(s.trim()) || /\bp value\b/i.test(s);
const isEst = (s: string) => /estimate|difference|mean|ratio|coefficient|slope|hazard|odds|effect size/i.test(s);
const isLo = (s: string) => /(lower|ci low|^low)/i.test(s.trim());
const isHi = (s: string) => /(upper|ci high|^high)/i.test(s.trim());
const isCI = (s: string) => /\bci\b|confidence interval|interval/i.test(s);

/** Both ends of an interval written in one cell, such as "0.41 to 0.94" or "(0.41, 0.94)". */
export function parseInterval(c: ResultCell | undefined): [number, number] | null {
  if (c && typeof c === 'object') {
    const o = c as { lo?: unknown; hi?: unknown; low?: unknown; high?: unknown };
    const a = typeof o.lo === 'number' ? o.lo : typeof o.low === 'number' ? o.low : null;
    const b = typeof o.hi === 'number' ? o.hi : typeof o.high === 'number' ? o.high : null;
    if (a !== null && b !== null) return [a, b];
  }
  if (typeof c !== 'string') return null;
  const m = c.match(/(-?\d+(?:\.\d+)?(?:[eE]-?\d+)?)\s*(?:to|,|–|-{1,2})\s*(-?\d+(?:\.\d+)?(?:[eE]-?\d+)?)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/**
 * Read one analysis into estimate, interval and P. Columns are found by their headings, and tabs
 * that carry different parts of the same row (the estimates in one, the P values in another) are
 * merged by the row's label, which is how most of these results are laid out.
 */
export function rowsFromResult(name: string, res: AnalysisResult | undefined): JournalRow[] {
  if (!res) return [];
  const order: string[] = [];
  const byLabel = new Map<string, JournalRow>();
  for (const tab of res.tabs ?? []) {
    const cols = (tab.columns ?? []).slice(1);
    const iEst = cols.findIndex(isEst);
    const iLo = cols.findIndex(isLo);
    const iHi = cols.findIndex(isHi);
    const iCI = cols.findIndex((c) => isCI(c) && !isLo(c) && !isHi(c));
    const iP = cols.findIndex(isP);
    if (iEst < 0 && iP < 0 && iCI < 0) continue;
    // Where a result names the variable in its own column, that name is the row's label: it is what
    // a journal prints, and it is how the same row is recognised in the tab that holds the P values.
    const iName = cols.findIndex((c) => /^(variable|name|term|predictor|parameter|comparison|group)$/i.test(c.trim()));
    for (const r of tab.rows ?? []) {
      if (r.section) continue;
      const named = iName >= 0 && typeof r.cells?.[iName] === 'string' ? (r.cells[iName] as string).trim() : '';
      const label = named || (r.label ?? '').trim();
      if (!label) continue;
      const est = iEst >= 0 ? num(r.cells?.[iEst]) : null;
      const pair = iCI >= 0 ? parseInterval(r.cells?.[iCI]) : null;
      const lo = iLo >= 0 ? num(r.cells?.[iLo]) : (pair?.[0] ?? null);
      const hi = iHi >= 0 ? num(r.cells?.[iHi]) : (pair?.[1] ?? null);
      const p = iP >= 0 ? num(r.cells?.[iP]) : null;
      if (est === null && p === null && lo === null) continue;
      const have = byLabel.get(label);
      if (!have) {
        order.push(label);
        byLabel.set(label, { label, estimate: est, lo, hi, p, n: null });
        continue;
      }
      // Two tabs can estimate the same thing in different ways (a coefficient and a hazard ratio):
      // keep both, the second one named after its tab, rather than quietly dropping one.
      if (have.estimate !== null && est !== null && est !== have.estimate) {
        const key = `${label} (${tab.title.toLowerCase()})`;
        if (!byLabel.has(key)) {
          order.push(key);
          byLabel.set(key, { label: key, estimate: est, lo, hi, p, n: null });
        }
        continue;
      }
      have.estimate ??= est;
      have.lo ??= lo;
      have.hi ??= hi;
      have.p ??= p;
    }
  }
  if (!order.length) return [];
  return [{ label: name, estimate: null, lo: null, hi: null, p: null, n: null, section: true }, ...order.map((l) => byLabel.get(l)!)];
}

export function formatNumber(v: number | null, decimals: number): string {
  if (v === null) return '';
  if (v !== 0 && (Math.abs(v) >= 1e6 || Math.abs(v) < 10 ** -(decimals + 2))) return v.toExponential(Math.max(1, decimals));
  return v.toFixed(decimals);
}

export function formatP(p: number | null, style: JournalStyle['pStyle']): string {
  if (p === null) return '';
  if (style === 'exact') return p < 1e-10 ? p.toExponential(2) : String(Number(p.toPrecision(4)));
  if (style === 'two') return p < 0.0001 ? '<0.0001' : Number(p.toPrecision(2)).toString();
  if (p < 0.001) return '<0.001';
  return p.toFixed(3);
}

export function starsFor(p: number | null): string {
  if (p === null) return '';
  return p <= 0.0001 ? '****' : p <= 0.001 ? '***' : p <= 0.01 ? '**' : p <= 0.05 ? '*' : 'ns';
}

export function formatInterval(r: JournalRow, s: JournalStyle): string {
  if (r.lo === null || r.hi === null) return '';
  return `${formatNumber(r.lo, s.decimals)}${s.ciSep}${formatNumber(r.hi, s.decimals)}`;
}

/** The table as headings and cells of text, ready for Word, Excel, LaTeX or the clipboard. */
export function laidOut(rows: JournalRow[], s: JournalStyle): { head: string[]; rows: { cells: string[]; section?: boolean }[] } {
  const head = ['', 'Estimate', `${Math.round(s.ciLevel * 100)}% CI`, 'P value'];
  if (s.showN) head.splice(1, 0, 'n');
  if (s.stars) head.push('');
  const body = rows.map((r) => {
    if (r.section) return { cells: [r.label, ...Array(head.length - 1).fill('')], section: true };
    const cells = [r.label, formatNumber(r.estimate, s.decimals), formatInterval(r, s), formatP(r.p, s.pStyle)];
    if (s.showN) cells.splice(1, 0, r.n === null ? '' : String(r.n));
    if (s.stars) cells.push(starsFor(r.p));
    return { cells };
  });
  return { head, rows: body };
}

const texEscape = (t: string) => t.replace(/([&%$#_{}])/g, '\\$1').replace(/–/g, '--').replace(/</g, '$<$');

/** A LaTeX table in the booktabs style most journals' classes already load. */
export function toLatex(rows: JournalRow[], s: JournalStyle, caption: string): string {
  const { head, rows: body } = laidOut(rows, s);
  const spec = `l${'r'.repeat(head.length - 1)}`;
  const lines = [
    '\\begin{table}[htbp]',
    '\\centering',
    `\\caption{${texEscape(caption)}}`,
    `\\begin{tabular}{${spec}}`,
    '\\toprule',
    `${head.map(texEscape).join(' & ')} \\\\`,
    '\\midrule',
  ];
  for (const r of body) lines.push(r.section ? `\\multicolumn{${head.length}}{l}{\\textit{${texEscape(r.cells[0])}}} \\\\` : `${r.cells.map(texEscape).join(' & ')} \\\\`);
  lines.push('\\bottomrule', '\\end{tabular}', '\\end{table}');
  return lines.join('\n');
}

/** Tab separated, for pasting straight into a manuscript or a spreadsheet. */
export function toText(rows: JournalRow[], s: JournalStyle): string {
  const { head, rows: body } = laidOut(rows, s);
  return [head.join('\t'), ...body.map((r) => r.cells.join('\t'))].join('\n');
}

/** A row of a result, for the preview in the dialog. */
export function labelOf(r: ResultRow): string {
  return r.label ?? '';
}
