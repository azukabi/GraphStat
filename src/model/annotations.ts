// Saved annotations (0.29): a named set of drawings kept between projects, so a note, an arrow or a
// bracket drawn once can be dropped onto any other graph.
import type { Drawing, Graph } from './types';

export interface SavedAnnotation {
  id: string;
  name: string;
  saved: string; // ISO date
  drawings: Drawing[];
}

const KEY = 'gs.annotations';

function store(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadAnnotations(): SavedAnnotation[] {
  const raw = store()?.getItem(KEY);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? (list as SavedAnnotation[]).filter((a) => a && typeof a.name === 'string' && Array.isArray(a.drawings)) : [];
  } catch {
    return [];
  }
}

function write(list: SavedAnnotation[]) {
  store()?.setItem(KEY, JSON.stringify(list));
}

const newId = () => `an${Math.random().toString(36).slice(2, 10)}`;

/** Saves drawings under a name, replacing any set already saved under it. */
export function saveAnnotation(name: string, drawings: Drawing[]): SavedAnnotation[] {
  const clean = name.trim();
  if (!clean || !drawings.length) return loadAnnotations();
  const list = loadAnnotations().filter((a) => a.name !== clean);
  list.unshift({ id: newId(), name: clean, saved: new Date().toISOString(), drawings: drawings.map((d) => ({ ...d })) });
  write(list.slice(0, 60));
  return loadAnnotations();
}

export function deleteAnnotation(id: string): SavedAnnotation[] {
  write(loadAnnotations().filter((a) => a.id !== id));
  return loadAnnotations();
}

export function renameAnnotation(id: string, name: string): SavedAnnotation[] {
  const clean = name.trim();
  if (!clean) return loadAnnotations();
  write(loadAnnotations().map((a) => (a.id === id ? { ...a, name: clean } : a)));
  return loadAnnotations();
}

/** Copies of the saved drawings, with fresh ids and shifted by (dx, dy) so they do not land on top of each other. */
export function annotationCopies(a: SavedAnnotation, dx = 0, dy = 0): Drawing[] {
  return a.drawings.map((d) => ({
    ...d,
    id: newId(),
    x: d.x + dx,
    y: d.y + dy,
    ...(d.x2 === undefined ? {} : { x2: d.x2 + dx }),
    ...(d.y2 === undefined ? {} : { y2: d.y2 + dy }),
  }));
}

/** Drops a saved set onto a graph. */
export function addAnnotationTo(g: Graph, a: SavedAnnotation, dx = 0, dy = 0): Drawing[] {
  const copies = annotationCopies(a, dx, dy);
  g.drawings = [...(g.drawings ?? []), ...copies];
  return copies;
}

/** A short line for the list: what the set holds. */
export function annotationSummary(a: SavedAnnotation): string {
  const counts = new Map<string, number>();
  a.drawings.forEach((d) => counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1));
  const parts = [...counts.entries()].map(([k, n]) => `${n} ${k}${n === 1 ? '' : k === 'arc' ? 's' : 's'}`);
  const text = a.drawings.find((d) => (d.text ?? d.label ?? '').trim());
  const sample = (text?.text ?? text?.label ?? '').trim();
  return parts.join(', ') + (sample ? ` — “${sample.length > 30 ? `${sample.slice(0, 30)}…` : sample}”` : '');
}
