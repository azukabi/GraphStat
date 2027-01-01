import { useState } from 'react';
import { edit } from '../model/store';
import type { Graph } from '../model/types';

const PX_IN = 96;
const SIZE = 18;

/**
 * Rulers above and left of a graph, in inches from its top left. Drag from a ruler onto the graph to
 * add a guide line: from the top ruler a horizontal guide, from the left ruler a vertical one.
 */
export function Rulers({ graph }: { graph: Graph }) {
  const [drag, setDrag] = useState<{ axis: 'x' | 'y'; at: number } | null>(null);
  const start = (axis: 'x' | 'y') => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const wrap = (e.currentTarget as HTMLElement).parentElement!;
    let at = -1;
    const move = (ev: PointerEvent) => {
      const r = wrap.getBoundingClientRect();
      // The top ruler makes a horizontal guide (a Y position), the left ruler a vertical one.
      at = Math.round(axis === 'y' ? ev.clientY - r.top : ev.clientX - r.left);
      setDrag({ axis, at });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (at <= 0) return;
      edit('Add guide', (p) => {
        const g = p.graphs[graph.id];
        const gd = g.guides ?? { x: [], y: [] };
        gd[axis] = [...gd[axis], at];
        g.guides = gd;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const labels = Array.from({ length: 12 }, (_, i) => i);
  return (
    <>
      <div className="ruler ruler-top" style={{ height: SIZE, top: -SIZE - 12 }} onPointerDown={start('y')} title="Drag down onto the graph to add a horizontal guide">
        {labels.map((i) => (
          <span key={i} style={{ left: i * PX_IN + 2 }}>
            {i}
          </span>
        ))}
      </div>
      <div className="ruler ruler-left" style={{ width: SIZE, left: -SIZE - 12 }} onPointerDown={start('x')} title="Drag right onto the graph to add a vertical guide">
        {labels.map((i) => (
          <span key={i} style={{ top: i * PX_IN + 1 }}>
            {i}
          </span>
        ))}
      </div>
      {drag && drag.at > 0 && <div className={`guide-preview ${drag.axis}`} style={drag.axis === 'y' ? { top: drag.at } : { left: drag.at }} />}
    </>
  );
}
