import type { DataTable } from '../model/types';
import { isExcluded, trimRowCount } from '../model/table';

export interface KMStep {
  t: number;
  atRisk: number;
  events: number;
  censored: number;
  /** Survival just after time t, as a fraction. */
  S: number;
  lo: number | null;
  hi: number | null;
}

/** Subjects of one survival data set: [time, 1 = event | 0 = censored]. Blank or other codes are skipped. */
export function subjects(table: DataTable, dsId: string, eventCode = 1, censorCode = 0): [number, 0 | 1][] {
  const ds = table.dataSets.find((d) => d.id === dsId);
  if (!ds) return [];
  const rows = trimRowCount(table);
  const out: [number, 0 | 1][] = [];
  for (let r = 0; r < rows; r++) {
    const t = table.x?.[r];
    const v = ds.sub[0]?.[r];
    if (t == null || v == null || !Number.isFinite(t) || t < 0 || isExcluded(ds, 0, r)) continue;
    if (v === eventCode) out.push([t, 1]);
    else if (v === censorCode) out.push([t, 0]);
  }
  return out;
}

/** Kaplan-Meier product-limit estimate with Greenwood variance and a log-log confidence band. */
export function kaplanMeier(subj: [number, 0 | 1][], z = 1.959964): KMStep[] {
  const times = [...new Set(subj.map((s) => s[0]))].sort((a, b) => a - b);
  let S = 1;
  let v = 0;
  const out: KMStep[] = [];
  for (const t of times) {
    const atRisk = subj.filter((s) => s[0] >= t).length;
    const events = subj.filter((s) => s[0] === t && s[1] === 1).length;
    const censored = subj.filter((s) => s[0] === t && s[1] === 0).length;
    if (events) {
      S *= 1 - events / atRisk;
      v = atRisk > events ? v + events / (atRisk * (atRisk - events)) : Infinity;
    }
    let lo: number | null = null;
    let hi: number | null = null;
    if (S > 0 && S < 1 && Number.isFinite(v) && v > 0) {
      const k = (z * Math.sqrt(v)) / Math.abs(Math.log(S));
      lo = S ** Math.exp(k);
      hi = S ** Math.exp(-k);
    } else if (S === 1 || S === 0) {
      lo = hi = S;
    }
    out.push({ t, atRisk, events, censored, S, lo, hi });
  }
  return out;
}
