// 0.28: draw a box around points on a graph to find the rows they came from, label them, or leave
// them out of the analyses. The points carry their data set, row and (where replicates are drawn)
// their column, so the box only has to be matched against what is on screen.
import { edit } from '../model/store';
import type { Id } from '../model/types';

export interface PointRef {
  ds: string;
  row: number;
  sub?: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Every drawn point whose middle falls inside the box, in screen coordinates. */
export function pointsInBox(root: Element, box: Box): PointRef[] {
  const out: PointRef[] = [];
  const seen = new Set<string>();
  root.querySelectorAll('.gs-point[data-ds][data-row]').forEach((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx < box.left || cx > box.right || cy < box.top || cy > box.bottom) return;
    const ds = el.getAttribute('data-ds') ?? '';
    const row = Number(el.getAttribute('data-row'));
    const subAttr = el.getAttribute('data-sub');
    const sub = subAttr === null || subAttr === '' ? undefined : Number(subAttr);
    if (!ds || !Number.isFinite(row)) return;
    const key = `${ds}:${row}:${sub ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ds, row, sub });
  });
  return out;
}

/** Leave the picked values out of the analyses and the graphs; they stay in the table. */
export function excludePoints(tableId: Id, refs: PointRef[]) {
  edit('Exclude points', (p) => {
    const t = p.tables[tableId];
    if (!t) return;
    for (const ref of refs) {
      const ds = t.dataSets.find((d) => d.id === ref.ds);
      if (!ds) continue;
      const subs = ref.sub === undefined ? ds.sub.map((_, i) => i) : [ref.sub];
      for (const sub of subs) {
        if (ds.sub[sub]?.[ref.row] === null || ds.sub[sub]?.[ref.row] === undefined) continue;
        const key = `${sub}:${ref.row}`;
        if (!ds.excluded.includes(key)) ds.excluded.push(key);
      }
    }
  });
}

/** Write a label beside each picked point: its row title, or the row number when it has none. */
export function labelPoints(graphId: Id, tableId: Id, refs: PointRef[]) {
  edit('Label points', (p) => {
    const g = p.graphs[graphId];
    const t = p.tables[tableId];
    if (!g || !t) return;
    g.pointFormats = g.pointFormats ?? {};
    for (const ref of refs) {
      const title = t.rowTitles[ref.row];
      const text = title && String(title).trim() ? String(title) : `Row ${ref.row + 1}`;
      g.pointFormats[`${ref.ds}:${ref.row}`] = { ...(g.pointFormats[`${ref.ds}:${ref.row}`] ?? {}), label: text };
    }
  });
}

/** Take the labels off the picked points. */
export function unlabelPoints(graphId: Id, refs: PointRef[]) {
  edit('Remove point labels', (p) => {
    const g = p.graphs[graphId];
    if (!g?.pointFormats) return;
    for (const ref of refs) {
      const key = `${ref.ds}:${ref.row}`;
      const f = g.pointFormats[key];
      if (!f) continue;
      const { label, ...rest } = f;
      void label;
      if (Object.keys(rest).length) g.pointFormats[key] = rest;
      else delete g.pointFormats[key];
    }
  });
}

/** What to say about a set of picked points: how many, and which rows. */
export function describePoints(refs: PointRef[], rowTitles: (string | null)[]): string {
  if (!refs.length) return 'No points in the box';
  const rows = [...new Set(refs.map((r) => r.row))].sort((a, b) => a - b);
  const names = rows.slice(0, 4).map((r) => (rowTitles[r] && String(rowTitles[r]).trim() ? String(rowTitles[r]) : `row ${r + 1}`));
  const more = rows.length > names.length ? ` and ${rows.length - names.length} more` : '';
  return `${refs.length} point${refs.length === 1 ? '' : 's'} from ${names.join(', ')}${more}`;
}
