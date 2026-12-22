import { useStore } from '../model/store';
import { graphTable } from '../model/table';
import { graphSvg } from './export';

let depth = 0;
const cache = new Map<string, { key: unknown; url: string; w: number; h: number }>();

/** Another graph of the project drawn as a picture, for an inset (0.17). Redrawn when that graph or its data change. */
export function insetPicture(graphId: string): { url: string; w: number; h: number } | null {
  const p = useStore.getState().project;
  const g = p.graphs[graphId];
  if (!g || depth > 1) return null;
  const t = graphTable(p.tables, g);
  if (!t) return null;
  const key = [g, t, useStore.getState().results];
  const hit = cache.get(graphId);
  if (hit && (hit.key as unknown[]).every((v, i) => v === key[i])) return hit;
  depth++;
  try {
    const { svg, width, height } = graphSvg(g, t);
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const out = { key, url, w: width, h: height };
    cache.set(graphId, out);
    return out;
  } finally {
    depth--;
  }
}
