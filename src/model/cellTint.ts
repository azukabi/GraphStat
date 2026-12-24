// 0.33: colouring data cells by their value, so a big table shows its shape at a glance.

import type { DataTable } from './types';

export type TintScheme = 'heat' | 'cool' | 'bright' | 'grey';

export interface TintOptions {
  on: boolean;
  scheme: TintScheme;
  /** 'table' puts every number on one scale; 'column' gives each data set its own. */
  scope: 'table' | 'column';
  /** Fixed ends of the scale. Left out, the smallest and largest numbers are used. */
  low?: number | null;
  high?: number | null;
  /** Ignore the furthest 5% at each end, so one wild value does not flatten the rest. */
  trim?: boolean;
}

export const DEFAULT_TINT: TintOptions = { on: true, scheme: 'heat', scope: 'table', trim: false };

export const SCHEMES: { id: TintScheme; label: string; stops: [number, number, number][] }[] = [
  { id: 'heat', label: 'Cool to hot (blue, white, red)', stops: [[37, 99, 235], [255, 255, 255], [220, 38, 38]] },
  { id: 'cool', label: 'Pale to deep blue', stops: [[239, 246, 255], [147, 197, 253], [29, 78, 216]] },
  { id: 'bright', label: 'Bright: violet, lime, orange', stops: [[124, 58, 237], [163, 230, 53], [249, 115, 22]] },
  { id: 'grey', label: 'Light to dark grey', stops: [[248, 250, 252], [203, 213, 225], [100, 116, 139]] },
];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The colour for a value between lo and hi, as a CSS string. */
export function tintColor(value: number, lo: number, hi: number, scheme: TintScheme): string {
  const stops = (SCHEMES.find((s) => s.id === scheme) ?? SCHEMES[0]).stops;
  const t = hi > lo ? clamp01((value - lo) / (hi - lo)) : 0.5;
  const span = 1 / (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t / span));
  const f = (t - i * span) / span;
  const mix = stops[i].map((c, k) => Math.round(c + (stops[i + 1][k] - c) * f));
  return `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
}

/** Black on a pale colour, white on a dark one, so the number stays readable. */
export function tintInk(colour: string): string {
  const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(colour);
  if (!m) return '#0f172a';
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.42 ? '#0f172a' : '#ffffff';
}

function ends(nums: number[], opt: TintOptions): [number, number] | null {
  const xs = nums.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (xs.length < 2) return null;
  let lo = xs[0];
  let hi = xs[xs.length - 1];
  if (opt.trim) {
    lo = xs[Math.floor(0.05 * (xs.length - 1))];
    hi = xs[Math.ceil(0.95 * (xs.length - 1))];
  }
  if (typeof opt.low === 'number' && Number.isFinite(opt.low)) lo = opt.low;
  if (typeof opt.high === 'number' && Number.isFinite(opt.high)) hi = opt.high;
  return hi > lo ? [lo, hi] : null;
}

/** The ends of the scale: one pair for the whole table, or one per data set. */
export function tintScales(table: DataTable, opt: TintOptions): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  if (!opt.on) return out;
  const all: number[] = [];
  for (const ds of table.dataSets) {
    const nums: number[] = [];
    for (const col of ds.sub) for (const v of col) if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
    all.push(...nums);
    if (opt.scope === 'column') {
      const e = ends(nums, opt);
      if (e) out.set(ds.id, e);
    }
  }
  if (opt.scope === 'table') {
    const e = ends(all, opt);
    if (e) for (const ds of table.dataSets) out.set(ds.id, e);
  }
  return out;
}

/** The background for one cell, or undefined where it should be left alone. */
export function cellTint(value: number | null | undefined, dsId: string, scales: Map<string, [number, number]>, opt: TintOptions): { background: string; color: string } | undefined {
  if (!opt.on || typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const e = scales.get(dsId);
  if (!e) return undefined;
  const background = tintColor(value, e[0], e[1], opt.scheme);
  return { background, color: tintInk(background) };
}

/** The five steps shown in the dialog and under the grid. */
export function tintLegend(table: DataTable, opt: TintOptions): { value: number; colour: string }[] {
  const scales = tintScales(table, opt);
  const first = scales.values().next();
  if (first.done) return [];
  const [lo, hi] = first.value;
  return [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const value = lo + (hi - lo) * f;
    return { value, colour: tintColor(value, lo, hi, opt.scheme) };
  });
}

export function tintSummary(table: DataTable, opt: TintOptions): string {
  if (!opt.on) return 'Cells are not coloured.';
  const legend = tintLegend(table, opt);
  if (!legend.length) return 'Nothing to colour yet: this table holds no numbers.';
  const scope = opt.scope === 'table' ? 'the whole table on one scale' : 'each data set on its own scale';
  const trim = opt.trim ? ', ignoring the furthest 5% at each end' : '';
  return `${legend[0].value.toPrecision(4)} to ${legend[legend.length - 1].value.toPrecision(4)}, ${scope}${trim}.`;
}
