// Automatic placement of point labels (0.24): each label tries spots around its point, nearest
// first, and takes the first that overlaps no other label, no other point and stays in the plot.
// Labels that find no free spot nearby move further out with a thin leader line, and the rest
// are left out (the hover title still names every point).

export interface LabelReq {
  x: number;
  y: number;
  text: string;
  /** Radius of the point's symbol, kept clear. */
  r?: number;
  /** Higher priority labels are placed first (such as the smallest P values). */
  priority?: number;
}
export interface PlacedLabel {
  x: number;
  y: number;
  text: string;
  anchor: 'start' | 'middle' | 'end';
  /** Where the leader line starts (the point), when the label sits away from it. */
  leader?: { x1: number; y1: number; x2: number; y2: number };
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

export function textWidth(text: string, fontSize: number) {
  // Arial: about 0.55 em per character on average.
  return text.length * fontSize * 0.55;
}

export function placeLabels(reqs: LabelReq[], bounds: { width: number; height: number }, opts: { fontSize?: number; max?: number; points?: { x: number; y: number; r?: number }[] } = {}): PlacedLabel[] {
  const fs = opts.fontSize ?? 10;
  const h = fs * 1.15;
  const taken: Box[] = [];
  const pts = (opts.points ?? reqs).map((p) => ({ x0: p.x - (p.r ?? 3), y0: p.y - (p.r ?? 3), x1: p.x + (p.r ?? 3), y1: p.y + (p.r ?? 3) }));
  const order = reqs.map((_, i) => i).sort((a, b) => (reqs[b].priority ?? 0) - (reqs[a].priority ?? 0));
  const out: PlacedLabel[] = [];
  const limit = opts.max ?? 60;
  for (const i of order) {
    if (out.length >= limit) break;
    const q = reqs[i];
    const w = textWidth(q.text, fs);
    const r = (q.r ?? 3) + 2;
    let placed: PlacedLabel | null = null;
    for (const dist of [0, 10, 22, 36]) {
      const d = r + dist;
      // Right, left, above, below, then the diagonals.
      const spots: [number, number, PlacedLabel['anchor']][] = [
        [q.x + d, q.y + fs * 0.35, 'start'],
        [q.x - d, q.y + fs * 0.35, 'end'],
        [q.x, q.y - d, 'middle'],
        [q.x, q.y + d + fs * 0.8, 'middle'],
        [q.x + d * 0.75, q.y - d * 0.75, 'start'],
        [q.x - d * 0.75, q.y - d * 0.75, 'end'],
        [q.x + d * 0.75, q.y + d * 0.75 + fs * 0.7, 'start'],
        [q.x - d * 0.75, q.y + d * 0.75 + fs * 0.7, 'end'],
      ];
      for (const [tx, ty, anchor] of spots) {
        const x0 = anchor === 'start' ? tx : anchor === 'end' ? tx - w : tx - w / 2;
        const box = { x0: x0 - 1, y0: ty - h * 0.85, x1: x0 + w + 1, y1: ty + h * 0.2 };
        if (box.x0 < 0 || box.x1 > bounds.width || box.y0 < 0 || box.y1 > bounds.height) continue;
        if (taken.some((b) => overlaps(b, box))) continue;
        if (pts.some((b) => overlaps(b, box))) continue;
        taken.push(box);
        placed = { x: tx, y: ty, text: q.text, anchor };
        if (dist > 0) {
          const cx = Math.max(box.x0, Math.min(q.x, box.x1));
          const cy = Math.max(box.y0, Math.min(q.y, box.y1));
          placed.leader = { x1: q.x, y1: q.y, x2: cx, y2: cy };
        }
        break;
      }
      if (placed) break;
    }
    if (placed) out.push(placed);
  }
  return out;
}
