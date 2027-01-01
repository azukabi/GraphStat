// Small controls used by the graph format dialogs: colour palette, symbol
// shapes, line thickness and pattern, fill patterns and section headings.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FillPattern, LinePattern, SymbolShape } from '../../model/types';
import { symbolPathFor, PATTERNS } from '../../graph/parts';
import { dashArray } from '../../graph/axes';

/** A colour grid of our own: greys, then hues at four lightness levels. */
const HUES = [0, 25, 45, 60, 95, 150, 180, 205, 230, 265, 290, 325];
export const PALETTE: string[] = [
  '#000000', '#262626', '#404040', '#595959', '#737373', '#8c8c8c', '#a6a6a6', '#bfbfbf', '#d9d9d9', '#ececec', '#f5f5f5', '#ffffff',
  ...[30, 45, 62, 80].flatMap((l) => HUES.map((h) => hsl(h, l === 80 ? 70 : 75, l))),
];

function hsl(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  return { open, setOpen, ref };
}

/** Split "#rrggbb" or "#rrggbbaa" into the colour and its transparency in percent (0 = opaque). */
export function splitAlpha(v: string): { hex: string; transparency: number } {
  const hex = v.slice(0, 7);
  if (/^#[0-9a-f]{8}$/i.test(v)) return { hex, transparency: Math.round((1 - parseInt(v.slice(7, 9), 16) / 255) * 100) };
  return { hex, transparency: 0 };
}

export function withAlpha(hex: string, transparency: number): string {
  const t = Math.max(0, Math.min(100, transparency));
  if (t === 0) return hex.slice(0, 7);
  return (
    hex.slice(0, 7) +
    Math.round((1 - t / 100) * 255)
      .toString(16)
      .padStart(2, '0')
  );
}

export function ColorPick({ value, onChange, disabled, label }: { value: string; onChange: (v: string) => void; disabled?: boolean; label?: string }) {
  const { open, setOpen, ref } = usePopover();
  const { hex, transparency } = splitAlpha(value);
  return (
    <span className="pop-wrap" ref={ref}>
      <button type="button" className="color-btn" disabled={disabled} onClick={() => setOpen(!open)} aria-label={label ?? 'Color'} title={transparency ? `${hex}, ${transparency}% transparent` : hex}>
        <span className="color-sw checker">
          <span style={{ background: value }} />
        </span>
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="pop color-pop" role="dialog">
          <div className="color-grid">
            {PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                className={`cg ${c.toLowerCase() === hex.toLowerCase() ? 'on' : ''}`}
                style={{ background: c }}
                title={c}
                onClick={() => {
                  onChange(withAlpha(c, transparency));
                  setOpen(false);
                }}
              />
            ))}
          </div>
          <label className="more-colors">
            More colors…
            <input type="color" value={hex} onChange={(e) => onChange(withAlpha(e.target.value, transparency))} />
          </label>
          <label className="transparency">
            <span>Transparency</span>
            <input type="range" min={0} max={100} step={5} value={transparency} aria-label="Transparency" onChange={(e) => onChange(withAlpha(hex, Number(e.target.value)))} />
            <span className="num">{transparency}%</span>
          </label>
        </div>
      )}
    </span>
  );
}

export const SHAPES: SymbolShape[] = ['circle', 'square', 'triangle', 'triangleDown', 'diamond', 'cross', 'plus'];

export function ShapePick({ value, onChange, color = '#222', disabled }: { value: SymbolShape; onChange: (s: SymbolShape) => void; color?: string; disabled?: boolean }) {
  const { open, setOpen, ref } = usePopover();
  const glyph = (s: SymbolShape) => (
    <svg width="18" height="18">
      <path d={symbolPathFor(s, 9, 9, 11)} fill={s === 'cross' || s === 'plus' ? 'none' : color} stroke={color} strokeWidth={1.4} />
    </svg>
  );
  return (
    <span className="pop-wrap" ref={ref}>
      <button type="button" className="color-btn" disabled={disabled} onClick={() => setOpen(!open)} aria-label="Shape" title={value}>
        {glyph(value)}
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="pop shape-pop">
          {SHAPES.map((s) => (
            <button
              key={s}
              type="button"
              className={`shape ${value === s ? 'on' : ''}`}
              title={s}
              onClick={() => {
                onChange(s);
                setOpen(false);
              }}
            >
              {glyph(s)}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

export const THICKNESSES = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8];
const ptLabel = (v: number) => (v === 0.25 ? '1/4 pt' : v === 0.5 ? '1/2 pt' : `${v} pt`);

/** Line thickness in points (the model stores px, 1 pt ≈ 1.33 px at 96 dpi; we keep the number as is). */
export function ThickSelect({ value, onChange, disabled, auto }: { value: number; onChange: (v: number) => void; disabled?: boolean; auto?: number }) {
  const opts = THICKNESSES.includes(value) ? THICKNESSES : [...THICKNESSES, value].sort((a, b) => a - b);
  return (
    <select className="inp sm" value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))}>
      {opts.map((t) => (
        <option key={t} value={t}>
          {auto === t ? `Auto (${ptLabel(t)})` : ptLabel(t)}
        </option>
      ))}
    </select>
  );
}

export const LINE_PATTERNS: { id: LinePattern; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'dash', label: 'Dashed' },
  { id: 'longDash', label: 'Long dash' },
  { id: 'dot', label: 'Dotted' },
  { id: 'dashDot', label: 'Dash dot' },
];

export function PatternSelect({ value, onChange, disabled }: { value: LinePattern; onChange: (v: LinePattern) => void; disabled?: boolean }) {
  const { open, setOpen, ref } = usePopover();
  const line = (p: LinePattern) => (
    <svg width="54" height="10">
      <line x1={2} x2={52} y1={5} y2={5} stroke="#222" strokeWidth={1.5} strokeDasharray={dashArray(p, 1.5)} />
    </svg>
  );
  return (
    <span className="pop-wrap" ref={ref}>
      <button type="button" className="color-btn" disabled={disabled} onClick={() => setOpen(!open)} aria-label="Pattern" title={value}>
        {line(value)}
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="pop list-pop">
          {LINE_PATTERNS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`li ${value === p.id ? 'on' : ''}`}
              title={p.label}
              onClick={() => {
                onChange(p.id);
                setOpen(false);
              }}
            >
              {line(p.id)}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

export function FillPatternSelect({ value, onChange, disabled }: { value: FillPattern; onChange: (v: FillPattern) => void; disabled?: boolean }) {
  return (
    <select className="inp sm" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as FillPattern)}>
      {PATTERNS.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label}
        </option>
      ))}
    </select>
  );
}

/** A section heading like "Show symbols": optional checkbox, then a rule. */
export function Section({ title, checked, onCheck, children, off }: { title: string; checked?: boolean; onCheck?: (v: boolean) => void; children?: ReactNode; off?: boolean }) {
  const dim = off || checked === false;
  return (
    <div className="psec">
      <div className="psec-head">
        {onCheck ? (
          <label className="check-row bold">
            <input type="checkbox" checked={!!checked} onChange={(e) => onCheck(e.target.checked)} /> {title}
          </label>
        ) : (
          <span className="bold">{title}</span>
        )}
        <span className="rule" />
      </div>
      {children && <div className={`psec-body ${dim ? 'dim' : ''}`}>{children}</div>}
    </div>
  );
}

/** A label and control pair in the compact three-column format grid. */
export function P({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <>
      <span className="pl">{label}</span>
      <span className={`pc ${wide ? 'wide' : ''}`}>{children}</span>
    </>
  );
}

export function Sel<T extends string | number>({ value, onChange, options, disabled, className = 'inp sm' }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; disabled?: boolean }[]; disabled?: boolean; className?: string }) {
  return (
    <select
      className={className}
      value={String(value)}
      disabled={disabled}
      onChange={(e) => {
        const o = options.find((x) => String(x.id) === e.target.value);
        if (o) onChange(o.id);
      }}
    >
      {options.map((o) => (
        <option key={String(o.id)} value={String(o.id)} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
