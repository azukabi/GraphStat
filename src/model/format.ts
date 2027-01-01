import type { ResultCell, ResultRow } from './types';
import { prefs } from './prefs';

/** Significant digits as set in Preferences (four by default), without scientific notation for everyday numbers. */
export function sig4(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return v === Infinity ? '∞' : v === -Infinity ? '-∞' : '';
  const d = Math.min(8, Math.max(2, prefs().digits));
  if (v === 0) return (0).toFixed(d - 1);
  const a = Math.abs(v);
  if (a >= 10 ** d && a < 1e12) return Math.round(v).toString();
  if (a < 1e-4 || a >= 1e12) return v.toExponential(d - 1);
  return v.toPrecision(d);
}

export function pValue(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return '';
  const k = prefs().pDecimals === 3 ? 3 : 4;
  if (p < 10 ** -k) return `<${(10 ** -k).toFixed(k)}`;
  return p.toFixed(k);
}

function num(v: ResultCell | undefined): number | null {
  return typeof v === 'number' ? v : null;
}

function dfText(df: number | null): string {
  if (df === null) return '';
  return Number.isInteger(df) ? String(df) : sig4(df);
}

export function formatResult(row: ResultRow, cell: ResultCell, index = 0): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'string') return cell;
  const fmt = row.fmts?.[index] ?? row.fmt;
  if (typeof cell === 'number') {
    switch (fmt) {
      case 'df':
        return dfText(cell);
      case 'int':
        return String(Math.round(cell));
      case 'pct':
        return sig4(cell) + '%';
      case 'p':
        return pValue(cell);
      default:
        return sig4(cell);
    }
  }
  const o = cell;
  switch (fmt) {
    case 'tdf':
      return `t=${sig4(num(o.t))}, df=${dfText(num(o.df))}`;
    case 'chidf':
      return `${sig4(num(o.chi))}, ${dfText(num(o.df))}`;
    case 'pm':
      return `${sig4(num(o.value))} ± ${sig4(num(o.pm))}`;
    case 'ci':
      return `${o.low === null ? '-∞' : sig4(num(o.low))} to ${o.high === null ? '∞' : sig4(num(o.high))}`;
    case 'fdf':
      return `${sig4(num(o.F))}, ${o.dfn}, ${o.dfd}`;
    default:
      return JSON.stringify(o);
  }
}

/** Axis tick labels: as few decimals as the tick step needs. */
export function tickLabel(v: number, step: number, decimals: number | null): string {
  if (decimals !== null) return v.toFixed(decimals);
  const d = Math.max(0, -Math.floor(Math.log10(Math.abs(step) || 1) + 1e-9));
  const s = v.toFixed(Math.min(d, 8));
  return s === '-0' ? '0' : s;
}
