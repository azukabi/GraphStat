import { useState } from 'react';

/** Deep copy that also works on immer drafts (structuredClone cannot copy a draft proxy). */
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
import { Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import type { Axis, Graph, Id } from '../../model/types';

/** What Match Graphs can copy from the example graph. */
export const MAGIC_PARTS = [
  { id: 'type', label: 'Graph type and the appearance of data sets (symbols, bars, error bars, lines)' },
  { id: 'colors', label: 'Color scheme' },
  { id: 'ranges', label: 'Axis ranges and tick spacing' },
  { id: 'axes', label: 'Axis appearance: scale, ticks, numbering and direction' },
  { id: 'titles', label: 'Axis titles and graph title' },
  { id: 'fonts', label: 'Fonts and text sizes' },
  { id: 'frame', label: 'Frame, gridlines, colors of axes and background' },
  { id: 'size', label: 'Size of the graph (plot height, width and spacing)' },
  { id: 'drawings', label: 'Text, lines and shapes drawn on the graph' },
  { id: 'points', label: 'Formatting of single points (Format This Point), matched by data set position and row' },
  { id: 'legend', label: 'Legend position' },
] as const;
export type MagicPart = (typeof MAGIC_PARTS)[number]['id'];

const RANGE_KEYS: (keyof Axis)[] = ['min', 'max', 'tick', 'minorTicks'];
const AXIS_KEYS: (keyof Axis)[] = ['scale', 'decimals', 'tickDirection', 'labelAngle', 'direction', 'tickLength', 'numbering', 'numberFormat', 'thousands', 'prefix', 'suffix', 'extraTicks'];
const FONT_AXIS_KEYS: (keyof Axis)[] = ['fontSize', 'titleSize', 'titleBold', 'titleItalic', 'numberBold'];
const TYPE_KEYS: (keyof Graph)[] = ['type', 'center', 'error', 'whiskers', 'violinExtent', 'scatterLayout', 'barWidthPct', 'baseline', 'baselineAt', 'annotations', 'xyPoints', 'showFits', 'missing', 'identityLine', 'showLegend', 'direction', 'heatColors'];
const FRAME_KEYS: (keyof Graph)[] = ['frame', 'gridY', 'axisColor', 'axisWidth', 'plotBg', 'pageBg', 'hideAxes', 'majorGrid', 'minorGrid', 'gridColor', 'gridWidth', 'gridPattern'];
const SIZE_KEYS: (keyof Graph)[] = ['plotHeight', 'columnWidth', 'plotWidth'];

function copyKeys<T extends object>(to: T, from: T, keys: (keyof T)[]) {
  for (const k of keys) {
    const v = from[k];
    if (v === undefined) delete to[k];
    else to[k] = clone(v);
  }
}

/** Copy the chosen parts of `ex` onto `g`. Data set formats are matched by position. */
export function applyMagic(g: Graph, ex: Graph, parts: Set<MagicPart>, sameKind = true) {
  if (parts.has('type')) {
    // Graph types belong to one kind of table, so only the data set formats cross over.
    if (sameKind) copyKeys(g, ex, TYPE_KEYS);
    g.dataSetIds.forEach((id, i) => {
      const src = ex.formats[ex.dataSetIds[i % Math.max(1, ex.dataSetIds.length)]];
      if (!src) return;
      const keepColor = !parts.has('colors') && g.formats[id] ? { color: g.formats[id].color, barFill: g.formats[id].barFill, barBorder: g.formats[id].barBorder } : {};
      g.formats[id] = { ...clone(src), ...keepColor };
    });
  }
  if (parts.has('colors')) {
    g.colorScheme = ex.colorScheme;
    g.dataSetIds.forEach((id, i) => {
      const src = ex.formats[ex.dataSetIds[i % Math.max(1, ex.dataSetIds.length)]];
      const f = g.formats[id];
      if (!src || !f) return;
      f.color = src.color;
      f.barFill = src.barFill;
      f.barBorder = src.barBorder;
      f.errorColor = src.errorColor;
      if (src.symbolBorderColor !== undefined) f.symbolBorderColor = src.symbolBorderColor;
      if (src.lineColor !== undefined) f.lineColor = src.lineColor;
    });
  }
  const axes: ('x' | 'y' | 'y2')[] = ['x', 'y', 'y2'];
  for (const a of axes) {
    const from = ex[a];
    if (!from) continue;
    if (!g[a]) {
      if (a !== 'y2') continue;
      g.y2 = clone(from);
      continue;
    }
    const to = g[a]!;
    if (parts.has('ranges')) copyKeys(to, from, RANGE_KEYS);
    if (parts.has('axes')) copyKeys(to, from, AXIS_KEYS);
    if (parts.has('fonts')) copyKeys(to, from, FONT_AXIS_KEYS);
    if (parts.has('titles')) to.title = from.title;
  }
  if (parts.has('titles')) {
    g.title = ex.title;
    g.showTitle = ex.showTitle;
  }
  if (parts.has('fonts')) copyKeys(g, ex, ['font', 'titleSize', 'titleBold', 'titleItalic']);
  if (parts.has('frame')) copyKeys(g, ex, FRAME_KEYS);
  if (parts.has('size')) copyKeys(g, ex, SIZE_KEYS);
  if (parts.has('drawings')) g.drawings = clone(ex.drawings ?? []);
  if (parts.has('points')) {
    // The example's point formats move to the data set in the same position, on the same row.
    const out: NonNullable<Graph['pointFormats']> = {};
    for (const [key, pf] of Object.entries(ex.pointFormats ?? {})) {
      const cut = key.lastIndexOf(':');
      const i = ex.dataSetIds.indexOf(key.slice(0, cut));
      const target = i >= 0 ? g.dataSetIds[i] : undefined;
      if (target) out[`${target}:${key.slice(cut + 1)}`] = clone(pf);
    }
    g.pointFormats = out;
  }
  if (parts.has('legend')) {
    if (ex.legendPos) g.legendPos = clone(ex.legendPos);
    else delete g.legendPos;
  }
}

/**
 * Match Graphs: make graphs consistent. The graph that is showing is the example; tick the graphs to
 * change and the parts of the example to copy onto them.
 */
export function MagicDialog({ graphId }: { graphId: Id }) {
  const project = useStore((s) => s.project);
  const [exampleId, setExampleId] = useState<Id>(graphId);
  const example = project.graphs[exampleId];
  const kindOf = (g: Graph) => project.tables[g.tableId]?.kind;
  const others = Object.values(project.graphs).filter((g) => g.id !== exampleId);
  const sameKind = others.filter((g) => example && kindOf(g) === kindOf(example));
  const [targets, setTargets] = useState<Set<Id>>(() => new Set(sameKind.map((g) => g.id)));
  const [parts, setParts] = useState<Set<MagicPart>>(() => new Set<MagicPart>(['type', 'colors', 'axes', 'fonts', 'frame', 'size']));
  if (!example) return null;
  const toggle = <T,>(set: Set<T>, v: T, on: boolean) => {
    const n = new Set(set);
    if (on) n.add(v);
    else n.delete(v);
    return n;
  };
  const chosen = others.filter((g) => targets.has(g.id));
  const run = () => {
    if (!chosen.length) return showToast('Tick at least one graph to change.');
    edit(chosen.length === 1 ? 'Magic: make graph consistent' : 'Magic: make graphs consistent', (p) => {
      const ex = p.graphs[exampleId];
      for (const g of chosen) applyMagic(p.graphs[g.id], ex, parts, kindOf(g) === kindOf(example));
    });
    closeDialog();
    showToast(`Changed ${chosen.length} graph${chosen.length === 1 ? '' : 's'} to match ${example.name}.`);
  };
  return (
    <Modal title="Match Graphs" onOk={run} onCancel={closeDialog} okDisabled={!chosen.length || !parts.size} width={620}>
      <div className="pform">
        <div className="pg">
          <label htmlFor="magic-ex">Example graph:</label>
          <select id="magic-ex" value={exampleId} onChange={(e) => {
            const id = e.target.value;
            setExampleId(id);
            const ex = project.graphs[id];
            setTargets(new Set(Object.values(project.graphs).filter((g) => g.id !== id && kindOf(g) === kindOf(ex)).map((g) => g.id)));
          }}>
            {Object.values(project.graphs).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
        <div className="side-head">Graphs to change to look like the example</div>
        {others.length === 0 ? (
          <p className="muted">This project has only one graph. Make another graph first.</p>
        ) : (
          <div className="magic-list" role="group" aria-label="Graphs to change">
            {others.map((g) => (
              <label key={g.id}>
                <input type="checkbox" checked={targets.has(g.id)} onChange={(e) => setTargets(toggle(targets, g.id, e.target.checked))} />
                {g.name}
                {kindOf(g) !== kindOf(example) && <span className="muted small"> (different kind of table)</span>}
              </label>
            ))}
          </div>
        )}
        <div className="side-head">Copy from the example</div>
        <div className="magic-list" role="group" aria-label="Parts to copy">
          {MAGIC_PARTS.map((m) => (
            <label key={m.id}>
              <input type="checkbox" checked={parts.has(m.id)} onChange={(e) => setParts(toggle(parts, m.id, e.target.checked))} />
              {m.label}
            </label>
          ))}
        </div>
      </div>
    </Modal>
  );
}
