// Project versions (0.22): named snapshots of the whole project, saved inside the .gstat file.
import { edit, useStore } from './store';
import { newId } from './ids';
import type { Project, ProjectVersion } from './types';

export function snapshot(p: Project): string {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { versions, ...rest } = p;
  return JSON.stringify(rest);
}

export function saveVersion(name: string) {
  const p = useStore.getState().project;
  const v: ProjectVersion = { id: newId(), name: name.trim() || `Version ${(p.versions?.length ?? 0) + 1}`, at: Date.now(), data: snapshot(p) };
  edit(`Save version ${v.name}`, (d) => {
    d.versions = [...(d.versions ?? []), v];
  });
  return v;
}

/** Bring back a saved version. The current state is saved first as "Before restoring …", so nothing is lost; Undo also works. */
export function restoreVersion(id: string) {
  const p = useStore.getState().project;
  const v = p.versions?.find((x) => x.id === id);
  if (!v) return;
  const before: ProjectVersion = { id: newId(), name: `Before restoring “${v.name}”`, at: Date.now(), data: snapshot(p) };
  const snap = JSON.parse(v.data) as Omit<Project, 'versions'>;
  edit(`Restore version ${v.name}`, (d) => {
    const keep = [...(d.versions ?? []), before];
    for (const k of Object.keys(d) as (keyof Project)[]) if (k !== 'versions') delete (d as Partial<Project>)[k];
    Object.assign(d, snap, { versions: keep, title: p.title });
  });
}

export function deleteVersion(id: string) {
  edit('Delete version', (d) => {
    d.versions = (d.versions ?? []).filter((x) => x.id !== id);
  });
}

/** What changed between a version and now, in sheet counts. */
export function versionSummary(v: ProjectVersion): string {
  try {
    const s = JSON.parse(v.data) as Project;
    const n = (o: object | undefined) => Object.keys(o ?? {}).length;
    return `${n(s.tables)} tables, ${n(s.analyses)} analyses, ${n(s.graphs)} graphs`;
  } catch {
    return '';
  }
}
