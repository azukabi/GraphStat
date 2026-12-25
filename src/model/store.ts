import type { PrismImport } from '../file/prismFiles';
import type { ImportedFile } from '../file/importData';
import { create } from 'zustand';
import { applyPatches, enablePatches, produce, produceWithPatches, type Patch, type Draft } from 'immer';
import type { AnalysisResult, Id, Project, SheetKind } from './types';
import { newId } from './ids';
import { refreshFormulas } from './dataTools';
import { syncAutoTitles } from './units';
import { syncPanelLetters } from '../graph/figureCheck';

enablePatches();

interface UndoStep {
  label: string;
  patches: Patch[];
  inverse: Patch[];
}

export interface ResultState {
  status: 'running' | 'ok' | 'error' | 'stale';
  result?: AnalysisResult;
  error?: string;
}

export type Dialog =
  | { kind: 'newTable' }
  | { kind: 'dataTools'; tool: 'formula' | 'bin' | 'reshape' | 'merge'; tableId: Id | null }
  | { kind: 'dates'; tableId: Id | null }
  | { kind: 'sheets' }
  | { kind: 'projectCheck' }
  | { kind: 'caption'; sheetId: Id }
  | { kind: 'annotations'; graphId?: Id }
  | { kind: 'writeup' }
  | { kind: 'bigFile' }
  | { kind: 'reanalyse' }
  | { kind: 'smallMultiples' }
  | { kind: 'journalTable' }
  | { kind: 'rowFilter'; analysisId?: Id; graphId?: Id }
  | { kind: 'numbering' }
  | { kind: 'compare' }
  | { kind: 'rscript'; analysisId?: string }
  | { kind: 'cellTint'; tableId?: string }
  | { kind: 'summarise'; tableId?: string }
  | { kind: 'graphStyle2'; graphId: Id }
  | { kind: 'startTemplate' }
  | { kind: 'workflow'; tableId?: Id }
  | { kind: 'analyze'; tableId?: Id; pick?: string }
  | { kind: 'params'; analysisId?: Id; draft?: { type: string; tableId: Id; dataSetIds: Id[]; also?: Id[]; params?: Record<string, unknown> } }
  | { kind: 'graphType'; graphId: Id }
  | { kind: 'formatGraph'; graphId: Id; dataSetId?: Id; tab?: 'appearance' | 'sets' | 'settings' | 'annotations' | 'colors' | 'stars' }
  | { kind: 'pairwise'; graphId: Id; tab?: 'appearance' | 'comparisons' }
  | { kind: 'colorScheme'; graphId: Id }
  | { kind: 'defineScheme'; graphId: Id }
  | { kind: 'formatPoint'; graphId: Id; dataSetId: Id; row: number }
  | { kind: 'formatPoints'; tableId: Id; points: { dataSetId: Id; row: number }[] }
  | { kind: 'insetGraph'; graphId: Id }
  | { kind: 'history' }
  | { kind: 'search' }
  | { kind: 'graphTemplates'; graphId: Id }
  | { kind: 'dataChecks'; tableId: Id | null }
  | { kind: 'shortcuts' }
  | { kind: 'import'; file: ImportedFile }
  | { kind: 'formatAxes'; graphId: Id; tab?: 'frame' | 'x' | 'y' | 'y2' | 'titles' }
  | { kind: 'export'; graphId: Id }
  | { kind: 'newGraph' }
  | { kind: 'drawing'; graphId: Id; drawingId: string }
  | { kind: 'magic'; graphId: Id }
  | { kind: 'formatTable'; tableId: Id }
  | { kind: 'replaceDataSet'; graphId: Id; dataSetId: Id }
  | { kind: 'prefs' }
  | { kind: 'saveTemplate' }
  | { kind: 'fromTemplate' }
  | { kind: 'saveMethod'; tableId: Id }
  | { kind: 'applyMethod'; tableId: Id }
  | { kind: 'findReplace'; tableId: Id | null }
  | { kind: 'power' }
  | { kind: 'graphStyles'; graphId: Id }
  | { kind: 'prismImport'; fileName: string; data: PrismImport }
  | { kind: 'plate' }
  | { kind: 'whichTest' }
  | { kind: 'palette' }
  | { kind: 'pasteSpecial' }
  | { kind: 'cleaning'; tableId: Id | null }
  | { kind: 'versions' }
  | { kind: 'audit' }
  | { kind: 'help'; page?: string }
  | { kind: 'elisa' }
  | { kind: 'assay'; type: import('./types').AnalysisType }
  | { kind: 'figureCheck'; layoutId: Id }
  | { kind: 'importFolder'; folder: string; files: ImportedFile[]; more: number }
  | { kind: 'summary' }
  | { kind: 'gallery' }
  | null;

/** The Draw and Write tools: select moves and edits objects, the others add one. */
/** 'select', or the id of a tool in DRAW_PRESETS (src/model/drawPresets.ts). */
export type DrawTool = string;

interface State {
  project: Project;
  filePath: string | null;
  dirty: boolean;
  active: Id | null;
  undo: UndoStep[];
  redo: UndoStep[];
  results: Record<Id, ResultState>;
  engine: { status: 'loading' | 'ready' | 'error'; message?: string };
  dialog: Dialog;
  toast: { text: string; kind: 'info' | 'error'; at: number } | null;
  tool: DrawTool;
  /** The selected text box, line or shape on a graph. */
  /** The selected drawings: id is the one last clicked, ids every selected one (when more than one). */
  drawSel: { graphId: Id; id: string; ids?: string[] } | null;
  /** Snap drawings to a 10 px grid while they are drawn or moved. */
  snap: boolean;
  /** Rulers above and left of the graph, where guide lines are dragged from. */
  rulers: boolean;
  /** Colour-blind check: graphs drawn as seen with this colour vision (not saved). */
  cvd: 'none' | 'deutan' | 'protan' | 'tritan' | 'gray';
  /** Rows lit up in a data table, after picking points on a graph (0.28; not saved). */
  picked: { tableId: Id; rows: number[] } | null;
  /** The Learn panel (0.34): null when it is closed, lessonId '' for the list of lessons. */
  learn: { lessonId: string; step: number } | null;
}

export function emptyProject(): Project {
  return { formatVersion: 1, id: newId(), title: 'Untitled', tables: {}, analyses: {}, graphs: {}, order: [] };
}

export const useStore = create<State>(() => ({
  project: emptyProject(),
  filePath: null,
  dirty: false,
  active: null,
  undo: [],
  redo: [],
  results: {},
  engine: { status: 'loading' },
  dialog: null,
  toast: null,
  tool: 'select',
  drawSel: null,
  snap: typeof localStorage !== 'undefined' && localStorage.getItem('gs.snap') === '1',
  rulers: typeof localStorage !== 'undefined' && localStorage.getItem('gs.rulers') === '1',
  cvd: 'none',
  picked: null,
  learn: null,
}));

/** Open the Learn panel: with no lesson, on the list of lessons. */
export function openLearn(lessonId = '') {
  set({ learn: { lessonId, step: 0 } });
}

export function closeLearn() {
  set({ learn: null });
}

/** Light up these rows of a data table, or clear the lighting with null. */
export function setPicked(picked: { tableId: Id; rows: number[] } | null) {
  set({ picked });
}

export function setTool(tool: DrawTool) {
  set({ tool });
}

export function selectDrawing(sel: { graphId: Id; id: string; ids?: string[] } | null) {
  set({ drawSel: sel && sel.ids && sel.ids.length < 2 ? { graphId: sel.graphId, id: sel.id } : sel });
}

/** Every selected drawing's id. */
export function selectedIds(sel: { id: string; ids?: string[] } | null | undefined): string[] {
  return sel ? (sel.ids?.length ? sel.ids : [sel.id]) : [];
}

export const SNAP_GRID = 10;

export function setSnap(on: boolean) {
  localStorage.setItem('gs.snap', on ? '1' : '0');
  set({ snap: on });
}

const get = useStore.getState;
const set = useStore.setState;

/** Change the project as one undoable step. */
export function edit(label: string, recipe: (p: Draft<Project>) => void) {
  const [next, patches, inverse] = produceWithPatches(get().project, (p) => {
    recipe(p);
    // Formula columns (0.19) follow the columns they are computed from, in the same undo step.
    for (const t of Object.values(p.tables)) if (t.dataSets.some((d) => d.formula)) refreshFormulas(t as Project['tables'][string]);
    syncAutoTitles(p.graphs as Project['graphs'], p.tables as Project['tables']);
    if (p.layouts) syncPanelLetters(p.layouts as NonNullable<Project['layouts']>);
  });
  if (!patches.length) return;
  set((s) => ({
    project: withAudit(next, patches, label),
    dirty: true,
    undo: [...s.undo.slice(-199), { label, patches, inverse }],
    redo: [],
  }));
}

export function undo() {
  const s = get();
  const step = s.undo[s.undo.length - 1];
  if (!step) return;
  const project = withAudit(applyPatches(s.project, step.inverse), step.inverse, `Undo: ${step.label}`);
  set({ project, undo: s.undo.slice(0, -1), redo: [...s.redo, step], dirty: true, active: fixActive(project, s.active) });
}

export function redo() {
  const s = get();
  const step = s.redo[s.redo.length - 1];
  if (!step) return;
  const project = withAudit(applyPatches(s.project, step.patches), step.patches, `Redo: ${step.label}`);
  set({ project, redo: s.redo.slice(0, -1), undo: [...s.undo, step], dirty: true, active: fixActive(project, s.active) });
}

/** Add a line to the data change log when a step changed a data table (0.23). */
export function withAudit(p: Project, patches: Patch[], label: string): Project {
  const ids = new Set<string>();
  for (const pt of patches) if (pt.path[0] === 'tables' && typeof pt.path[1] === 'string') ids.add(pt.path[1]);
  if (!ids.size) return p;
  const names = [...ids].map((id) => p.tables[id]?.name ?? '(deleted table)');
  const now = Date.now();
  return produce(p, (d) => {
    const log = (d.audit ??= []);
    const last = log[log.length - 1];
    // Typing into one cell after another makes one line per second at most.
    if (last && last.what === label && now - last.at < 1500 && last.tables.join() === names.join()) last.at = now;
    else log.push({ at: now, what: label, tables: names });
    if (log.length > 5000) log.splice(0, log.length - 5000);
  });
}

function fixActive(p: Project, active: Id | null): Id | null {
  if (active && p.order.includes(active)) return active;
  return p.order[0] ?? null;
}

/**
 * Open a project. Results saved with it are shown straight away (0.26); the engine checks their
 * inputs and runs again only the analyses whose data or settings have changed since.
 */
export function loadProject(project: Project, filePath: string | null, saved?: Record<Id, { key: string; result: AnalysisResult }>) {
  const results: Record<Id, ResultState> = {};
  const keys: Record<Id, string> = {};
  for (const [id, r] of Object.entries(saved ?? {})) {
    if (!project.analyses[id] || !r?.result || !r.key) continue;
    results[id] = { status: 'ok', result: r.result };
    keys[id] = r.key;
  }
  set({ project, filePath, dirty: false, undo: [], redo: [], results, active: project.order[0] ?? null, dialog: null });
  if (Object.keys(keys).length) void import('../stats/engine').then((m) => m.seedResults(keys));
}

export function setActive(id: Id | null) {
  set({ active: id });
}

export function openDialog(dialog: Dialog) {
  set({ dialog });
}

export function closeDialog() {
  set({ dialog: null });
}

export function showToast(text: string, kind: 'info' | 'error' = 'info') {
  set({ toast: { text, kind, at: Date.now() } });
}

export function setResult(id: Id, r: ResultState) {
  set((s) => ({ results: { ...s.results, [id]: r } }));
}

export function setEngine(engine: State['engine']) {
  set({ engine });
}

export function markSaved(filePath: string) {
  set({ filePath, dirty: false });
}

export function sheetKind(p: Project, id: Id): SheetKind | null {
  if (p.tables[id]) return 'table';
  if (p.analyses[id]) return 'analysis';
  if (p.graphs[id]) return 'graph';
  if (p.layouts?.[id]) return 'layout';
  if (p.infos?.[id]) return 'info';
  if (p.scripts?.[id]) return 'script';
  return null;
}

export function sheetName(p: Project, id: Id): string {
  return p.tables[id]?.name ?? p.analyses[id]?.name ?? p.graphs[id]?.name ?? p.layouts?.[id]?.name ?? p.infos?.[id]?.name ?? p.scripts?.[id]?.name ?? '';
}

/** Remove a sheet and everything that depends on it. */
export function deleteSheet(id: Id) {
  const p = get().project;
  const kind = sheetKind(p, id);
  if (!kind) return;
  edit(`Delete ${sheetName(p, id)}`, (d) => {
    const remove = new Set<Id>([id]);
    if (kind === 'table') {
      for (const a of Object.values(d.analyses)) if (a.tableId === id) remove.add(a.id);
      for (const g of Object.values(d.graphs)) if (g.tableId === id) remove.add(g.id);
    }
    for (const r of remove) {
      delete d.tables[r];
      delete d.analyses[r];
      delete d.graphs[r];
      if (d.layouts) delete d.layouts[r];
      if (d.infos) delete d.infos[r];
      if (d.scripts) delete d.scripts[r];
      if (d.notes) delete d.notes[r];
    }
    // Layouts keep their place but lose any graph that was deleted.
    for (const l of Object.values(d.layouts ?? {})) l.items = l.items.filter((it) => !(it.kind === 'graph' && it.graphId && remove.has(it.graphId)));
    d.order = d.order.filter((x) => !remove.has(x));
  });
  const s = get();
  set({ active: fixActive(s.project, s.active) });
}
