// Layout pages (0.13): arrange graphs, text and pictures on one page, then print or export the page.
import { useEffect, useMemo, useRef, useState } from 'react';
import { edit, openDialog, setActive, showToast, useStore } from '../model/store';
import type { Id, Layout, LayoutItem } from '../model/types';
import { graphTable } from '../model/table';
import { newId } from '../model/ids';
import { graphSvg, exportSvg, type ExportFormat } from '../graph/export';
import { withConstants } from '../graph/liveResults';
import { matchAxes } from '../graph/matchAxes';
import { NumberChip } from './Views';
import { GRID_CHOICES, PAPERS, gridBoxes, isFigure, labelSize, layoutSvg, pageSize, panelLetter, sharedLegendSvg } from '../graph/layout';

const SNAP = 8;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;

type Drag = { id: string; mode: 'move' | 'resize'; sx: number; sy: number; orig: LayoutItem; cur: LayoutItem };

function changeLayout(id: Id, label: string, fn: (l: Layout) => void) {
  edit(label, (p) => {
    const l = p.layouts?.[id];
    if (l) fn(l as Layout);
  });
}

/** Smallest font size in each graph's own SVG (px) and the graph's size, to check text on small figures (0.22). */
const FONT_INFO = new Map<string, { min: number; w: number; h: number }>();

/** The smallest text on the page in points, once graphs are scaled into their boxes. */
export function smallestTextPt(layout: Layout): number | null {
  let min: number | null = null;
  for (const it of layout.items) {
    if (it.kind !== 'graph' || !it.graphId) continue;
    const f = FONT_INFO.get(it.graphId);
    if (!f) continue;
    const k = Math.min(it.w / f.w, it.h / f.h);
    const pt = (f.min * k * 72) / 96;
    min = min === null ? pt : Math.min(min, pt);
  }
  return min;
}

/** Graph pictures are made once per change of the project or results, not on every drag frame. */
function useGraphPictures(layout: Layout) {
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  return useMemo(() => {
    const out: Record<string, string> = {};
    for (const it of layout.items) {
      if (it.kind !== 'graph' || !it.graphId || out[it.graphId] !== undefined) continue;
      const g = project.graphs[it.graphId];
      const t = g ? graphTable(project.tables, g) : null;
      if (!g || !t) {
        out[it.graphId] = '';
        continue;
      }
      const { svg, width, height } = graphSvg(layout.sharedLegend ? { ...g, showLegend: false } : g, t);
      const sizes = [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1])).filter((v) => v > 0);
      FONT_INFO.set(it.graphId, { min: sizes.length ? Math.min(...sizes) : 12, w: width, h: height });
      out[it.graphId] = svg.replace(/width="[\d.]+" height="[\d.]+"( viewBox="[^"]*")?/, `width="100%" height="100%" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet"`);
    }
    return out;
    // results are read inside graphSvg through the store
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, results, layout.items, layout.sharedLegend]);
}

export async function exportLayout(layoutId: Id, format: ExportFormat, dpi = 300) {
  const p = useStore.getState().project;
  const l = p.layouts?.[layoutId];
  if (!l) return;
  const { svg, width, height } = layoutSvg(p, l);
  const bytes = await exportSvg(svg, width, height, { format, dpi, transparent: false, color: 'rgb', compression: 'lzw' });
  const name = `${l.name.replace(/[\\/:*?"<>|]+/g, '_')}.${format}`;
  const path = await window.gs.exportSave({ defaultName: name, ext: format, bytes });
  if (path) showToast(`Saved ${path}`);
}

export function printLayout(layoutId: Id) {
  const p = useStore.getState().project;
  const l = p.layouts?.[layoutId];
  if (!l) return;
  void window.gs.printSvgs({ pages: [{ svg: layoutSvg(p, l).svg, landscape: l.orientation === 'landscape' }] }).then((r) => r !== 'printed' && r !== 'cancelled' && showToast(`Printing failed: ${r}`, 'error'));
}

/** The page's own legend, drawn over the page in the editor. */
function SharedLegend({ id }: { id: Id }) {
  const p = useStore((s) => s.project);
  const l = p.layouts?.[id];
  if (!l) return null;
  const { svg } = sharedLegendSvg(p, l);
  if (!svg) return null;
  const { w, h } = pageSize(l);
  return (
    <svg
      className="layout-shared"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function LayoutSheet({ id }: { id: Id }) {
  const layout = useStore((s) => s.project.layouts?.[id]);
  const graphs = useStore((s) => s.project.graphs);
  const order = useStore((s) => s.project.order);
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.75);
  const [fmt, setFmt] = useState<ExportFormat>('pdf');
  const [over, setOver] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const pics = useGraphPictures(layout ?? { id, name: '', orientation: 'portrait', items: [] });

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const dx = (e.clientX - drag.sx) / zoom;
      const dy = (e.clientY - drag.sy) / zoom;
      const o = drag.orig;
      const cur = drag.mode === 'move' ? { ...o, x: snap(o.x + dx), y: snap(o.y + dy) } : { ...o, w: Math.max(40, snap(o.w + dx)), h: Math.max(24, snap(o.h + dy)) };
      setDrag({ ...drag, cur });
    };
    const up = () => {
      const c = drag.cur;
      if (c.x !== drag.orig.x || c.y !== drag.orig.y || c.w !== drag.orig.w || c.h !== drag.orig.h)
        changeLayout(id, drag.mode === 'move' ? 'Move on layout' : 'Resize on layout', (l) => {
          const it = l.items.find((x) => x.id === c.id);
          if (it) Object.assign(it, { x: c.x, y: c.y, w: c.w, h: c.h });
        });
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [drag, id, zoom]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!sel || editing || (e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        changeLayout(id, 'Delete from layout', (l) => {
          l.items = l.items.filter((x) => x.id !== sel);
        });
        setSel(null);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sel, editing, id]);

  if (!layout) return null;
  const { w: pw, h: ph } = pageSize(layout);
  const graphIds = order.filter((g) => graphs[g]);
  const selected = layout.items.find((x) => x.id === sel) ?? null;

  const addGraph = (graphId: Id, at?: { x: number; y: number }) => {
    const g = graphs[graphId];
    if (!g) return;
    const page = pageSize(layout);
    const bw = Math.min(320, Math.round(page.w / 2));
    const bh = Math.round((bw * 3) / 4);
    const box = at ? { x: Math.max(0, snap(at.x - bw / 2)), y: Math.max(0, snap(at.y - bh / 2)), w: bw, h: bh } : (() => {
      const free = gridBoxes(layout, 2, 2)[layout.items.filter((x) => x.kind === 'graph').length % 4];
      return free;
    })();
    const item: LayoutItem = { id: newId(), kind: 'graph', graphId, ...box };
    changeLayout(id, 'Place graph on layout', (l) => l.items.push(item));
    setSel(item.id);
  };

  const arrange = (choice: string) => {
    const c = GRID_CHOICES.find((x) => x.id === choice);
    if (!c) return;
    const boxes = gridBoxes(layout, c.rows, c.cols);
    const graphsOn = layout.items.filter((x) => x.kind === 'graph');
    // Fill empty boxes with graphs of the project not yet on the page, in navigator order.
    const missing = graphIds.filter((g) => !graphsOn.some((x) => x.graphId === g));
    changeLayout(id, 'Arrange layout', (l) => {
      const on = l.items.filter((x) => x.kind === 'graph');
      boxes.forEach((b, i) => {
        if (on[i]) Object.assign(on[i], b);
        else if (missing.length) l.items.push({ id: newId(), kind: 'graph', graphId: missing.shift()!, ...b });
      });
    });
  };

  const pageXY = (e: { clientX: number; clientY: number }) => {
    const r = pageRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };

  const startDrag = (e: React.PointerEvent, it: LayoutItem, mode: Drag['mode']) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setSel(it.id);
    setDrag({ id: it.id, mode, sx: e.clientX, sy: e.clientY, orig: it, cur: it });
  };

  const setItem = (label: string, patch: Partial<LayoutItem>) =>
    selected &&
    changeLayout(id, label, (l) => {
      const it = l.items.find((x) => x.id === selected.id);
      if (it) Object.assign(it, patch);
    });

  return (
    <div className="sheet layout-sheet">
      <div className="sheet-head layout-bar">
        <h2>{layout.name}</h2>
        <NumberChip id={id} />
        <label>
          Page{' '}
          <select
            className="inp sm layout-paper"
            value={layout.paper ?? 'letter'}
            onChange={(e) => changeLayout(id, 'Page size', (l) => {
              l.paper = e.target.value as NonNullable<Layout['paper']>;
              if (isFigure(l)) {
                // Keep the panels' arrangement, scaled into the new page.
                const before = { w: 0, h: 0 };
                for (const it of l.items) (before.w = Math.max(before.w, it.x + it.w)), (before.h = Math.max(before.h, it.y + it.h));
                const { w, h } = pageSize(l);
                const k = before.w > 0 ? Math.min((w - 12) / before.w, (h - 12) / before.h, 1) : 1;
                if (k < 1) for (const it of l.items) Object.assign(it, { x: Math.round(it.x * k), y: Math.round(it.y * k), w: Math.round(it.w * k), h: Math.round(it.h * k) });
              }
            })}
          >
            {Object.entries(PAPERS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        {isFigure(layout) ? (
          <label>
            Height (mm){' '}
            <input
              className="inp sm layout-height"
              style={{ width: 56 }}
              type="number"
              min={20}
              max={240}
              value={layout.heightMm ?? PAPERS[layout.paper!].h}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 20 && v <= 240) changeLayout(id, 'Figure height', (l) => (l.heightMm = v));
              }}
            />
          </label>
        ) : (
          <select className="inp sm layout-orient" value={layout.orientation} onChange={(e) => changeLayout(id, 'Page orientation', (l) => (l.orientation = e.target.value as Layout['orientation']))}>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        )}
        <select className="inp sm layout-arrange" value="" onChange={(e) => arrange(e.target.value)} title="Place the graphs in a grid; empty boxes take graphs not yet on the page">
          <option value="">Arrange graphs…</option>
          {GRID_CHOICES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <select className="inp sm layout-add" value="" onChange={(e) => e.target.value && addGraph(e.target.value)}>
          <option value="">Add graph…</option>
          {graphIds.map((g) => (
            <option key={g} value={g}>
              {graphs[g].name}
            </option>
          ))}
        </select>
        <button
          className="btn small layout-text"
          onClick={() => {
            const fig = isFigure(layout);
            const item: LayoutItem = { id: newId(), kind: 'text', x: fig ? 6 : 48, y: fig ? 4 : 16, w: Math.min(320, pageSize(layout).w - 12), h: fig ? 20 : 32, text: 'Figure 1', fontSize: fig ? 10 : 16, bold: true };
            changeLayout(id, 'Add text to layout', (l) => l.items.push(item));
            setSel(item.id);
            setEditing(item.id);
          }}
        >
          Text
        </button>
        <button
          className="btn small"
          onClick={async () => {
            const f = await window.gs.pickImage();
            if (!f) return;
            const ext = f.name.split('.').pop()?.toLowerCase() ?? 'png';
            const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'gif' ? 'image/gif' : ext === 'bmp' ? 'image/bmp' : 'image/png';
            let bin = '';
            f.bytes.forEach((b) => (bin += String.fromCharCode(b)));
            const src = `data:${mime};base64,${btoa(bin)}`;
            const item: LayoutItem = { id: newId(), kind: 'image', x: 48, y: 48, w: 240, h: 180, src };
            changeLayout(id, 'Add picture to layout', (l) => l.items.push(item));
            setSel(item.id);
          }}
        >
          Picture…
        </button>
        <label className="check-row layout-letters" title="Label the graphs A, B, C… from top left, row by row; the letters follow when graphs are added, moved or removed">
          <input
            type="checkbox"
            checked={!!layout.autoLetters}
            onChange={(e) => {
              const on = e.target.checked;
              changeLayout(id, on ? 'Panel letters on' : 'Panel letters off', (l) => {
                l.autoLetters = on;
                if (!on) l.items.forEach((x) => x.kind === 'graph' && delete x.label);
              });
            }}
          />{' '}
          Panel letters
        </label>
        <label className="check-row layout-shared-legend" title="Draw one legend for the whole page, at the bottom, instead of a legend in every panel">
          <input
            type="checkbox"
            checked={!!layout.sharedLegend}
            onChange={(e) => {
              const on = e.target.checked;
              changeLayout(id, on ? 'One legend for the page' : 'A legend in each panel', (l) => {
                l.sharedLegend = on;
                if (!on) delete l.sharedLegend;
              });
            }}
          />{' '}
          One legend
        </label>
        <button className="btn small layout-check" title="Check that every graph on this page uses the same font, text sizes and colours" onClick={() => openDialog({ kind: 'figureCheck', layoutId: id })}>
          Check figure…
        </button>
        <select
          className="inp sm layout-letter-style"
          value={layout.letterStyle ?? 'upper'}
          title="How panel letters look"
          onChange={(e) =>
            changeLayout(id, 'Panel letter style', (l) => {
              l.letterStyle = e.target.value as Layout['letterStyle'];
              const gs = l.items.filter((x) => x.kind === 'graph' && x.label);
              [...gs].sort((a, b) => (Math.abs(a.y - b.y) > 20 ? a.y - b.y : a.x - b.x)).forEach((x, i) => (x.label = panelLetter(l, i)));
            })
          }
        >
          <option value="upper">A B C</option>
          <option value="lower">a b c</option>
          <option value="paren">(a) (b)</option>
          <option value="upperParen">(A) (B)</option>
        </select>
        <button
          className="btn small layout-match"
          title="Give every graph on this page the same axis range, so the panels can be compared by eye"
          onClick={() => {
            let n = 0;
            edit('Match axes', (p) => {
              n = matchAxes(p, layout.items.filter((x) => x.kind === 'graph' && x.graphId).map((x) => x.graphId as string));
            });
            showToast(n >= 2 ? `Matched the axes of ${n} graphs.` : 'Matching needs two or more column, grouped or XY graphs on the page.', n >= 2 ? 'info' : 'error');
          }}
        >
          Match Axes
        </button>
        {(() => {
          const pt = smallestTextPt(layout);
          if (pt === null) return null;
          return (
            <span className={`layout-textsize ${pt < 6 ? 'warn-text' : 'muted'}`} title="Journals usually ask for text of at least 6 to 7 pt in the printed figure">
              Smallest text {pt.toFixed(1)} pt{pt < 6 ? ': too small to read in print. Make the graph boxes bigger or the graph fonts larger.' : ''}
            </span>
          );
        })()}
        <span style={{ flex: 1 }} />
        <select className="inp sm" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} title="Zoom (screen only)">
          {[0.5, 0.75, 1, 1.5, 2].map((z) => (
            <option key={z} value={z}>
              {z * 100}%
            </option>
          ))}
        </select>
        <select className="inp sm layout-fmt" value={fmt} onChange={(e) => setFmt(e.target.value as ExportFormat)}>
          {(['pdf', 'png', 'tif', 'jpg', 'svg'] as ExportFormat[]).map((f) => (
            <option key={f} value={f}>
              {f.toUpperCase()}
            </option>
          ))}
        </select>
        {fmt !== 'svg' && fmt !== 'pdf' && (
          <select className="inp sm layout-dpi" value={layout.dpi ?? 600} title="Resolution of the exported picture" onChange={(e) => changeLayout(id, 'Export resolution', (l) => (l.dpi = Number(e.target.value)))}>
            {[300, 600, 1200].map((d) => (
              <option key={d} value={d}>
                {d} dpi
              </option>
            ))}
          </select>
        )}
        <button className="btn small layout-export" onClick={() => void exportLayout(id, fmt, layout.dpi ?? 600).catch((e) => showToast(`Export failed: ${e}`, 'error'))}>
          Export Page…
        </button>
        <button className="btn small" onClick={() => printLayout(id)}>
          Print…
        </button>
      </div>
      {selected && (
        <div className="layout-props">
          {selected.kind === 'graph' && (
            <>
              <span className="muted">{graphs[selected.graphId ?? '']?.name ?? 'Missing graph'}</span>
              <label>
                <input type="checkbox" checked={!!selected.border} onChange={(e) => setItem('Graph border', { border: e.target.checked })} /> Border
              </label>
              <label>
                Panel letter <input className="inp sm" style={{ width: 40 }} value={selected.label ?? ''} onChange={(e) => setItem('Panel letter', { label: e.target.value || undefined })} />
              </label>
              <button className="btn small" onClick={() => selected.graphId && setActive(selected.graphId)}>
                Go to Graph
              </button>
            </>
          )}
          {selected.kind === 'text' && (
            <>
              <label>
                Size{' '}
                <select className="inp sm" value={selected.fontSize ?? 14} onChange={(e) => setItem('Text size', { fontSize: Number(e.target.value) })}>
                  {[9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                <input type="checkbox" checked={!!selected.bold} onChange={(e) => setItem('Bold text', { bold: e.target.checked })} /> Bold
              </label>
              <select className="inp sm" value={selected.align ?? 'start'} onChange={(e) => setItem('Align text', { align: e.target.value as LayoutItem['align'] })}>
                <option value="start">Left</option>
                <option value="middle">Center</option>
                <option value="end">Right</option>
              </select>
            </>
          )}
          <button
            className="btn small"
            onClick={() => {
              changeLayout(id, 'Delete from layout', (l) => {
                l.items = l.items.filter((x) => x.id !== selected.id);
              });
              setSel(null);
            }}
          >
            Remove
          </button>
        </div>
      )}
      <div className="layout-scroll" onPointerDown={() => setSel(null)}>
        <div style={{ width: pw * zoom, height: ph * zoom, position: 'relative' }}>
          <div
            ref={pageRef}
            className={`layout-page ${over ? 'drop-target' : ''}`}
            style={{ width: pw, height: ph, transform: `scale(${zoom})`, background: layout.background ?? '#fff' }}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('application/x-gs-graph')) {
                e.preventDefault();
                setOver(true);
              }
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              setOver(false);
              const g = e.dataTransfer.getData('application/x-gs-graph');
              if (g) {
                e.preventDefault();
                addGraph(g, pageXY(e));
              }
            }}
          >
            {layout.sharedLegend && <SharedLegend id={id} />}
            {layout.items.length === 0 && <div className="layout-empty">Drag graphs here from the list on the left, or use Arrange graphs or Add graph above.</div>}
            {layout.items.map((it0) => {
              const it = drag?.id === it0.id ? drag.cur : it0;
              return (
                <div
                  key={it.id}
                  className={`layout-item ${it.kind} ${sel === it.id ? 'sel' : ''} ${it.border ? 'bordered' : ''}`}
                  style={{ left: it.x, top: it.y, width: it.w, height: it.h }}
                  onPointerDown={(e) => editing !== it.id && startDrag(e, it0, 'move')}
                  onDoubleClick={() => (it.kind === 'text' ? setEditing(it.id) : it.kind === 'graph' && it.graphId ? setActive(it.graphId) : null)}
                >
                  {it.kind === 'graph' && <div className="layout-graph" dangerouslySetInnerHTML={{ __html: pics[it.graphId ?? ''] || '<div class="muted">Graph not found</div>' }} />}
                  {it.kind === 'graph' && it.label && (
                    <span className="layout-letter" style={{ fontSize: labelSize(layout) }}>
                      {it.label}
                    </span>
                  )}
                  {it.kind === 'image' && <img src={it.src} alt="" draggable={false} />}
                  {it.kind === 'text' &&
                    (editing === it.id ? (
                      <textarea
                        autoFocus
                        className="layout-textedit"
                        defaultValue={it.text}
                        style={{ fontSize: it.fontSize ?? 14, fontWeight: it.bold ? 700 : 400, textAlign: it.align === 'middle' ? 'center' : it.align === 'end' ? 'right' : 'left' }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onBlur={(e) => {
                          const v = e.target.value;
                          setEditing(null);
                          if (v !== it.text) changeLayout(id, 'Edit layout text', (l) => {
                            const x = l.items.find((y) => y.id === it.id);
                            if (x) x.text = v;
                          });
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur();
                        }}
                      />
                    ) : (
                      <div className="layout-text-view" style={{ fontSize: it.fontSize ?? 14, fontWeight: it.bold ? 700 : 400, textAlign: it.align === 'middle' ? 'center' : it.align === 'end' ? 'right' : 'left' }}>
                        {withConstants(it.text ?? '')}
                      </div>
                    ))}
                  {sel === it.id && <span className="layout-handle" onPointerDown={(e) => startDrag(e, it0, 'resize')} />}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
