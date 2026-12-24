import { useEffect, useRef, useState, type ReactNode } from 'react';
import { QUICK_OPS } from '../model/quickTransform';
import { edit, sheetKind, useStore } from '../model/store';
import { runCommand } from '../actions';
import { recentAnalyses } from '../model/analyses';
import { DRAW_PRESETS, SPECIAL_CHARS } from '../model/drawPresets';
import { DrawingShape } from '../graph/drawings';
import type { Drawing } from '../model/types';
import { EngineStatus, OBJECT_COLORS, schemeItems, type MenuItem } from './Views';

// ---------------- icons: our own simple drawings, 24 x 24 ----------------
const B = '#2b5797'; // blue
const G = '#2e8b57'; // green
const R = '#c0392b'; // red
const O = '#d68910'; // orange
const K = '#333';
const st = (c = K, w = 1.7) => ({ fill: 'none', stroke: c, strokeWidth: w, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const });

const ICONS: Record<string, ReactNode> = {
  logo: (
    <>
      <path d="M3 20h18" {...st(K, 1.5)} />
      <rect x="5" y="11" width="3.5" height="9" fill={B} />
      <rect x="10.2" y="6" width="3.5" height="14" fill={G} />
      <rect x="15.4" y="13" width="3.5" height="7" fill={O} />
      <path d="M4 9l5-4 5 3 6-5" {...st(R, 1.6)} />
    </>
  ),
  new: (
    <>
      <path d="M6 3h8l4 4v14H6z" {...st()} />
      <path d="M14 3v4h4" {...st()} />
    </>
  ),
  open: <path d="M3 7h6l2 2h10v10H3z M3 11h18" {...st(O)} />,
  save: (
    <>
      <path d="M4 4h13l3 3v13H4z" {...st(B)} />
      <path d="M8 4v5h8V4 M8 20v-6h8v6" {...st(B)} />
    </>
  ),
  saveAs: (
    <>
      <path d="M4 4h13l3 3v13H4z" {...st(B)} />
      <path d="M8 4v5h8V4" {...st(B)} />
      <path d="M11 17l6-6 2 2-6 6h-2z" {...st(O)} />
    </>
  ),
  import: (
    <>
      <path d="M5 3h9l4 4v14H5z" {...st()} />
      <path d="M11.5 9v8 M8 14l3.5 3.5L15 14" {...st(G)} />
    </>
  ),
  rename: (
    <>
      <path d="M4 20l1-4L16 5l3 3L8 19z" {...st(O)} />
      <path d="M3 21h18" {...st(K, 1.3)} />
    </>
  ),
  trash: <path d="M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13 M10 11v6 M14 11v6" {...st(R)} />,
  plus: <path d="M12 4v16 M4 12h16" {...st(G, 2.4)} />,
  duplicate: (
    <>
      <rect x="4" y="4" width="11" height="11" {...st()} />
      <rect x="9" y="9" width="11" height="11" {...st(G)} fill="#fff" />
      <path d="M14.5 12v5 M12 14.5h5" {...st(G)} />
    </>
  ),
  undo: <path d="M9 7L4 11l5 4 M4 11h10a6 6 0 010 12" transform="translate(0,-3)" {...st()} />,
  redo: <path d="M15 7l5 4-5 4 M20 11H10a6 6 0 000 12" transform="translate(0,-3)" {...st()} />,
  cut: (
    <>
      <circle cx="7" cy="17" r="3" {...st()} />
      <circle cx="17" cy="17" r="3" {...st()} />
      <path d="M9 15L17 4 M15 15L7 4" {...st()} />
    </>
  ),
  copy: (
    <>
      <rect x="4" y="3" width="11" height="13" {...st(B)} />
      <rect x="9" y="8" width="11" height="13" {...st(B)} fill="#fff" />
    </>
  ),
  paste: (
    <>
      <rect x="5" y="5" width="14" height="16" {...st(O)} />
      <rect x="9" y="3" width="6" height="4" {...st(K)} fill="#fff" />
      <path d="M9 12h6 M9 16h6" {...st(K, 1.3)} />
    </>
  ),
  ruler: (
    <>
      <rect x="3" y="8" width="18" height="8" {...st()} />
      <path d="M6 8v3 M9 8v2 M12 8v3 M15 8v2 M18 8v3" {...st(O, 1.1)} />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="16" height="16" {...st()} />
      <path d="M9.3 4v16 M14.7 4v16 M4 9.3h16 M4 14.7h16" {...st(G, 0.9)} />
      <circle cx="14.7" cy="9.3" r="2" fill={O} />
    </>
  ),
  picture: (
    <>
      <rect x="3" y="5" width="18" height="14" {...st()} />
      <circle cx="8.5" cy="10" r="1.8" fill={O} />
      <path d="M4 18l5-5 3 3 3-4 5 6" {...st(G)} />
    </>
  ),
  analyze: (
    <>
      <path d="M4 4v16h16" {...st()} />
      <path d="M7 16l3-5 3 3 5-8" {...st(B)} />
      <circle cx="18" cy="6" r="1.5" fill={R} />
    </>
  ),
  params: (
    <>
      <rect x="3" y="4" width="18" height="16" {...st()} />
      <path d="M6 9h4 M6 14h4 M13 9h5 M13 14h5" {...st(B)} />
    </>
  ),
  exclude: (
    <>
      <rect x="4" y="4" width="16" height="16" {...st()} />
      <text x="12" y="16.5" fontSize="11" textAnchor="middle" fill={R} fontWeight="bold" fontFamily="Arial">
        *
      </text>
    </>
  ),
  graphType: (
    <>
      <rect x="4" y="12" width="4" height="8" fill={B} />
      <rect x="10" y="6" width="4" height="14" fill={G} />
      <circle cx="18" cy="9" r="3" fill={O} />
    </>
  ),
  formatGraph: (
    <>
      <path d="M4 4v16h16" {...st()} />
      <rect x="7" y="11" width="3" height="7" fill={B} />
      <rect x="12" y="7" width="3" height="11" fill={B} />
      <path d="M17 3l4 4-6 6h-4V9z" {...st(O)} fill="#fff" />
    </>
  ),
  axes: (
    <>
      <path d="M5 3v16h16" {...st()} />
      <path d="M2 7h3 M2 11h3 M2 15h3 M9 19v3 M13 19v3 M17 19v3" {...st(K, 1.3)} />
      <path d="M15 4l5 5" {...st(R)} />
    </>
  ),
  colors: (
    <>
      <circle cx="9" cy="9" r="5" fill={R} opacity=".85" />
      <circle cx="15" cy="9" r="5" fill={G} opacity=".85" />
      <circle cx="12" cy="15" r="5" fill={B} opacity=".85" />
    </>
  ),
  magic: (
    <>
      <path d="M4 20L15 9" {...st(K, 2.2)} />
      <path d="M17 3v4 M15 5h4 M20 9v3 M18.5 10.5h3 M11 3v2 M10 4h2" {...st(O, 1.5)} />
    </>
  ),
  resize: <path d="M4 10V4h6 M20 14v6h-6 M4 4l7 7 M20 20l-7-7" {...st(B)} />,
  reverse: <path d="M7 4v16 M4 7l3-3 3 3 M17 20V4 M14 17l3 3 3-3" {...st(B)} />,
  legend: (
    <>
      <rect x="3" y="5" width="5" height="4" fill={B} />
      <rect x="3" y="11" width="5" height="4" fill={R} />
      <rect x="3" y="17" width="5" height="4" fill={G} />
      <path d="M11 7h10 M11 13h8 M11 19h9" {...st(K, 1.6)} />
    </>
  ),
  stars: (
    <>
      <path d="M5 20v-6 M11 20V9 M17 20v-8" {...st(B, 3)} />
      <path d="M5 6v-2h12v2" {...st()} />
      <text x="11" y="5" fontSize="6" textAnchor="middle" fill={R} fontFamily="Arial">
        **
      </text>
    </>
  ),
  align: (
    <>
      <path d="M4 3v18" {...st(R)} />
      <rect x="6" y="5" width="12" height="5" fill={B} />
      <rect x="6" y="14" width="8" height="5" fill={G} />
    </>
  ),
  order: (
    <>
      <rect x="3" y="3" width="11" height="11" fill={B} />
      <rect x="10" y="10" width="11" height="11" {...st(K)} fill="#fff" />
    </>
  ),
  select: <path d="M5 3l12 9-5.5 1 3 6-2.4 1.2-3-6L5 18z" {...st(K, 1.4)} fill="#fff" />,
  lasso: <g {...st(K, 1.4)}><rect x="3" y="4" width="15" height="12" fill="none" strokeDasharray="2.5 2" /><path d="M13 11l7 5-3 .6 1.6 3-1.4.7-1.6-3-2.6 2z" fill="#fff" /></g>,
  layout: <g {...st(K, 1.4)}><rect x="3.5" y="3.5" width="17" height="17" rx="1" fill="none" /><rect x="6" y="6" width="5" height="5" fill={K} /><rect x="13" y="6" width="5" height="5" fill={K} /><rect x="6" y="13" width="12" height="5" fill={K} /></g>,
  shapes: (
    <>
      <path d="M3 12h9 M8 8l4 4-4 4" {...st(R, 1.8)} />
      <rect x="14" y="4" width="7" height="6" {...st(B)} />
      <circle cx="17.5" cy="17" r="3.5" {...st(G)} />
    </>
  ),
  text: (
    <text x="12" y="19" fontSize="18" textAnchor="middle" fill={K} fontFamily="Times New Roman, serif" fontWeight="bold">
      T
    </text>
  ),
  textBox: (
    <>
      <rect x="3" y="3" width="18" height="18" {...st(K, 1.3)} />
      <text x="12" y="18" fontSize="15" textAnchor="middle" fill={K} fontFamily="Times New Roman, serif" fontWeight="bold">
        T
      </text>
    </>
  ),
  symbols: (
    <text x="12" y="18" fontSize="15" textAnchor="middle" fill={B} fontFamily="Times New Roman, serif">
      √α
    </text>
  ),
  greek: (
    <text x="12" y="18" fontSize="17" textAnchor="middle" fill={K} fontFamily="Times New Roman, serif" fontStyle="italic">
      α
    </text>
  ),
  results: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" fill={B} />
      <path d="M7 8h10 M7 12h10 M7 16h6" {...st('#fff', 1.6)} />
    </>
  ),
  info: (
    <>
      <circle cx="11" cy="12" r="8" {...st(B)} />
      <path d="M11 11v6 M11 7.5v.5" {...st(B, 2)} />
      <path d="M18 3v5 M15.5 5.5h5" {...st(G, 1.6)} />
    </>
  ),
  larger: (
    <text x="11" y="18" fontSize="16" textAnchor="middle" fill={K} fontFamily="Arial">
      A<tspan fontSize="9" dy="-7">▲</tspan>
    </text>
  ),
  smaller: (
    <text x="11" y="18" fontSize="13" textAnchor="middle" fill={K} fontFamily="Arial">
      A<tspan fontSize="8" dy="-5">▼</tspan>
    </text>
  ),
  superscript: (
    <text x="10" y="18" fontSize="14" textAnchor="middle" fill={K} fontFamily="Arial">
      x<tspan fontSize="8" dy="-7">2</tspan>
    </text>
  ),
  subscript: (
    <text x="10" y="16" fontSize="14" textAnchor="middle" fill={K} fontFamily="Arial">
      x<tspan fontSize="8" dy="4">2</tspan>
    </text>
  ),
  rotL: (
    <>
      <text x="13" y="18" fontSize="13" fill={K} fontFamily="Arial" transform="rotate(-90 13 13)">
        ab
      </text>
      <path d="M5 8a5 5 0 015-4" {...st(B, 1.4)} />
    </>
  ),
  rotR: (
    <>
      <text x="7" y="10" fontSize="13" fill={K} fontFamily="Arial" transform="rotate(90 11 11)">
        ab
      </text>
      <path d="M19 8a5 5 0 00-5-4" {...st(B, 1.4)} />
    </>
  ),
  fontColor: (
    <>
      <text x="12" y="16" fontSize="15" textAnchor="middle" fill={K} fontFamily="Arial">
        A
      </text>
      <rect x="4" y="18.5" width="16" height="3" fill={K} />
    </>
  ),
  alignText: <path d="M4 6h16 M4 10h10 M4 14h16 M4 18h10" {...st()} />,
  spacing: <path d="M10 6h10 M10 12h10 M10 18h10 M5 4v16 M3 6l2-2 2 2 M3 18l2 2 2-2" {...st()} />,
  export: (
    <>
      <path d="M4 3h9l4 4v6" {...st()} />
      <path d="M4 3v18h8" {...st()} />
      <text x="10" y="11" fontSize="5" fill={B} fontFamily="Arial" fontWeight="bold">
        tif
      </text>
      <path d="M13 18h8 M18 15l3 3-3 3" {...st(O, 1.8)} />
    </>
  ),
  print: (
    <>
      <rect x="6" y="3" width="12" height="6" {...st()} />
      <rect x="3" y="9" width="18" height="8" rx="1" {...st()} />
      <rect x="7" y="14" width="10" height="7" {...st()} fill="#fff" />
    </>
  ),
  transform: (
    <>
      <text x="2" y="11" fontSize="8" fontWeight="bold" fill={B}>log</text>
      <path d="M4 15h14 M14 12l4 3-4 3" {...st(G, 1.6)} />
      <rect x="3" y="18.5" width="4" height="2.5" fill={O} />
    </>
  ),
  inset: (
    <>
      <rect x="3" y="3" width="18" height="18" {...st()} />
      <path d="M5 18l4-6 3 3 4-7" {...st(B)} />
      <rect x="13" y="12.5" width="6.5" height="6.5" {...st(O, 1.3)} fill="#fff" />
    </>
  ),
  family: (
    <>
      <rect x="3" y="3" width="7" height="6" {...st(B)} />
      <rect x="14" y="10" width="7" height="6" {...st(G)} />
      <rect x="3" y="15" width="7" height="6" {...st(O)} />
      <path d="M6.5 9v6 M10 12h4" {...st()} />
    </>
  ),
};

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg className="rb-svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

// ---------------- buttons ----------------
/** Toolbar buttons leave the focus where it was, so Cut, Copy and Paste act on the selected cells or text. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

function Btn({ icon, title, cmd, onClick, disabled, on, label }: { icon: string; title: string; cmd?: string; onClick?: () => void; disabled?: boolean; on?: boolean; label?: string }) {
  return (
    <button className={`rb${on ? ' on' : ''}${label ? ' rb-wide' : ''}`} onMouseDown={keepFocus} title={title} aria-label={title} aria-pressed={on} disabled={disabled} onClick={onClick ?? (() => cmd && runCommand(cmd))}>
      <Icon name={icon} />
      {label && <span className="rb-label">{label}</span>}
    </button>
  );
}

/** A small button with a drop-down. With cmd, the icon runs it and only the arrow opens the menu. */
function Drop({ icon, title, items, disabled, cmd, children, label }: { icon: string; title: string; items?: MenuItem[] | (() => MenuItem[]); disabled?: boolean; cmd?: string; children?: (close: () => void) => ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const toggle = () => {
    // The ribbon scrolls sideways, which would clip a menu inside it; so the menu is placed on the window.
    const r = ref.current?.getBoundingClientRect();
    if (r) setAt({ top: r.bottom + 2, left: Math.max(4, Math.min(r.left, window.innerWidth - 300)) });
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  const list = open && items ? (typeof items === 'function' ? items() : items) : [];
  return (
    <div className="rb-drop" ref={ref}>
      <button className="rb rb-main" onMouseDown={keepFocus} title={title} aria-label={title} disabled={disabled} onClick={() => (cmd ? runCommand(cmd) : toggle())} aria-haspopup={cmd ? undefined : 'menu'} aria-expanded={cmd ? undefined : open}>
        <Icon name={icon} />
        {label && <span className="rb-label">{label}</span>}
      </button>
      <button className="rb rb-arrow" onMouseDown={keepFocus} title={title} aria-label={`${title} menu`} disabled={disabled} onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
        ▾
      </button>
      {open && (
        <div className="pop menu-pop rb-pop" role="menu" style={{ position: 'fixed', top: at.top, left: at.left, right: 'auto' }}>
          {children
            ? children(() => setOpen(false))
            : list.map((it, k) =>
                it.sep ? (
                  <div key={k} className="menu-sep" />
                ) : it.head ? (
                  <div key={k} className="menu-head">
                    {it.label}
                  </div>
                ) : (
                  <button
                    key={k}
                    role="menuitem"
                    className="mi"
                    onClick={() => {
                      setOpen(false);
                      if (it.cmd) runCommand(it.cmd);
                    }}
                  >
                    <span>{it.label}</span>
                    {it.swatches && (
                      <span className="swatches">
                        {it.swatches.slice(0, 6).map((c, i) => (
                          <span key={i} style={{ background: c }} />
                        ))}
                      </span>
                    )}
                  </button>
                ),
              )}
        </div>
      )}
    </div>
  );
}

function Group({ name, children, rows = 2 }: { name: string; children: ReactNode; rows?: 1 | 2 }) {
  return (
    <div className="rb-group">
      <div className="rb-name">{name}</div>
      <div className={`rb-body rows-${rows}`}>{children}</div>
    </div>
  );
}

// ---------------- the drawing palette (Draw ▾) ----------------
function presetIcon(id: string): Drawing {
  const p = DRAW_PRESETS[id];
  const base: Drawing = { id, kind: p.kind, x: 3, y: 4, x2: 21, y2: 20, color: '#222', width: 1.6, ...p.props };
  const lineLike = p.kind === 'line' || p.kind === 'bracket' || p.kind === 'elbow';
  if (p.square) Object.assign(base, { x: 4, y: 4, x2: 20, y2: 20 });
  if (lineLike && p.kind !== 'elbow') Object.assign(base, p.orient === 'v' ? { x: 12, y: 3, x2: 12, y2: 21 } : { x: 3, y: p.props?.side === -1 ? 16 : 9, x2: 21, y2: p.props?.side === -1 ? 16 : 9 });
  if (p.kind === 'bracket') base.tick = (p.props?.tick ?? 9) * 0.6;
  if (base.label) Object.assign(base, { labelSize: 7, y: base.y + 4, y2: (base.y2 ?? 0) + 4 });
  if (p.kind === 'arc') Object.assign(base, { y: 6, y2: 18 });
  if (base.heads) base.headSize = 5;
  if (base.radius) base.radius = 4;
  if (p.kind === 'elbow') Object.assign(base, { x: 3, y: 5, x2: 20, y2: 19 });
  return base;
}

const PALETTE: { title: string; ids: string[] }[] = [
  { title: 'Shapes', ids: ['circle', 'ellipse', 'arc', 'square', 'rect', 'roundRect', 'elbowHV', 'elbowVH', 'elbowArrowUp', 'elbowArrowRight', 'elbowArrow2'] },
  { title: 'Lines', ids: ['line', 'arrow', 'arrow2', 'caps', 'bracketUp', 'ticks', 'step', 'bracketRight', 'bracketLeft', 'bracketDown', 'bracketUp2'] },
  { title: 'Lines with text', ids: ['t.line', 't.arrow', 't.arrow2', 't.caps', 't.bracketUp', 't.ticks', 't.step', 't.bracketRight', 't.bracketLeft', 't.bracketDown', 't.bracketUp2'] },
];

function DrawPalette({ close, tool }: { close: () => void; tool: string }) {
  return (
    <div className="draw-palette">
      {PALETTE.map((sec) => (
        <div key={sec.title}>
          <div className="menu-head">{sec.title}</div>
          <div className="draw-grid">
            {sec.ids.map((id) => (
              <button
                key={id}
                className={`draw-tile${tool === id ? ' on' : ''}`}
                title={`${DRAW_PRESETS[id].label}${id.startsWith('t.') ? ' with text' : ''}: drag on the graph (Shift keeps the tool, Ctrl makes it square)`}
                aria-label={`${DRAW_PRESETS[id].label}${id.startsWith('t.') ? ' with text' : ''}`}
                onClick={() => {
                  close();
                  runCommand(`draw.${id}`);
                }}
              >
                <svg width="26" height="26" viewBox="0 0 24 24">
                  <DrawingShape d={presetIcon(id)} font="Arial" />
                </svg>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function CharPalette({ close, chars }: { close: () => void; chars: string }) {
  return (
    <div className="char-grid rb-chars">
      {[...chars].map((c) => (
        <button
          key={c}
          className="char"
          title={`Insert ${c}`}
          onClick={() => {
            close();
            runCommand(`write.special:${c}`);
          }}
        >
          {c}
        </button>
      ))}
    </div>
  );
}

const FONTS = ['Arial', 'Helvetica', 'Calibri', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Times New Roman', 'Georgia', 'Garamond', 'Courier New'];
const SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];

// ---------------- the ribbon ----------------
export function Ribbon() {
  const s = useStore();
  const kind = s.active ? sheetKind(s.project, s.active) : null;
  const hasTables = Object.keys(s.project.tables).length > 0;
  const graph = kind === 'graph' && s.active ? s.project.graphs[s.active] : undefined;
  const isGraph = !!graph;
  const starsOk = !!graph && ['column', 'nested', 'multivar'].includes(s.project.tables[graph.tableId]?.kind ?? '');
  const drawSel = graph && s.drawSel && s.drawSel.graphId === graph.id ? graph.drawings?.find((d) => d.id === s.drawSel!.id) : undefined;
  const textSel = drawSel?.kind === 'text' ? drawSel : undefined;
  const mod = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+';
  const fontNow = textSel?.font ?? graph?.font ?? 'Arial';
  const sizeNow = textSel?.fontSize ?? 14;
  const recent = recentAnalyses();

  const setFont = (f: string) => {
    if (textSel) runCommand(`text.font:${f}`);
    else if (graph) edit('Graph font', (p) => void (p.graphs[graph.id].font = f));
  };

  return (
    <div className="ribbon" role="toolbar" aria-label="Toolbar">
      <Group name="Graph stat" rows={1}>
        <Drop
          icon="logo"
          title="Graph stat"
          items={[
            { label: 'New Project', cmd: 'file.new' },
            { label: 'Open…', cmd: 'file.open' },
            { label: 'Save', cmd: 'file.save' },
            { label: 'Save As…', cmd: 'file.saveAs' },
            { sep: true },
            { label: 'Export Graph…', cmd: 'file.export' },
            { label: 'Print Graph…', cmd: 'file.print' },
            { sep: true },
            { label: 'About Graph stat', cmd: 'help.about' },
          ]}
        />
      </Group>
      <Group name="File">
        <Btn icon="open" title={`Open project (${mod}O)`} cmd="file.open" />
        <Btn icon="save" title={`Save (${mod}S)`} cmd="file.save" />
      </Group>
      <Group name="Edit">
        <Btn icon="undo" title={s.undo.length ? `Undo ${s.undo[s.undo.length - 1].label} (${mod}Z)` : 'Nothing to undo'} cmd="edit.undo" disabled={!s.undo.length} />
        <Btn icon="redo" title={s.redo.length ? `Redo ${s.redo[s.redo.length - 1].label}` : 'Nothing to redo'} cmd="edit.redo" disabled={!s.redo.length} />
        <Btn icon="cut" title={`Cut (${mod}X)`} cmd="edit.cut" />
        <Btn icon="copy" title={`Copy (${mod}C). On a graph: copy it as a picture`} cmd="edit.copy" />
        <Btn icon="paste" title={`Paste (${mod}V)`} cmd="edit.paste" />
        <Drop
          icon="picture"
          title="Copy graph"
          disabled={!isGraph}
          items={[
            { label: 'Copy Graph (picture and vector, for PowerPoint and Word)', cmd: 'file.copyGraph' },
            { label: 'Copy Graph as Picture Only (PNG)', cmd: 'file.copyPicture' },
            { sep: true },
            { label: 'Duplicate Selected Object', cmd: 'arrange.duplicate' },
          ]}
        />
      </Group>
      <Group name="Sheets">
        <Btn icon="rename" title="Rename the sheet" cmd="sheet.rename" disabled={!s.active} />
        <Btn icon="trash" title="Delete the sheet" cmd="sheet.delete" disabled={!s.active} />
        <Drop
          icon="plus"
          title="New sheet"
          items={[
            { label: 'New Data Table and Graph…', cmd: 'insert.table' },
            { label: 'New Analysis…', cmd: 'analyze.new' },
            { label: 'New Graph of Existing Data…', cmd: 'insert.graph' },
            { label: 'New Layout (several graphs on a page)', cmd: 'insert.layout' },
            { label: 'New Info Sheet (notes and constants)', cmd: 'insert.info' },
            { label: 'New Script Sheet (your own Python)', cmd: 'insert.script' },
            { sep: true },
            { label: 'New Project from Template…', cmd: 'file.fromTemplate' },
            { label: 'Save Project as Template…', cmd: 'file.saveTemplate' },
            { sep: true },
            { label: 'Save Analysis Method of This Table…', cmd: 'method.save' },
            { label: 'Apply a Saved Method to This Table…', cmd: 'method.apply' },
          ]}
        />
        <Btn icon="layout" title="New layout: arrange several graphs on one page" cmd="insert.layout" />
        <Drop
          icon="duplicate"
          title="Duplicate the sheet, or the sheet with its linked sheets"
          disabled={!s.active}
          items={[
            { label: 'Duplicate Current Sheet', cmd: 'insert.duplicate' },
            { sep: true },
            { label: 'Duplicate with Linked Sheets (table, analyses and graphs, with the data)', cmd: 'insert.family' },
            { label: 'Duplicate with Linked Sheets, Empty Table for New Data', cmd: 'insert.familyEmpty' },
            { label: 'Clone This Graph (new empty table)', cmd: 'insert.cloneGraph' },
          ]}
        />
      </Group>
      <Group name="Stats">
        <Btn icon="analyze" title={`Analyze data (${mod}R)`} cmd="analyze.new" disabled={!hasTables} />
        <Btn icon="params" title="Change analysis parameters" cmd="analyze.params" disabled={kind !== 'analysis'} />
        <Drop
          icon="family"
          title="Recently used analyses"
          disabled={!hasTables}
          items={() =>
            recent.length
              ? [{ head: true, label: 'Recently used' }, ...recent.map((r) => ({ label: `${r.label}…`, cmd: `analyze.pick:${r.type}` })), { sep: true }, { label: 'Analyze Data…', cmd: 'analyze.new' }, { label: 'Which Test?…', cmd: 'analyze.whichTest' }, { sep: true }, { head: true, label: 'Lab assistants' }, { label: 'ELISA (Standard Curve)…', cmd: 'analyze.elisa' }, { label: 'Western Blot…', cmd: 'analyze.assay:blot' }, { label: 'Protein Assay…', cmd: 'analyze.assay:protein' }, { label: 'Cell Viability (IC50)…', cmd: 'analyze.assay:viability' }, { label: 'Enzyme Kinetics…', cmd: 'analyze.assay:kinetics' }, { label: 'Time Course…', cmd: 'analyze.assay:timecourse' }, { label: 'Particle Counts (ImageJ)…', cmd: 'analyze.assay:particles' }, { label: 'Drug Combination (Synergy)…', cmd: 'analyze.assay:combo' }, { label: 'Colony Formation (Clonogenic)…', cmd: 'analyze.assay:clonogenic' }, { label: 'Wound Healing (Scratch)…', cmd: 'analyze.assay:scratch' }]
              : [{ label: 'Analyze Data…', cmd: 'analyze.new' }, { label: 'Which Test?…', cmd: 'analyze.whichTest' }, { sep: true }, { head: true, label: 'Lab assistants' }, { label: 'ELISA (Standard Curve)…', cmd: 'analyze.elisa' }, { label: 'Western Blot…', cmd: 'analyze.assay:blot' }, { label: 'Protein Assay…', cmd: 'analyze.assay:protein' }, { label: 'Cell Viability (IC50)…', cmd: 'analyze.assay:viability' }, { label: 'Enzyme Kinetics…', cmd: 'analyze.assay:kinetics' }, { label: 'Time Course…', cmd: 'analyze.assay:timecourse' }, { label: 'Particle Counts (ImageJ)…', cmd: 'analyze.assay:particles' }, { label: 'Drug Combination (Synergy)…', cmd: 'analyze.assay:combo' }, { label: 'Colony Formation (Clonogenic)…', cmd: 'analyze.assay:clonogenic' }, { label: 'Wound Healing (Scratch)…', cmd: 'analyze.assay:scratch' }]
          }
        />
        <Btn icon="exclude" title="Exclude or include the selected values" cmd="edit.exclude" disabled={kind !== 'table'} />
        <Drop
          icon="transform"
          title="Quick transform and data tools: formulas, bins, reshape, merge"
          disabled={!hasTables}
          items={() => [
            { head: true, label: 'Data tools' },
            { label: 'Check Data…', cmd: 'table.checks' },
            { label: 'Add a Formula Column…', cmd: 'data.tool:formula' },
            { label: 'Recode or Bin a Column…', cmd: 'data.tool:bin' },
            { label: 'Reshape: Wide and Long…', cmd: 'data.tool:reshape' },
            { label: 'Merge Two Tables…', cmd: 'data.tool:merge' },
            { label: 'Plate Reader Layout…', cmd: 'data.plate' },
            { label: 'Paste with Preview…', cmd: 'data.pasteSpecial' },
            { label: 'Cleaning Steps…', cmd: 'data.clean' },
            { sep: true },
            { head: true, label: 'Quick transform to a new table' },
            ...QUICK_OPS.map((q) => ({ label: q.label, cmd: `table.quick:${q.op}` })),
            { sep: true },
            { label: 'Column statistics under the table', cmd: 'view.colStats' },
          ]}
        />
      </Group>
      <Group name="Graph">
        <Btn icon="graphType" title="Change graph type" cmd="change.graphType" disabled={!isGraph} />
        <Btn icon="formatGraph" title="Format graph" cmd="change.formatGraph" disabled={!isGraph} />
        <Btn icon="axes" title="Format axes" cmd="change.formatAxes" disabled={!isGraph} />
        <Drop icon="colors" title="Color scheme" items={schemeItems} disabled={!isGraph} />
        <Btn icon="magic" title="Match graphs: copy the look of this graph to others" cmd="change.magic" disabled={!isGraph} />
        <Drop
          icon="resize"
          title="Resize graph"
          disabled={!isGraph}
          items={[
            { label: 'Smaller', cmd: 'change.smaller' },
            { label: 'Larger', cmd: 'change.larger' },
            { label: 'More Choices…', cmd: 'change.frame' },
          ]}
        />
        <Btn icon="reverse" title="Reverse data set order" cmd="change.reverseOrder" disabled={!isGraph} />
        <Drop
          icon="legend"
          title="Legend: a colour and the group name for each data set"
          disabled={!isGraph}
          items={[
            { head: true, label: 'Legend' },
            { label: 'At the Right', cmd: 'change.legend:right' },
            { label: 'Below the Graph, Centred', cmd: 'change.legend:bottom' },
            { label: 'No Legend', cmd: 'change.legend:none' },
          ]}
        />
        <Drop
          icon="stars"
          title="Pairwise comparisons: brackets with asterisks or P values"
          disabled={!starsOk}
          items={[
            { head: true, label: 'Add pairwise comparisons' },
            { label: 'Automatically (the analysis’s own comparisons)', cmd: 'change.pairwiseAuto' },
            { label: 'Every pair of groups (Tukey)', cmd: 'change.pairwiseAuto:all' },
            { label: 'Each group with the first, the control (Dunnett)', cmd: 'change.pairwiseAuto:control' },
            { label: 'Neighbouring groups only', cmd: 'change.pairwiseAuto:adjacent' },
            { label: 'Choose Which Pairs to Show…', cmd: 'change.pairwiseChoose' },
            { sep: true },
            { label: 'Pairwise Comparison Brackets…', cmd: 'change.pairwise' },
            { label: 'Remove Pairwise Comparisons', cmd: 'change.pairwiseRemove' },
          ]}
        />
      </Group>
      <Group name="Annotate">
        <Btn icon="select" title="Select (Esc): click a text, line, shape or picture, then drag it to move it, drag its handles to resize it, double-click to format it. Click the graph itself to resize the graph." cmd="draw.select" disabled={!isGraph} on={isGraph && s.tool === 'select'} />
        <Btn icon="lasso" title="Select an area: drag a box over the graph to select every object it touches (Shift adds to the selection)" cmd="draw.lasso" disabled={!isGraph} on={isGraph && s.tool === 'lasso'} />
        <Drop icon="shapes" title="Draw shapes and lines" disabled={!isGraph}>
          {(close) => <DrawPalette close={close} tool={s.tool} />}
        </Drop>
        <Btn icon="picture" title="Insert a picture (PNG, JPEG, TIFF, GIF, BMP, SVG)" cmd="draw.picture" disabled={!isGraph} />
        <Btn icon="inset" title="Insert another graph as an inset" cmd="draw.insetGraph" disabled={!isGraph} />
        <Btn icon="ruler" title="Rulers and guides: drag from a ruler onto the graph to add a guide line" cmd="view.rulers" disabled={!isGraph} on={isGraph && s.rulers} />
        <Btn icon="grid" title="Snap to grid: objects land on a 10 px grid while you draw or move them" cmd="arrange.snap" disabled={!isGraph} on={isGraph && s.snap} />
        <Drop icon="symbols" title="Insert a symbol" disabled={!isGraph}>
          {(close) => <CharPalette close={close} chars={SPECIAL_CHARS.slice(40)} />}
        </Drop>
        <Drop
          icon="results"
          title="Paste the results of this graph's analysis onto the graph"
          disabled={!isGraph}
          items={[
            { label: 'Live Results Table (updates with the data)', cmd: 'write.results' },
            { label: 'Fixed Copy of the Results', cmd: 'write.resultsFixed' },
          ]}
        />
        <Drop
          icon="info"
          title="Insert information"
          disabled={!isGraph}
          items={[
            { label: 'Date', cmd: 'write.info:date' },
            { label: 'Time', cmd: 'write.info:time' },
            { label: 'Date and time', cmd: 'write.info:datetime' },
            { sep: true },
            { label: 'Project title', cmd: 'write.info:project' },
            { label: 'File name', cmd: 'write.info:file' },
            { label: 'Graph name', cmd: 'write.info:graph' },
            { label: 'Data table name', cmd: 'write.info:table' },
          ]}
        />
        <Btn icon="text" title="Write text: click on the graph where it goes" cmd="draw.text" disabled={!isGraph} on={isGraph && s.tool === 'text'} />
        <Btn icon="textBox" title="Text in a box with a border" cmd="draw.textBox" disabled={!isGraph} on={isGraph && s.tool === 'textBox'} />
        <Drop icon="greek" title="Greek letters" disabled={!isGraph}>
          {(close) => <CharPalette close={close} chars={SPECIAL_CHARS.slice(0, 40)} />}
        </Drop>
      </Group>
      <Group name="Position">
        <Drop
          icon="align"
          title="Align the selected object on the page, or several selected objects (Shift-click) with each other"
          disabled={!drawSel}
          items={[
            { label: 'Align Left', cmd: 'arrange.align:left' },
            { label: 'Center Horizontally', cmd: 'arrange.align:center' },
            { label: 'Align Right', cmd: 'arrange.align:right' },
            { sep: true },
            { label: 'Align Top', cmd: 'arrange.align:top' },
            { label: 'Center Vertically', cmd: 'arrange.align:middle' },
            { label: 'Align Bottom', cmd: 'arrange.align:bottom' },
            { sep: true },
            { label: 'Distribute Horizontally', cmd: 'arrange.distribute:h' },
            { label: 'Distribute Vertically', cmd: 'arrange.distribute:v' },
          ]}
        />
        <Drop
          icon="order"
          title="Order, duplicate, lock"
          disabled={!drawSel}
          items={[
            { label: 'Bring to Front', cmd: 'arrange.front' },
            { label: 'Bring Forward', cmd: 'arrange.forward' },
            { label: 'Send Backward', cmd: 'arrange.backward' },
            { label: 'Send to Back', cmd: 'arrange.back' },
            { sep: true },
            { label: 'Duplicate', cmd: 'arrange.duplicate' },
            { label: drawSel?.locked ? 'Unlock' : 'Lock', cmd: 'arrange.lock' },
            { sep: true },
            { label: 'Group', cmd: 'arrange.group' },
            { label: 'Ungroup', cmd: 'arrange.ungroup' },
            { sep: true },
            { label: 'Format Object…', cmd: 'draw.format' },
            { label: 'Delete', cmd: 'draw.delete' },
          ]}
        />
      </Group>
      <Group name="Text">
        <div className="rb-text">
          <div className="rb-line">
            <select aria-label="Font size" className="rb-size" value={sizeNow} disabled={!textSel} onChange={(e) => runCommand(`text.size:${e.target.value}`)}>
              {[...new Set([...SIZES, sizeNow])].sort((a, b) => a - b).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <select aria-label="Font" className="rb-font" value={fontNow} disabled={!isGraph} onChange={(e) => setFont(e.target.value)} title={textSel ? 'Font of the selected text' : 'Font of the whole graph'}>
              {[...new Set([...FONTS, fontNow])].map((f) => (
                <option key={f} value={f} style={{ fontFamily: f }}>
                  {f}
                </option>
              ))}
            </select>
            <Drop icon="fontColor" title="Color of the selected object" items={OBJECT_COLORS} disabled={!drawSel} />
          </div>
          <div className="rb-line">
            <Btn icon="larger" title="Larger text" cmd="text.larger" disabled={!textSel} />
            <Btn icon="smaller" title="Smaller text" cmd="text.smaller" disabled={!textSel} />
            <button onMouseDown={keepFocus} className={`rb rb-t${textSel?.bold ? ' on' : ''}`} title="Bold" disabled={!textSel} onClick={() => runCommand('text.bold')}>
              <b>B</b>
            </button>
            <button onMouseDown={keepFocus} className={`rb rb-t${textSel?.italic ? ' on' : ''}`} title="Italic" disabled={!textSel} onClick={() => runCommand('text.italic')}>
              <i>I</i>
            </button>
            <button onMouseDown={keepFocus} className={`rb rb-t${textSel?.underline ? ' on' : ''}`} title="Underline" disabled={!textSel} onClick={() => runCommand('text.underline')}>
              <u>U</u>
            </button>
            <Btn icon="superscript" title="Superscript" cmd="text.super" disabled={!textSel} on={textSel?.script === 'super'} />
            <Btn icon="subscript" title="Subscript" cmd="text.sub" disabled={!textSel} on={textSel?.script === 'sub'} />
            <Btn icon="rotL" title="Rotate left 90°" cmd="text.rotL" disabled={!textSel} />
            <Btn icon="rotR" title="Rotate right 90°" cmd="text.rotR" disabled={!textSel} />
            <Drop
              icon="alignText"
              title="Align text"
              disabled={!textSel}
              items={[
                { label: 'Left', cmd: 'text.left' },
                { label: 'Center', cmd: 'text.center' },
                { label: 'Right', cmd: 'text.right' },
              ]}
            />
            <Drop
              icon="spacing"
              title="Line spacing"
              disabled={!textSel}
              items={[
                { label: 'Single (1.0)', cmd: 'text.spacing:1' },
                { label: '1.25', cmd: 'text.spacing:1.25' },
                { label: '1.5', cmd: 'text.spacing:1.5' },
                { label: 'Double (2.0)', cmd: 'text.spacing:2' },
              ]}
            />
          </div>
        </div>
      </Group>
      <Group name="Export" rows={1}>
        <Drop
          icon="export"
          title={`Export graph (${mod}E)`}
          cmd="file.export"
          disabled={!isGraph}
          items={[
            { label: 'Export Graph…', cmd: 'file.export' },
            { label: 'Copy Graph', cmd: 'file.copyGraph' },
            { label: 'Print Graph…', cmd: 'file.print' },
            { label: 'Print All Graphs…', cmd: 'file.printAll' },
          ]}
        />
      </Group>
      <EngineStatus />
    </div>
  );
}
