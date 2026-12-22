// Project versions (0.22): named snapshots of the whole project, saved inside the .gstat file.
import { edit, useStore } from './store';
import { newId } from './ids';
import type { Project, ProjectVersion } from './types';

export function snapshot(p: Project): string {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { versions, audit, ...rest } = p;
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
    const log = d.audit;
    for (const k of Object.keys(d) as (keyof Project)[]) if (k !== 'versions' && k !== 'audit') delete (d as Partial<Project>)[k];
    Object.assign(d, snap, { versions: keep, title: p.title, audit: log });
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

/** What differs between a saved version and the project now, as plain lines (0.23). */
export function diffVersion(v: ProjectVersion, now: Project): string[] {
  let old: Project;
  try {
    old = JSON.parse(v.data) as Project;
  } catch {
    return ['This version cannot be read.'];
  }
  const out: string[] = [];
  const names = <T extends { name: string }>(o: Record<string, T> | undefined) => o ?? {};
  const sheets = (kind: string, a: Record<string, { name: string }>, b: Record<string, { name: string }>) => {
    for (const id of Object.keys(b)) if (!a[id]) out.push(`New ${kind}: ${b[id].name}`);
    for (const id of Object.keys(a)) if (!b[id]) out.push(`Deleted ${kind}: ${a[id].name}`);
    for (const id of Object.keys(a)) if (b[id] && a[id].name !== b[id].name) out.push(`Renamed ${kind}: ${a[id].name} → ${b[id].name}`);
  };
  sheets('data table', names(old.tables), names(now.tables));
  for (const id of Object.keys(now.tables)) {
    const a = old.tables?.[id];
    const b = now.tables[id];
    if (!a) continue;
    let cells = 0;
    const n = Math.max(a.dataSets.length, b.dataSets.length);
    for (let i = 0; i < n; i++) {
      const da = a.dataSets[i];
      const db = b.dataSets[i];
      if (!da || !db) continue;
      const subs = Math.max(da.sub.length, db.sub.length);
      for (let k = 0; k < subs; k++) {
        const ca = da.sub[k] ?? [];
        const cb = db.sub[k] ?? [];
        for (let r = 0; r < Math.max(ca.length, cb.length); r++) if ((ca[r] ?? null) !== (cb[r] ?? null)) cells++;
      }
      const ta = da.text ?? [];
      const tb = db.text ?? [];
      for (let r = 0; r < Math.max(ta.length, tb.length); r++) if ((ta[r] ?? null) !== (tb[r] ?? null)) cells++;
    }
    const parts: string[] = [];
    if (cells) parts.push(`${cells} value${cells === 1 ? '' : 's'} changed`);
    if (a.dataSets.length !== b.dataSets.length) parts.push(`${a.dataSets.length} → ${b.dataSets.length} data sets`);
    const xa = a.x ?? [];
    const xb = b.x ?? [];
    let xc = 0;
    for (let r = 0; r < Math.max(xa.length, xb.length); r++) if ((xa[r] ?? null) !== (xb[r] ?? null)) xc++;
    if (xc) parts.push(`${xc} X value${xc === 1 ? '' : 's'} changed`);
    if (a.rowCount !== b.rowCount) parts.push(`${a.rowCount} → ${b.rowCount} rows`);
    if (JSON.stringify(a.dataSets.map((d) => d.excluded ?? null)) !== JSON.stringify(b.dataSets.map((d) => d.excluded ?? null))) parts.push('excluded values changed');
    if (parts.length) out.push(`${b.name}: ${parts.join(', ')}`);
  }
  sheets('analysis', names(old.analyses), names(now.analyses));
  for (const id of Object.keys(now.analyses)) {
    const a = old.analyses?.[id];
    const b = now.analyses[id];
    if (a && JSON.stringify(a.params) !== JSON.stringify(b.params)) out.push(`${b.name}: settings changed`);
  }
  sheets('graph', names(old.graphs), names(now.graphs));
  for (const id of Object.keys(now.graphs)) {
    const a = old.graphs?.[id];
    if (a && JSON.stringify(a) !== JSON.stringify(now.graphs[id])) out.push(`${now.graphs[id].name}: graph formatting changed`);
  }
  sheets('layout', names(old.layouts as Record<string, { name: string }> | undefined), names(now.layouts as Record<string, { name: string }> | undefined));
  return out.length ? out : ['No differences.'];
}
