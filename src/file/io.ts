import { migrateAnalysis } from '../model/analyses';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Project } from '../model/types';
import { loadProject, markSaved, openDialog, showToast, useStore } from '../model/store';
import { readPrism, readPzfxBytes } from './prismFiles';
import { forgetResults } from '../stats/engine';
import { onPrefs, prefs } from '../model/prefs';

const MAGIC = 'graph-stat-project';

export function serialize(project: Project): Uint8Array {
  const manifest = { kind: MAGIC, formatVersion: project.formatVersion, savedAt: new Date().toISOString() };
  return zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'project.json': strToU8(JSON.stringify(project)),
  });
}

export function deserialize(bytes: Uint8Array): Project {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This is not a Graph stat project file.');
  }
  const manifest = files['manifest.json'] && JSON.parse(strFromU8(files['manifest.json']));
  if (!manifest || manifest.kind !== MAGIC) throw new Error('This is not a Graph stat project file.');
  if (manifest.formatVersion > 1) throw new Error('This project was saved by a newer version of Graph stat. Please update the app.');
  const project = JSON.parse(strFromU8(files['project.json'])) as Project;
  for (const a of Object.values(project.analyses ?? {})) migrateAnalysis(a);
  return migrate(project);
}

function migrate(p: Project): Project {
  // Version 1 is the first format. Later versions add a step here per format change.
  for (const g of Object.values(p.graphs ?? {})) {
    if (g.schema === undefined) {
      // Before 0.5, box plots, violins and floating bars never showed the points.
      if (['box', 'violin', 'floating'].includes(g.type)) for (const f of Object.values(g.formats)) f.showSymbols = false;
      g.schema = 5;
    }
  }
  return p;
}

function titleFromPath(p: string): string {
  const name = p.split(/[\\/]/).pop() || p;
  return name.replace(/\.gstat$/i, '');
}

/** True for files that Open adds to the current project instead of replacing it (Prism files). */
export const isPrismPath = (p: string) => /\.(prism|pzfx)$/i.test(p);

/** Read a Prism .prism or .pzfx file and show the import dialog for its tables. */
export function importPrismBytes(name: string, bytes: Uint8Array) {
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b; // 'PK': a zip, whatever the extension says
  const data = zipped ? readPrism(bytes) : readPzfxBytes(bytes);
  if (!data.tables.length && !data.results.length) throw new Error(`No data tables with values were found in ${name}.`);
  openDialog({ kind: 'prismImport', fileName: name, data });
}

export async function openPath(path: string) {
  if (isPrismPath(path)) {
    try {
      importPrismBytes(path.split(/[\\/]/).pop() || path, await window.gs.readFile(path));
    } catch (e) {
      showToast(`Could not read the Prism file: ${(e as Error).message}`, 'error');
    }
    return;
  }
  try {
    const bytes = await window.gs.readFile(path);
    const project = deserialize(bytes);
    project.title = titleFromPath(path);
    forgetResults();
    loadProject(project, path);
  } catch (e) {
    showToast(`Could not open the project: ${(e as Error).message}`, 'error');
  }
}

/** File > Open: a Graph stat project replaces the open one (after asking to save); a Prism file is imported into it. */
export async function openWithDialog(guard: () => Promise<boolean> = async () => true) {
  const p = await window.gs.openDialog();
  if (!p) return;
  if (!isPrismPath(p) && !(await guard())) return;
  await openPath(p);
}

export async function save(asNew = false): Promise<boolean> {
  const { project, filePath } = useStore.getState();
  let target = asNew ? null : filePath;
  if (!target) {
    target = await window.gs.saveDialog(`${project.title || 'Untitled'}.gstat`);
    if (!target) return false;
  }
  try {
    const title = titleFromPath(target);
    const toSave = { ...project, title };
    await window.gs.writeFile(target, serialize(toSave));
    useStore.setState((s) => ({ project: { ...s.project, title } }));
    markSaved(target);
    await window.gs.autosaveClear(project.id);
    showToast(`Saved ${title}`);
    return true;
  } catch (e) {
    showToast(`Could not save: ${(e as Error).message}`, 'error');
    return false;
  }
}

// ---------- autosave ----------
let autosaveTimer: ReturnType<typeof setInterval> | null = null;

export function startAutosave() {
  if (autosaveTimer) clearInterval(autosaveTimer);
  autosaveTimer = null;
  if (!autosaveHooked) {
    autosaveHooked = true;
    onPrefs(() => startAutosave());
  }
  const sec = prefs().autosaveSec;
  if (!sec) return;
  autosaveTimer = setInterval(async () => {
    const { project, dirty } = useStore.getState();
    if (!dirty || project.order.length === 0) return;
    try {
      await window.gs.autosaveWrite(project.id, serialize(project));
    } catch {
      /* a failed autosave must never interrupt work */
    }
  }, Math.max(10, sec) * 1000);
}
let autosaveHooked = false;

export async function recoverable(): Promise<{ id: string; mtime: number } | null> {
  const list = await window.gs.autosaveList();
  return list[0] ?? null;
}

export async function recover(id: string) {
  const bytes = await window.gs.autosaveRead(id);
  const project = deserialize(bytes);
  forgetResults();
  loadProject(project, null);
  useStore.setState({ dirty: true });
}

export async function discardRecovery(id: string) {
  await window.gs.autosaveClear(id);
}
