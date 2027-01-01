import { useEffect, useRef, useState } from 'react';
import { SNAP_GRID, edit, openDialog, selectDrawing, selectedIds, setTool, useStore } from '../model/store';
import type { Drawing, Graph } from '../model/types';
import { newId } from '../model/ids';
import { DrawingShape, drawingBox, linePoints } from '../graph/drawings';
import { DRAW_PRESETS, drawDefaults } from '../model/drawPresets';

type Drag =
  | { mode: 'new'; tool: string; x0: number; y0: number; x1: number; y1: number; square?: boolean }
  | { mode: 'move'; id: string; ids: string[]; members: string[]; x0: number; y0: number; dx: number; dy: number }
  | { mode: 'end'; id: string; end: 1 | 2; x: number; y: number }
  | { mode: 'wrap'; id: string; left: number; w: number }
  | { mode: 'lasso'; x0: number; y0: number; x1: number; y1: number };

const snapTo = (v: number) => Math.round(v / SNAP_GRID) * SNAP_GRID;

const DEFAULT_COLOR = '#222222';

/**
 * Text, lines and shapes over a graph in the editor. The Draw and Write tools add one with a
 * click or a drag; with the pointer tool a click selects one, a drag moves it, the round handles
 * move the ends, and a double-click opens Format Object. Shift-click (or Ctrl-click) adds an object
 * to the selection, Ctrl+A selects them all, and objects that are grouped select together.
 */
export function DrawLayer({ graph }: { graph: Graph }) {
  const tool = useStore((s) => s.tool);
  const drawSel = useStore((s) => s.drawSel);
  const snap = useStore((s) => s.snap);
  // Live results tables on the graph redraw when their analysis has new results.
  useStore((s) => s.results);
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const selId = drawSel && drawSel.graphId === graph.id ? drawSel.id : null;
  const selSet = new Set(drawSel && drawSel.graphId === graph.id ? selectedIds(drawSel) : []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (useStore.getState().dialog) return;
      if (e.key === 'Escape') {
        setTool('select');
        selectDrawing(null);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        const all = (useStore.getState().project.graphs[graph.id]?.drawings ?? []).map((d) => d.id);
        if (all.length) {
          e.preventDefault();
          selectDrawing({ graphId: graph.id, id: all[all.length - 1], ids: all });
        }
        return;
      }
      const sel = useStore.getState().drawSel;
      if (!sel || sel.graphId !== graph.id) return;
      const ids = new Set(selectedIds(sel));
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        selectDrawing(null);
        edit(ids.size > 1 ? 'Delete objects' : 'Delete object', (p) => {
          const g = p.graphs[graph.id];
          g.drawings = (g.drawings ?? []).filter((d) => !ids.has(d.id));
        });
      }
      const step = e.shiftKey ? 10 : 1;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const mv = arrows[e.key];
      if (mv) {
        e.preventDefault();
        moveDrawings(graph.id, [...ids], mv[0], mv[1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [graph.id]);

  const pt = (e: React.PointerEvent | PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    let x = Math.round(e.clientX - r.left);
    let y = Math.round(e.clientY - r.top);
    if (useStore.getState().snap) {
      x = snapTo(x);
      y = snapTo(y);
    }
    // Guides pull points within a few px onto them.
    const gx = (graph.guides?.x ?? []).find((v) => Math.abs(v - x) <= 6);
    const gy = (graph.guides?.y ?? []).find((v) => Math.abs(v - y) <= 6);
    return { x: gx ?? x, y: gy ?? y };
  };
  const rawPt = (e: React.PointerEvent | PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: Math.round(e.clientX - r.left), y: Math.round(e.clientY - r.top) };
  };

  const onDown = (e: React.PointerEvent) => {
    if (tool === 'select' || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    if (tool === 'lasso') {
      const q = rawPt(e);
      setDrag({ mode: 'lasso', x0: q.x, y0: q.y, x1: q.x, y1: q.y });
      return;
    }
    const p = pt(e);
    setDrag({ mode: 'new', tool, x0: p.x, y0: p.y, x1: p.x, y1: p.y, square: e.ctrlKey || e.metaKey });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = pt(e);
    if (drag.mode === 'lasso') {
      const q = rawPt(e);
      setDrag({ ...drag, x1: q.x, y1: q.y });
    } else if (drag.mode === 'new') setDrag({ ...drag, x1: p.x, y1: p.y, square: drag.square || e.ctrlKey || e.metaKey });
    else if (drag.mode === 'move') {
      const q = rawPt(e);
      let dx = q.x - drag.x0;
      let dy = q.y - drag.y0;
      if (snap) {
        // Snap the object that was grabbed: its top left lands on the grid, the others keep their places to it.
        const d = graph.drawings?.find((x) => x.id === drag.id);
        if (d) {
          const b = drawingBox(d);
          dx = snapTo(b.x + dx) - b.x;
          dy = snapTo(b.y + dy) - b.y;
        }
      }
      setDrag({ ...drag, dx, dy });
    } else if (drag.mode === 'wrap') setDrag({ ...drag, w: Math.max(20, rawPt(e).x - drag.left) });
    else setDrag({ ...drag, x: p.x, y: p.y });
  };
  const onUp = (e: React.PointerEvent) => {
    if (!drag) return;
    setDrag(null);
    if (drag.mode === 'lasso') {
      // Select every object that the box touches (with the rest of its group); Shift adds to the selection.
      const [l, r] = [Math.min(drag.x0, drag.x1), Math.max(drag.x0, drag.x1)];
      const [t, b] = [Math.min(drag.y0, drag.y1), Math.max(drag.y0, drag.y1)];
      const all = graph.drawings ?? [];
      const hit = new Set(e.shiftKey ? [...selSet] : []);
      for (const d of all) {
        const bx = drawingBox(d);
        if (bx.x <= r && bx.x + bx.w >= l && bx.y <= b && bx.y + bx.h >= t) {
          hit.add(d.id);
          if (d.group) all.filter((x) => x.group === d.group).forEach((x) => hit.add(x.id));
        }
      }
      setTool('select');
      const ids = [...hit];
      selectDrawing(ids.length ? { graphId: graph.id, id: ids[ids.length - 1], ids } : null);
      return;
    }
    if (drag.mode === 'new') {
      const d = newDrawing(drag);
      edit(d.kind === 'text' ? 'Add text' : 'Add object', (p) => {
        const g = p.graphs[graph.id];
        g.drawings = [...(g.drawings ?? []), d];
      });
      // Shift keeps the tool, to draw several objects in a row.
      if (!e.shiftKey) setTool('select');
      selectDrawing({ graphId: graph.id, id: d.id });
      if (d.kind === 'text') openDialog({ kind: 'drawing', graphId: graph.id, drawingId: d.id });
    } else if (drag.mode === 'move') {
      if (drag.dx || drag.dy) moveDrawings(graph.id, drag.ids, drag.dx, drag.dy);
      // A click without a drag on one of several selected objects selects just that one (and its group).
      else if (drag.ids.length > drag.members.length) selectDrawing({ graphId: graph.id, id: drag.id, ids: drag.members });
    } else if (drag.mode === 'wrap') {
      edit('Wrap text', (p) => {
        const d = p.graphs[graph.id].drawings?.find((x) => x.id === drag.id);
        if (d) d.wrap = Math.round(drag.w);
      });
    } else {
      edit('Resize object', (p) => {
        const d = p.graphs[graph.id].drawings?.find((x) => x.id === drag.id);
        if (!d) return;
        if (drag.end === 1) {
          d.x = drag.x;
          d.y = drag.y;
        } else {
          d.x2 = drag.x;
          d.y2 = drag.y;
        }
      });
    }
  };

  const startMove = (d: Drawing) => (e: React.PointerEvent) => {
    if (tool !== 'select' || e.button !== 0) return;
    e.stopPropagation();
    const all = graph.drawings ?? [];
    const members = d.group ? all.filter((x) => x.group === d.group).map((x) => x.id) : [d.id];
    let ids: string[];
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      // Add to the selection, or take out of it.
      const cur = [...selSet];
      ids = selSet.has(d.id) ? cur.filter((x) => !members.includes(x)) : [...cur, ...members.filter((x) => !selSet.has(x))];
      if (!ids.length) return selectDrawing(null);
      selectDrawing({ graphId: graph.id, id: ids.includes(d.id) ? d.id : ids[ids.length - 1], ids });
      return;
    }
    ids = selSet.has(d.id) ? [...selSet] : members;
    selectDrawing({ graphId: graph.id, id: d.id, ids });
    const movable = ids.filter((id) => !all.find((x) => x.id === id)?.locked);
    if (!movable.length) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = rawPt(e);
    setDrag({ mode: 'move', id: d.id, ids: movable, members, x0: p.x, y0: p.y, dx: 0, dy: 0 });
  };
  const [guideDrag, setGuideDrag] = useState<{ axis: 'x' | 'y'; i: number; at: number } | null>(null);
  const startGuide = (axis: 'x' | 'y', i: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    let at = graph.guides?.[axis][i] ?? 0;
    const move = (ev: PointerEvent) => {
      const q = rawPt(ev);
      at = axis === 'x' ? q.x : q.y;
      setGuideDrag({ axis, i, at });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setGuideDrag(null);
      edit(at <= 0 ? 'Remove guide' : 'Move guide', (p) => {
        const gd = p.graphs[graph.id].guides;
        if (!gd) return;
        if (at <= 0) gd[axis].splice(i, 1);
        else gd[axis][i] = at;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const startWrap = (d: Drawing) => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const b = drawingBox(d);
    setDrag({ mode: 'wrap', id: d.id, left: b.x, w: b.w });
  };
  const startEnd = (d: Drawing, end: 1 | 2) => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = pt(e);
    setDrag({ mode: 'end', id: d.id, end, x: p.x, y: p.y });
  };

  const shown = (graph.drawings ?? []).map((d) => {
    if (!drag || drag.mode === 'new' || drag.mode === 'lasso') return d;
    if (drag.mode === 'move') return drag.ids.includes(d.id) ? shift(d, drag.dx, drag.dy) : d;
    if (drag.id !== d.id) return d;
    if (drag.mode === 'wrap') return { ...d, wrap: drag.w };
    return drag.end === 1 ? { ...d, x: drag.x, y: drag.y } : { ...d, x2: drag.x, y2: drag.y };
  });
  const font = `${graph.font}, Helvetica, sans-serif`;
  const sel = selSet.size > 1 ? undefined : shown.find((d) => d.id === selId);
  const many = selSet.size > 1 ? shown.filter((d) => selSet.has(d.id)) : [];
  const active = tool !== 'select';

  return (
    <svg
      ref={ref}
      className={`draw-layer${active ? ' drawing' : ''}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onClick={(e) => (active || drag ? e.stopPropagation() : undefined)}
      data-tool={tool}
    >
      {snap && (active || drag) && (
        <>
          <defs>
            <pattern id={`snap-${graph.id}`} width={SNAP_GRID} height={SNAP_GRID} patternUnits="userSpaceOnUse">
              <circle cx={0.5} cy={0.5} r={0.6} fill="#9aa7bb" />
            </pattern>
          </defs>
          <rect className="snap-grid" x={0} y={0} width="100%" height="100%" fill={`url(#snap-${graph.id})`} pointerEvents="none" />
        </>
      )}
      {(['x', 'y'] as const).flatMap((axis) =>
        (graph.guides?.[axis] ?? []).map((v, i) => {
          const at = guideDrag && guideDrag.axis === axis && guideDrag.i === i ? guideDrag.at : v;
          const props = axis === 'x' ? { x1: at, x2: at, y1: 0, y2: '100%' } : { x1: 0, x2: '100%', y1: at, y2: at };
          return (
            <g key={`${axis}${i}`}>
              <line className="guide" {...props} pointerEvents="none" />
              {!active && <line className="guide-hit" {...props} style={{ cursor: axis === 'x' ? 'ew-resize' : 'ns-resize' }} onPointerDown={startGuide(axis, i)}><title>Drag to move this guide; drag it off the graph to remove it</title></line>}
            </g>
          );
        }),
      )}
      {active && <rect className="draw-catch" x={-2000} y={-2000} width={6000} height={6000} fill="transparent" />}
      {shown.map((d) => {
        const b = drawingBox(d);
        return (
          <g
            key={d.id}
            className={`drawing drawing-${d.kind}${selSet.has(d.id) ? ' selected' : ''}`}
            data-id={d.id}
            onPointerDown={startMove(d)}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
              e.stopPropagation();
              openDialog({ kind: 'drawing', graphId: graph.id, drawingId: d.id });
            }}
            style={{ cursor: active ? 'crosshair' : 'move', pointerEvents: active ? 'none' : 'all' }}
          >
            {d.kind === 'line' || d.kind === 'arrow' || d.kind === 'elbow' || d.kind === 'bracket' ? (
              <polyline points={linePoints(d).map((q) => q.join(',')).join(' ')} fill="none" stroke="transparent" strokeWidth={12} />
            ) : d.kind === 'text' || d.kind === 'image' || (d.fill && d.fill !== 'none') ? (
              <rect x={b.x - 3} y={b.y - 3} width={b.w + 6} height={b.h + 6} fill="transparent" />
            ) : d.kind === 'ellipse' ? (
              // An empty shape is picked by its outline, so what is inside it stays clickable.
              <ellipse cx={b.x + b.w / 2} cy={b.y + b.h / 2} rx={b.w / 2} ry={b.h / 2} fill="none" stroke="transparent" strokeWidth={10} />
            ) : (
              <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke="transparent" strokeWidth={10} />
            )}
            <g style={{ pointerEvents: 'visiblePainted' }}>
              <DrawingShape d={d} font={font} />
            </g>
          </g>
        );
      })}
      {sel && (sel.locked ? <rect x={drawingBox(sel).x - 4} y={drawingBox(sel).y - 4} width={drawingBox(sel).w + 8} height={drawingBox(sel).h + 8} fill="none" stroke="#999" strokeDasharray="2 2" pointerEvents="none" /> : <Handles d={sel} onEnd={startEnd} onWrap={startWrap} />)}
      {many.map((d) => {
        const b = drawingBox(d);
        return <rect key={d.id} className="sel-box multi" x={b.x - 4} y={b.y - 4} width={b.w + 8} height={b.h + 8} fill="none" stroke={d.locked ? '#999' : '#2d6cdf'} strokeDasharray="4 3" pointerEvents="none" />;
      })}
      {drag?.mode === 'lasso' && (
        <rect className="lasso-box" x={Math.min(drag.x0, drag.x1)} y={Math.min(drag.y0, drag.y1)} width={Math.abs(drag.x1 - drag.x0)} height={Math.abs(drag.y1 - drag.y0)} fill="rgba(45,108,223,0.08)" stroke="#2d6cdf" strokeDasharray="4 3" pointerEvents="none" />
      )}
      {drag?.mode === 'new' && (
        <g className="draw-preview" opacity={0.7}>
          <DrawingShape d={newDrawing(drag)} font={font} />
        </g>
      )}
    </svg>
  );
}

function Handles({ d, onEnd, onWrap }: { d: Drawing; onEnd: (d: Drawing, end: 1 | 2) => (e: React.PointerEvent) => void; onWrap: (d: Drawing) => (e: React.PointerEvent) => void }) {
  const b = drawingBox(d);
  if (d.kind === 'text')
    return (
      <g>
        <rect className="sel-box" x={b.x - 4} y={b.y - 3} width={b.w + 8} height={b.h + 6} fill="none" stroke="#2d6cdf" strokeDasharray="4 3" pointerEvents="none" />
        {!d.rotate && (
          // Drag the right edge to set the width the text wraps at.
          <rect className="wrap-handle" x={b.x + b.w + 1} y={b.y + b.h / 2 - 5} width={6} height={10} fill="#fff" stroke="#2d6cdf" strokeWidth={1.5} onPointerDown={onWrap(d)} style={{ cursor: 'ew-resize', pointerEvents: 'all' }}>
            <title>Drag to wrap the text at this width</title>
          </rect>
        )}
      </g>
    );
  const ends: [number, number, 1 | 2][] = [
    [d.x, d.y, 1],
    [d.x2 ?? d.x, d.y2 ?? d.y, 2],
  ];
  return (
    <g className="sel-handles">
      {d.kind !== 'line' && d.kind !== 'arrow' && d.kind !== 'elbow' && d.kind !== 'bracket' && <rect x={b.x - 3} y={b.y - 3} width={b.w + 6} height={b.h + 6} fill="none" stroke="#2d6cdf" strokeDasharray="4 3" pointerEvents="none" />}
      {ends.map(([x, y, k]) => (
        <circle key={k} className="sel-handle" cx={x} cy={y} r={4.5} fill="#fff" stroke="#2d6cdf" strokeWidth={1.5} onPointerDown={onEnd(d, k)} style={{ cursor: 'crosshair', pointerEvents: 'all' }} />
      ))}
    </g>
  );
}

function newDrawing(drag: { tool: string; x0: number; y0: number; x1: number; y1: number; square?: boolean }): Drawing {
  const id = newId();
  const preset = DRAW_PRESETS[drag.tool] ?? DRAW_PRESETS.line;
  const kind = preset.kind;
  const tiny = Math.abs(drag.x1 - drag.x0) < 4 && Math.abs(drag.y1 - drag.y0) < 4;
  const own = drawDefaults(kind);
  if (kind === 'text') return { id, kind: 'text', x: drag.x0, y: drag.y0 + 10, text: 'Text', fontSize: 14, color: DEFAULT_COLOR, ...own, ...preset.props };
  const lineLike = kind === 'line' || kind === 'arrow' || kind === 'bracket' || kind === 'elbow';
  let x2 = tiny ? drag.x0 + (preset.orient === 'v' ? 0 : lineLike && kind !== 'elbow' ? 80 : 70) : drag.x1;
  let y2 = tiny ? drag.y0 + (preset.orient === 'v' ? 80 : lineLike && kind !== 'elbow' ? 0 : 40) : drag.y1;
  if (preset.orient === 'h') y2 = drag.y0;
  if (preset.orient === 'v') x2 = drag.x0;
  if ((preset.square || drag.square) && !lineLike) {
    // Circle or square: the larger side of the drag sets both.
    const s = Math.max(Math.abs(x2 - drag.x0), Math.abs(y2 - drag.y0));
    x2 = drag.x0 + s * Math.sign(x2 - drag.x0 || 1);
    y2 = drag.y0 + s * Math.sign(y2 - drag.y0 || 1);
  }
  return { id, kind, x: drag.x0, y: drag.y0, x2, y2, color: DEFAULT_COLOR, width: 1.5, pattern: 'solid', ...own, ...preset.props };
}

function shift(d: Drawing, dx: number, dy: number): Drawing {
  return { ...d, x: d.x + dx, y: d.y + dy, x2: d.x2 === undefined ? undefined : d.x2 + dx, y2: d.y2 === undefined ? undefined : d.y2 + dy };
}

function moveDrawings(graphId: string, ids: string[], dx: number, dy: number) {
  edit(ids.length > 1 ? 'Move objects' : 'Move object', (p) => {
    for (const d of p.graphs[graphId].drawings ?? []) {
      if (!ids.includes(d.id) || d.locked) continue;
      d.x += dx;
      d.y += dy;
      if (d.x2 !== undefined) d.x2 += dx;
      if (d.y2 !== undefined) d.y2 += dy;
    }
  });
}
