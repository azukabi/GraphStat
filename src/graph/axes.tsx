// Shared axis, frame and grid drawing for every graph type, driven by the
// options of the Format Axes dialog.
import { scaleLinear, scaleLog, type ScaleLinear, type ScaleLogarithmic } from 'd3-scale';
import { useState, type ReactNode } from 'react';
import { edit } from '../model/store';
import { dateLabel, dateTicks } from '../model/dates';
import type { Axis, Graph, LinePattern } from '../model/types';
import { tickLabel } from '../model/format';

export type Scale = ScaleLinear<number, number> | ScaleLogarithmic<number, number>;

export interface AxisScale {
  s: Scale;
  ticks: number[];
  minors: number[];
  log: boolean;
  /** Pixel span of the break, when the axis has one. */
  gapPx?: [number, number];
}

const GAP_PX = 10;

/** A linear axis in two segments, with the values from `from` to `to` left out. */
function brokenScale(lo: number, hi: number, gap: { from: number; to: number; at: number }, r: [number, number]) {
  const [r0, r1] = r;
  const len = r1 - r0;
  const sign = Math.sign(len) || 1;
  const total = Math.abs(len) - GAP_PX;
  const f = Math.min(0.9, Math.max(0.1, (gap.at || 50) / 100));
  const s1 = scaleLinear().domain([lo, gap.from]).range([r0, r0 + sign * total * f]);
  const start2 = r0 + sign * (total * f + GAP_PX);
  const s2 = scaleLinear().domain([gap.to, hi]).range([start2, r1]);
  const fn = ((v: number) => (v <= gap.from ? s1(v) : v >= gap.to ? s2(v) : r0 + sign * (total * f + GAP_PX / 2))) as unknown as ScaleLinear<number, number>;
  (fn as unknown as { domain: () => number[] }).domain = () => [lo, hi];
  (fn as unknown as { range: () => number[] }).range = () => [r0, r1];
  (fn as unknown as { invert: (p: number) => number }).invert = (p: number) => (sign * (p - start2) >= 0 ? s2.invert(p) : s1.invert(p));
  const ticks = [...s1.ticks(Math.max(2, Math.round(6 * f))), ...s2.ticks(Math.max(2, Math.round(6 * (1 - f))))].filter((t) => t <= gap.from || t >= gap.to);
  const gapPx: [number, number] = [r0 + sign * total * f, start2];
  return { s: fn, ticks, gapPx };
}

export const hasGap = (axis: Axis) => !!axis.gap && !isLogAxis(axis) && axis.gap.to > axis.gap.from;

export const isLogAxis = (a: Axis) => a.scale !== 'linear';
export const logBase = (a: Axis) => (a.scale === 'log2' ? 2 : a.scale === 'ln' ? Math.E : 10);

export const TICK_LENGTHS: Record<NonNullable<Axis['tickLength']>, number> = { short: 3, normal: 6, long: 9, veryLong: 12 };
export const tickLen = (a: Axis) => TICK_LENGTHS[a.tickLength ?? 'normal'];

export function dashArray(p: LinePattern | undefined, w = 1): string | undefined {
  const k = Math.max(1, w);
  switch (p) {
    case 'dash':
      return `${4 * k} ${3 * k}`;
    case 'dot':
      return `${1 * k} ${2.5 * k}`;
    case 'dashDot':
      return `${5 * k} ${2.5 * k} ${1 * k} ${2.5 * k}`;
    case 'longDash':
      return `${9 * k} ${4 * k}`;
    default:
      return undefined;
  }
}

/** A scale for one axis: automatic range unless min or max are set, ticks and minor ticks. */
export function makeScale(axis: Axis, values: number[], range: [number, number], padZero: boolean, includeZero = false): AxisScale {
  const log = isLogAxis(axis);
  const base = logBase(axis);
  const lg = (v: number) => Math.log(v) / Math.log(base);
  const vals = values.filter((v) => Number.isFinite(v) && (!log || v > 0));
  if (includeZero && !log) vals.push(0);
  let lo = vals.length ? Math.min(...vals) : log ? 1 : 0;
  let hi = vals.length ? Math.max(...vals) : log ? base : 1;
  if (!log && padZero && lo > 0 && lo < (hi - lo) * 0.6) lo = 0;
  if (log) {
    lo = Math.pow(base, Math.floor(lg(lo) + 1e-9));
    hi = Math.pow(base, Math.ceil(lg(hi) - 1e-9));
    if (hi <= lo) hi = lo * base;
  } else if (hi === lo) {
    hi = lo + 1;
    lo = lo - 1;
  }
  if (axis.min !== null && (!log || axis.min > 0)) lo = axis.min;
  if (axis.max !== null && axis.max > lo) hi = axis.max;
  const r: [number, number] = axis.direction === 'reverse' ? [range[1], range[0]] : range;
  if (hasGap(axis)) {
    const gap = axis.gap!;
    if (axis.min === null) lo = Math.min(lo, gap.from);
    if (axis.max === null) hi = Math.max(hi, gap.to);
    if (axis.max === null) hi = scaleLinear().domain([gap.to, hi]).nice(4).domain()[1];
    if (axis.min === null) lo = scaleLinear().domain([lo, gap.from]).nice(4).domain()[0];
    if (lo < gap.from && gap.to < hi) {
      const b = brokenScale(lo, hi, gap, r);
      return { s: b.s, ticks: axis.tick && axis.tick > 0 ? tickRange(lo, hi, axis.tick).filter((t) => t <= gap.from || t >= gap.to) : b.ticks, minors: [], log: false, gapPx: b.gapPx };
    }
  }
  let s: Scale = log ? scaleLog().base(base).domain([lo, hi]).range(r) : scaleLinear().domain([lo, hi]).range(r);
  if (!log && axis.min === null && axis.max === null) s = (s as ScaleLinear<number, number>).nice(6);
  const [d0, d1] = s.domain() as [number, number];
  let ticks: number[] = [];
  if (log) {
    if (axis.tick && axis.tick > 0 && axis.tick % 1 === 0) {
      // On a log axis the interval counts decades (powers of the base).
      for (let e = Math.ceil(lg(d0) - 1e-9); e <= Math.floor(lg(d1) + 1e-9); e += axis.tick) ticks.push(Math.pow(base, e));
    } else for (let e = Math.ceil(lg(d0) - 1e-9); e <= Math.floor(lg(d1) + 1e-9); e++) ticks.push(Math.pow(base, e));
  } else if (axis.tick && axis.tick > 0 && (d1 - d0) / axis.tick < 400) {
    for (let v = Math.ceil(d0 / axis.tick - 1e-9) * axis.tick; v <= d1 + 1e-9 * Math.abs(d1 || 1); v += axis.tick) ticks.push(+v.toPrecision(12));
  } else if (axis.dates) {
    ticks = dateTicks(d0, d1).ticks;
  } else ticks = (s as ScaleLinear<number, number>).ticks(6);
  const minors: number[] = [];
  const m = axis.minorTicks;
  if (m > 0 && ticks.length > 1) {
    for (let i = 0; i < ticks.length - 1; i++) {
      for (let k = 1; k <= m; k++) {
        if (log && base === 10 && m >= 8) minors.push(ticks[i] * (k + 1));
        else if (log) minors.push(ticks[i] * Math.pow(ticks[i + 1] / ticks[i], k / (m + 1)));
        else minors.push(ticks[i] + ((ticks[i + 1] - ticks[i]) * k) / (m + 1));
      }
    }
  }
  return { s, ticks, minors, log };
}

function tickRange(lo: number, hi: number, step: number): number[] {
  const out: number[] = [];
  if ((hi - lo) / step > 400) return out;
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9 * Math.abs(hi || 1); v += step) out.push(+v.toPrecision(12));
  return out;
}

/** The two short slanted lines that mark a break in an axis. */
export function GapMark({ at, x, vertical, color, width }: { at: [number, number]; x: number; vertical: boolean; color: string; width: number }) {
  const [a, b] = at;
  const d = 6;
  const lines = vertical
    ? [
        [x - d, a + 3, x + d, a - 3],
        [x - d, b + 3, x + d, b - 3],
      ]
    : [
        [a - 3, x + d, a + 3, x - d],
        [b - 3, x + d, b + 3, x - d],
      ];
  return (
    <g className="axis-gap">
      {vertical ? <rect x={x - d - 1} y={Math.min(a, b)} width={2 * d + 2} height={Math.abs(b - a)} fill="#fff" /> : <rect x={Math.min(a, b)} y={x - d - 1} width={Math.abs(b - a)} height={2 * d + 2} fill="#fff" />}
      {lines.map(([x1, y1, x2, y2], i) => (
        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width} />
      ))}
    </g>
  );
}

function group(intPart: string, sep: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/** Tick labels in the number format chosen on the axis tab. Power-of-10 labels come back as "10^3". */
export function tickFormatter(axis: Axis, ticks: number[], log: boolean): (v: number) => string {
  if (axis.dates && !log) {
    const auto = ticks.length > 1 ? dateTicks(ticks[0], ticks[ticks.length - 1], ticks.length - 1).format : 'yyyy-MM-dd';
    return (v: number) => `${axis.prefix ?? ''}${dateLabel(v, axis.dateFormat, auto)}${axis.suffix ?? ''}`;
  }
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const nf = axis.numberFormat ?? 'decimal';
  const sep = axis.thousands === 'comma' ? ',' : axis.thousands === 'space' ? '\u2009' : axis.thousands === 'period' ? '.' : '';
  const pre = axis.prefix ?? '';
  const suf = axis.suffix ?? '';
  const base = logBase(axis);
  return (v0: number) => {
    let v = v0;
    let out: string;
    if (nf === 'power10') {
      const e = Math.log10(Math.abs(v));
      out = v === 0 ? '0' : Number.isInteger(+e.toFixed(9)) ? `${v < 0 ? '-' : ''}10^${Math.round(e)}` : (v / Math.pow(10, Math.floor(e))).toFixed(axis.decimals ?? 1) + `×10^${Math.floor(e)}`;
    } else if (nf === 'scientific') {
      out = v === 0 ? '0' : v.toExponential(axis.decimals ?? 1).replace('e+', 'E').replace('e-', 'E-');
    } else {
      if (nf === 'antilog' && !log) v = Math.pow(base, v);
      if (log || nf === 'antilog') {
        if (axis.decimals !== null) out = v.toFixed(axis.decimals);
        else out = v >= 0.0001 && v < 1e7 ? String(+v.toPrecision(6)) : v.toExponential(0).replace('e+', 'E');
      } else out = tickLabel(v, step, axis.decimals);
      if (sep && /^-?\d+/.test(out)) {
        const [i, d] = out.split('.');
        out = (i.startsWith('-') ? '-' + group(i.slice(1), sep) : group(i, sep)) + (d !== undefined ? (sep === '.' ? ',' : '.') + d : '');
      }
    }
    return pre + out + suf;
  };
}

/** A tick label, drawing "10^3" as 10 with a superscript. */
export function TickText({ text, ...props }: { text: string } & React.SVGProps<SVGTextElement>) {
  const k = text.indexOf('^');
  if (k < 0) return <text {...props}>{text}</text>;
  const fs = Number(props.fontSize ?? 12);
  return (
    <text {...props}>
      {text.slice(0, k)}
      <tspan dy={-fs * 0.4} fontSize={fs * 0.72}>
        {text.slice(k + 1)}
      </tspan>
    </text>
  );
}

/** Rough width of a tick label, for margins. */
export function labelWidth(text: string, size: number): number {
  const k = text.indexOf('^');
  if (k < 0) return text.length * size * 0.56;
  return k * size * 0.56 + (text.length - k - 1) * size * 0.42;
}

export interface FrameStyle {
  color: string;
  width: number;
  offset: number; // px the axes are pulled away from the data area
  showX: boolean;
  showY: boolean;
  box: boolean;
  mirrored: boolean;
}

export function frameStyle(g: Graph): FrameStyle {
  const none = g.frame === 'none';
  return {
    color: g.axisColor ?? '#222222',
    width: g.axisWidth ?? 1.2,
    offset: g.frame === 'offset' ? 8 : 0,
    showX: !none && g.hideAxes !== 'x' && g.x.direction !== 'none',
    showY: !none && g.hideAxes !== 'y' && g.y.direction !== 'none',
    box: g.frame === 'box' || g.frame === 'mirrored',
    mirrored: g.frame === 'mirrored',
  };
}

/** Where a tick sits relative to its axis line: [from, to], outward negative. */
export function tickSpan(a: Axis): [number, number] | null {
  const L = tickLen(a);
  switch (a.tickDirection) {
    case 'none':
      return null;
    case 'in':
      return [0, L];
    case 'cross':
      return [-L, L];
    default:
      return [-L, 0];
  }
}

const fontStyle = (bold?: boolean, italic?: boolean) => ({ fontWeight: bold === false ? 'normal' : 'bold', fontStyle: italic ? 'italic' : 'normal' }) as const;

/** Which axis of the graph this is, for typing its title on the graph. */
export function axisKey(g: Graph, a: Axis): string {
  return a === g.y ? 'y' : a === g.x ? 'x' : a === g.y2 ? 'y2' : 'y';
}

export function titleFont(a: Axis) {
  return fontStyle(a.titleBold, a.titleItalic);
}

export function graphTitleFont(g: Graph) {
  return fontStyle(g.titleBold, g.titleItalic);
}

/** Plot background and grid lines, drawn under the data. */
export function Grid({ g, W, H, x, y }: { g: Graph; W: number; H: number; x?: { ticks: number[]; minors: number[]; p: (v: number) => number }; y: { ticks: number[]; minors: number[]; p: (v: number) => number } }) {
  const major = g.majorGrid ?? (g.gridY ? 'y' : 'none');
  const minor = g.minorGrid ?? 'none';
  const color = g.gridColor ?? '#d9dde3';
  const w = g.gridWidth ?? 1;
  const dash = dashArray(g.gridPattern, w);
  const out: ReactNode[] = [];
  if (g.plotBg && g.plotBg !== '#ffffff') out.push(<rect key="bg" x={0} y={0} width={W} height={H} fill={g.plotBg} />);
  // 0.31: a frosted panel behind the data, for slides. It is a plain rounded rectangle with a soft
  // edge, so it survives being exported as vector and printed.
  const gl = g.glass;
  if (gl?.on) {
    out.push(
      <g key="glass" className="glass-panel">
        {gl.shadow && (
          <defs>
            <filter id={`glass-${g.id}`} x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="3" stdDeviation="6" floodColor="#000" floodOpacity="0.28" />
            </filter>
          </defs>
        )}
        <rect
          x={0}
          y={0}
          width={W}
          height={H}
          rx={gl.radius}
          ry={gl.radius}
          fill={gl.tint}
          fillOpacity={gl.opacity}
          stroke={gl.border}
          strokeWidth={1}
          filter={gl.shadow ? `url(#glass-${g.id})` : undefined}
        />
      </g>,
    );
  }
  const lines = (kind: 'x' | 'y', vals: number[], p: (v: number) => number, ww: number, key: string) =>
    vals.forEach((v, i) => {
      const c = p(v);
      if (!Number.isFinite(c)) return;
      out.push(kind === 'y' ? <line key={`${key}${i}`} x1={0} x2={W} y1={c} y2={c} stroke={color} strokeWidth={ww} strokeDasharray={dash} /> : <line key={`${key}${i}`} x1={c} x2={c} y1={0} y2={H} stroke={color} strokeWidth={ww} strokeDasharray={dash} />);
    });
  if (minor === 'y' || minor === 'xy') lines('y', y.minors, y.p, w * 0.5, 'my');
  if (x && (minor === 'x' || minor === 'xy')) lines('x', x.minors, x.p, w * 0.5, 'mx');
  if (major === 'y' || major === 'xy') lines('y', y.ticks, y.p, w, 'gy');
  if (x && (major === 'x' || major === 'xy')) lines('x', x.ticks, x.p, w, 'gx');
  return <g className="grid">{out}</g>;
}

/** The left Y axis: line, ticks, labels, extra ticks and the title. */
export function YAxis({ g, axis, H, W, sc, fmt, ml, onAxis }: { g: Graph; axis: Axis; H: number; W: number; sc: AxisScale; fmt: (v: number) => string; ml: number; onAxis?: () => void }) {
  const fsx = frameStyle(g);
  const span = tickSpan(axis);
  const p = (v: number) => sc.s(v) as number;
  const x0 = -fsx.offset;
  const fs = axis.fontSize;
  const L = tickLen(axis);
  const showNums = axis.numbering !== 'none';
  return (
    <g onDoubleClick={onAxis} style={onAxis ? { cursor: 'pointer' } : undefined} className="y-axis">
      <rect x={-ml + 8} y={0} width={ml - 8} height={H} fill="transparent" />
      {onAxis && <AxisHandle g={g} x={x0} y={0} dir="v" length={H} />}
      {fsx.showY && <line x1={x0} x2={x0} y1={0} y2={H} stroke={fsx.color} strokeWidth={fsx.width} />}
      {fsx.showY && sc.gapPx && <GapMark at={sc.gapPx} x={x0} vertical color={fsx.color} width={fsx.width} />}
      {fsx.showY &&
        span &&
        sc.ticks.map((t, k) => <line key={`t${k}`} x1={x0 + span[0]} x2={x0 + span[1]} y1={p(t)} y2={p(t)} stroke={fsx.color} strokeWidth={fsx.width} />)}
      {fsx.showY &&
        span &&
        sc.minors.map((t, k) => <line key={`m${k}`} x1={x0 + span[0] / 2} x2={x0 + span[1] / 2} y1={p(t)} y2={p(t)} stroke={fsx.color} strokeWidth={fsx.width * 0.8} />)}
      {fsx.mirrored &&
        span &&
        sc.ticks.map((t, k) => <line key={`r${k}`} x1={W - span[0]} x2={W - span[1]} y1={p(t)} y2={p(t)} stroke={fsx.color} strokeWidth={fsx.width} />)}
      {showNums &&
        fsx.showY &&
        sc.ticks.map((t, k) => (
          <TickText key={`l${k}`} text={fmt(t)} x={x0 - L - 4} y={p(t) + fs * 0.35} textAnchor="end" fontSize={fs} fontWeight={axis.numberBold ? 'bold' : 'normal'} />
        ))}
      {(axis.extraTicks ?? []).map((et, k) => {
        const c = p(et.at);
        if (!Number.isFinite(c) || c < -1 || c > H + 1) return null;
        return (
          <g key={`x${k}`}>
            {et.line && <line x1={0} x2={W} y1={c} y2={c} stroke={fsx.color} strokeWidth={fsx.width * 0.8} strokeDasharray="4 3" />}
            {et.tick && <line x1={x0 - L} x2={x0} y1={c} y2={c} stroke={fsx.color} strokeWidth={fsx.width} />}
            {et.text && (
              <text x={W + 4} y={c + fs * 0.35} fontSize={fs}>
                {et.text}
              </text>
            )}
          </g>
        );
      })}
      {axis.title && (
        <text className="gs-edit" data-edit={axisKey(g, axis)} transform={`translate(${-ml + 14 + axis.titleSize * 0.8},${H / 2}) rotate(-90)`} textAnchor="middle" fontSize={axis.titleSize} {...titleFont(axis)}>
          {axis.title}
        </text>
      )}
    </g>
  );
}

/** The right Y axis, for data sets plotted on it. */
export function RightYAxis({ g, axis, H, W, sc, fmt, mr, onAxis }: { g: Graph; axis: Axis; H: number; W: number; sc: AxisScale; fmt: (v: number) => string; mr: number; onAxis?: () => void }) {
  const fsx = frameStyle(g);
  const span = tickSpan(axis);
  const p = (v: number) => sc.s(v) as number;
  const x0 = W + fsx.offset;
  const fs = axis.fontSize;
  const L = tickLen(axis);
  const show = axis.direction !== 'none' && g.frame !== 'none';
  return (
    <g onDoubleClick={onAxis} style={onAxis ? { cursor: 'pointer' } : undefined} className="y2-axis">
      <rect x={W + 2} y={0} width={mr - 8} height={H} fill="transparent" />
      {show && <line x1={x0} x2={x0} y1={0} y2={H} stroke={fsx.color} strokeWidth={fsx.width} />}
      {show && span && sc.ticks.map((t, k) => <line key={`t${k}`} x1={x0 - span[0]} x2={x0 - span[1]} y1={p(t)} y2={p(t)} stroke={fsx.color} strokeWidth={fsx.width} />)}
      {show && span && sc.minors.map((t, k) => <line key={`m${k}`} x1={x0 - span[0] / 2} x2={x0 - span[1] / 2} y1={p(t)} y2={p(t)} stroke={fsx.color} strokeWidth={fsx.width * 0.8} />)}
      {show &&
        axis.numbering !== 'none' &&
        sc.ticks.map((t, k) => <TickText key={`l${k}`} text={fmt(t)} x={x0 + L + 4} y={p(t) + fs * 0.35} textAnchor="start" fontSize={fs} fontWeight={axis.numberBold ? 'bold' : 'normal'} />)}
      {axis.title && (
        <text className="gs-edit" data-edit={axisKey(g, axis)} transform={`translate(${W + mr - 14 - axis.titleSize * 0.8},${H / 2}) rotate(90)`} textAnchor="middle" fontSize={axis.titleSize} {...titleFont(axis)}>
          {axis.title}
        </text>
      )}
    </g>
  );
}

/** Width the left margin needs for a Y axis. */
export function yAxisMargin(axis: Axis, labels: string[], g: Graph): number {
  const showNums = axis.numbering !== 'none';
  const lw = showNums ? Math.max(...labels.map((t) => labelWidth(t, axis.fontSize)), 10) : 0;
  return 14 + (axis.title ? axis.titleSize * 1.4 : 0) + lw + tickLen(axis) + 6 + frameStyle(g).offset;
}

/** A numeric X axis (XY graphs). */
export function XAxisNumeric({ g, axis, H, W, sc, fmt, onAxis }: { g: Graph; axis: Axis; H: number; W: number; sc: AxisScale; fmt: (v: number) => string; onAxis?: () => void }) {
  const fsx = frameStyle(g);
  const span = tickSpan(axis);
  const p = (v: number) => sc.s(v) as number;
  const y0 = H + fsx.offset;
  const fs = axis.fontSize;
  const L = tickLen(axis);
  const showNums = axis.numbering !== 'none';
  const angle = axis.labelAngle;
  return (
    <g onDoubleClick={onAxis} style={onAxis ? { cursor: 'pointer' } : undefined} className="x-axis">
      <rect x={0} y={H + 2} width={W} height={xLabelBand(axis, sc.ticks.map(fmt)) + (axis.title ? axis.titleSize * 1.8 : 0)} fill="transparent" />
      {fsx.showX && <line x1={0} x2={W} y1={y0} y2={y0} stroke={fsx.color} strokeWidth={fsx.width} />}
      {fsx.showX && sc.gapPx && <GapMark at={sc.gapPx} x={y0} vertical={false} color={fsx.color} width={fsx.width} />}
      {onAxis && <AxisHandle g={g} x={W} y={y0} dir="h" length={W} />}
      {fsx.showX && span && sc.ticks.map((t, k) => <line key={`t${k}`} x1={p(t)} x2={p(t)} y1={y0 - span[0]} y2={y0 - span[1]} stroke={fsx.color} strokeWidth={fsx.width} />)}
      {fsx.showX && span && sc.minors.map((t, k) => <line key={`m${k}`} x1={p(t)} x2={p(t)} y1={y0 - span[0] / 2} y2={y0 - span[1] / 2} stroke={fsx.color} strokeWidth={fsx.width * 0.8} />)}
      {fsx.mirrored && span && sc.ticks.map((t, k) => <line key={`r${k}`} x1={p(t)} x2={p(t)} y1={span[0]} y2={span[1]} stroke={fsx.color} strokeWidth={fsx.width} />)}
      {showNums &&
        fsx.showX &&
        sc.ticks.map((t, k) =>
          angle === 0 ? (
            <TickText key={`l${k}`} text={fmt(t)} x={p(t)} y={y0 + L + 4 + fs} textAnchor="middle" fontSize={fs} fontWeight={axis.numberBold ? 'bold' : 'normal'} />
          ) : (
            <TickText key={`l${k}`} text={fmt(t)} transform={`translate(${p(t) + fs * 0.3},${y0 + L + 6}) rotate(${-angle})`} textAnchor="end" fontSize={fs} fontWeight={axis.numberBold ? 'bold' : 'normal'} />
          ),
        )}
      {(axis.extraTicks ?? []).map((et, k) => {
        const c = p(et.at);
        if (!Number.isFinite(c) || c < -1 || c > W + 1) return null;
        return (
          <g key={`x${k}`}>
            {et.line && <line x1={c} x2={c} y1={0} y2={H} stroke={fsx.color} strokeWidth={fsx.width * 0.8} strokeDasharray="4 3" />}
            {et.tick && <line x1={c} x2={c} y1={y0} y2={y0 + L} stroke={fsx.color} strokeWidth={fsx.width} />}
            {et.text && (
              <text x={c} y={-4} textAnchor="middle" fontSize={fs}>
                {et.text}
              </text>
            )}
          </g>
        );
      })}
      {axis.title && (
        <text className="gs-edit" data-edit={axisKey(g, axis)} x={W / 2} y={H + xLabelBand(axis, sc.ticks.map(fmt)) + fsx.offset + axis.titleSize * 1.1} textAnchor="middle" fontSize={axis.titleSize} {...titleFont(axis)}>
          {axis.title}
        </text>
      )}
    </g>
  );
}

/** Height of the tick and label band under the X axis. */
export function xLabelBand(axis: Axis, labels: string[]): number {
  const fs = axis.fontSize;
  const L = tickLen(axis) + 8;
  if (axis.numbering === 'none') return L;
  const longest = Math.max(...labels.map((t) => labelWidth(t, fs)), 10);
  if (axis.labelAngle === 0) return L + fs * 1.5;
  if (axis.labelAngle === 45) return L + longest * 0.72 + fs;
  return L + longest + fs * 0.5;
}

/** Frame around the plot (plain or mirrored). */
export function Frame({ g, W, H }: { g: Graph; W: number; H: number }) {
  const f = frameStyle(g);
  if (!f.box) return null;
  return <rect x={0} y={0} width={W} height={H} fill="none" stroke={f.color} strokeWidth={f.width} />;
}


/**
 * A handle at the far end of an axis, shown in the editor: drag it to stretch or shrink the axis
 * (the plot height for a Y axis, the plot width for an X axis).
 */
export function AxisHandle({ g, x, y, dir, length }: { g: Graph; x: number; y: number; dir: 'v' | 'h'; length: number }) {
  const [d, setD] = useState(0);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const k = (e.currentTarget as SVGElement).ownerSVGElement?.getScreenCTM()?.a || 1;
    const start = dir === 'v' ? e.clientY : e.clientX;
    let last = 0;
    const move = (ev: PointerEvent) => {
      const raw = ((dir === 'v' ? ev.clientY : ev.clientX) - start) / k;
      // Up stretches a Y axis, right stretches an X axis.
      last = Math.round(dir === 'v' ? Math.max(-(length - 60), Math.min(600, -raw)) : Math.max(-(length - 60), Math.min(900, raw)));
      setD(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setD(0);
      if (!last) return;
      edit(dir === 'v' ? 'Stretch Y axis' : 'Stretch X axis', (p) => {
        const gg = p.graphs[g.id];
        if (dir === 'v') gg.plotHeight = Math.round(Math.max(60, gg.plotHeight + last));
        else if (gg.plotWidth) gg.plotWidth = Math.round(Math.max(60, gg.plotWidth + last));
        else gg.columnWidth = Math.round(Math.max(10, gg.columnWidth + last / Math.max(1, gg.dataSetIds.length)));
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const hx = dir === 'h' ? x + d : x;
  const hy = dir === 'v' ? y - d : y;
  return (
    <g className={`axis-handle${d ? ' dragging' : ''}`} onPointerDown={onDown} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {d !== 0 && (dir === 'v' ? <line x1={x} x2={x} y1={y} y2={hy} stroke="#2d6cdf" strokeDasharray="3 3" /> : <line x1={x} x2={hx} y1={y} y2={y} stroke="#2d6cdf" strokeDasharray="3 3" />)}
      <rect x={hx - 5} y={hy - 5} width={10} height={10} fill="#fff" stroke="#2d6cdf" strokeWidth={1.5} style={{ cursor: dir === 'v' ? 'ns-resize' : 'ew-resize' }}>
        <title>Drag to stretch or shrink this axis</title>
      </rect>
      {d !== 0 && (
        <text x={hx + 10} y={hy - 8} fontSize={10} fill="#2d6cdf">
          {Math.round(length + d)} px
        </text>
      )}
    </g>
  );
}
