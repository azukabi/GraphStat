import { useMemo, useState } from 'react';
import { forestSpec } from '../../graph/ForestGraph';
import { superSpec } from '../../graph/SuperPlot';
import { threeSpec } from '../../graph/Ternary3D';
import { surfaceSpec } from '../../graph/SurfaceGraph';
import { graphTable } from '../../model/table';
import { Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import type { DataTable, Graph, Id } from '../../model/types';
import { bubbleSpec } from '../../graph/BubbleGraph';
import { AnyGraph } from '../../graph/AnyGraph';
import { graphBrackets } from '../../graph/stars';
import { graphCurves } from '../../graph/fits';
import { GRAPH_CATALOG, OTHER_FAMILIES, applyGraphType, catalogFor, familyOf, saveGraphDefault, tabOfType, typeLabel, type GraphTab } from '../../graph/defaults';
import { PLOT_CHOICES, WHISKER_CHOICES, plotChoiceOf } from '../../graph/parts';
import { HEAT_MAPS } from '../../graph/heat';
import { GraphTypeIcon } from './GraphTypeIcon';
import { Sel } from './controls';

/** The Plot list (and its second list) for the selected graph type. */
export function PlotChoice({ draft, setDraft, tab, raw, replicates }: { draft: Graph; setDraft: (g: Graph) => void; tab: GraphTab; raw: boolean; replicates: number }) {
  const set = (patch: Partial<Graph>) => setDraft({ ...draft, ...patch });
  const choices = PLOT_CHOICES.filter((p) => (raw || !p.rawOnly) && (tab.plot !== 'centerError' || p.id !== 'none'));
  const plotSel = (
    <Sel
      className="inp"
      value={plotChoiceOf(draft)}
      onChange={(id) => {
        const c = PLOT_CHOICES.find((p) => p.id === id)!;
        set({ center: c.center, error: c.error });
      }}
      options={choices.map((c) => ({ id: c.id, label: c.label }))}
    />
  );
  switch (tab.plot) {
    case 'center':
    case 'centerError':
      return plotSel;
    case 'whiskers':
      if (draft.type === 'violin')
        return (
          <Sel
            className="inp"
            value={draft.violinExtent ?? 'truncated'}
            onChange={(v) => set({ violinExtent: v })}
            options={[
              { id: 'truncated', label: 'Violin (truncated at min and max)' },
              { id: 'extended', label: 'Violin (extended past the data)' },
            ]}
          />
        );
      if (draft.type === 'floating')
        return (
          <Sel
            className="inp"
            value={draft.center === 'median' ? 'median' : draft.center === 'none' ? 'none' : 'mean'}
            onChange={(v) => set({ center: v })}
            options={[
              { id: 'mean', label: 'Min to Max, line at mean' },
              { id: 'median', label: 'Min to Max, line at median' },
              { id: 'none', label: 'Min to Max, no line' },
            ]}
          />
        );
      return <Sel className="inp" value={draft.whiskers} onChange={(v) => set({ whiskers: v })} options={WHISKER_CHOICES} />;
    case 'xy': {
      const mode = draft.xyPoints === 'each' ? 'each' : draft.error === 'none' ? 'mean' : 'meanError';
      const canEach = raw && replicates > 1;
      return (
        <span className="row-fields tight">
          <Sel
            className="inp"
            value={mode}
            onChange={(m) => set(m === 'each' ? { xyPoints: 'each' } : m === 'mean' ? { xyPoints: 'mean', error: 'none' } : { xyPoints: 'mean', error: draft.error === 'none' ? 'sd' : draft.error })}
            options={[
              { id: 'meanError', label: 'Mean and Error' },
              { id: 'mean', label: 'Mean only' },
              { id: 'each', label: 'Each replicate', disabled: !canEach },
            ]}
          />
          <Sel
            className="inp"
            disabled={mode !== 'meanError'}
            value={draft.error === 'none' ? 'sd' : draft.error}
            onChange={(e) => set({ error: e })}
            options={[
              { id: 'sd', label: 'SD' },
              { id: 'sem', label: 'SEM' },
              { id: 'ci95', label: '95% CI' },
              { id: 'range', label: 'Range', disabled: !raw },
            ]}
          />
        </span>
      );
    }
    case 'heat':
      return <Sel className="inp" value={draft.heatColors ?? 'viridis'} onChange={(v) => set({ heatColors: v })} options={HEAT_MAPS.map((m) => ({ id: m.id, label: m.label }))} />;
    default:
      return null;
  }
}

export function ForestChoice({ draft, setDraft, table }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable }) {
  const f = forestSpec(draft, table);
  const set = (patch: Partial<NonNullable<Graph['forest']>>) => setDraft({ ...draft, forest: { ...f, ...patch } });
  const pick = (label: string, cls: string, value: number | null, onChange: (v: number | null) => void, optional: boolean) => (
    <label className="bubble-pick">
      {label}{' '}
      <select className={`inp ${cls}`} value={value ?? -1} onChange={(e) => onChange(Number(e.target.value) < 0 ? null : Number(e.target.value))}>
        {optional && <option value={-1}>(row titles)</option>}
        {table.dataSets.map((d, i) => (
          <option key={d.id} value={i}>
            {d.title}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="bubble-choice forest-choice">
      {pick('Labels:', 'forest-label', f.label, (v) => set({ label: v }), true)}
      {pick('Estimate:', 'forest-est', f.est, (v) => set({ est: v ?? 0 }), false)}
      {pick('Lower limit:', 'forest-lo', f.lo, (v) => set({ lo: v ?? 0 }), false)}
      {pick('Upper limit:', 'forest-hi', f.hi, (v) => set({ hi: v ?? 0 }), false)}
      <label className="bubble-pick">
        <input type="checkbox" checked={f.log} onChange={(e) => set({ log: e.target.checked, ref: e.target.checked ? 1 : 0 })} /> Ratios (log scale)
      </label>
      <label className="bubble-pick">
        Line of no effect at{' '}
        <input className="inp sm" type="number" value={f.ref} onChange={(e) => set({ ref: Number(e.target.value) })} />
      </label>
    </div>
  );
}

export function SuperChoice({ draft, setDraft, table }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable }) {
  const s = superSpec(draft, table);
  const set = (patch: Partial<NonNullable<Graph['superplot']>>) => setDraft({ ...draft, superplot: { ...s, ...patch } });
  const pick = (label: string, cls: string, value: number, onChange: (v: number) => void) => (
    <label className="bubble-pick">
      {label}{' '}
      <select className={`inp ${cls}`} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {table.dataSets.map((d, i) => (
          <option key={d.id} value={i}>
            {d.title}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="bubble-choice super-choice">
      {pick('Condition:', 'super-condition', s.condition, (v) => set({ condition: v }))}
      {pick('Experiment:', 'super-experiment', s.experiment, (v) => set({ experiment: v }))}
      {pick('Value:', 'super-value', s.value, (v) => set({ value: v }))}
      <label className="bubble-pick">
        <input type="checkbox" checked={s.link} onChange={(e) => set({ link: e.target.checked })} /> Join each experiment's means
      </label>
      <label className="bubble-pick">
        <input type="checkbox" className="super-test" checked={s.test} onChange={(e) => set({ test: e.target.checked })} /> Test the experiment means
      </label>
    </div>
  );
}

export function ThreeChoice({ draft, setDraft, table }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable }) {
  const s = threeSpec(draft, table);
  const set = (patch: Partial<NonNullable<Graph['three']>>) => setDraft({ ...draft, three: { ...draft.three, ...patch } });
  const pick = (label: string, cls: string, value: number, onChange: (v: number) => void, none = false) => (
    <label className="bubble-pick">
      {label}{' '}
      <select className={`inp ${cls}`} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {none && <option value={-1}>(none)</option>}
        {table.dataSets.map((d, i) => (
          <option key={d.id} value={i}>
            {d.title}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="bubble-choice three-choice">
      {pick(draft.type === 'ternary' ? 'Top corner:' : 'Across:', 'three-a', s.a, (v) => set({ a: v }))}
      {pick(draft.type === 'ternary' ? 'Bottom right:' : 'Into the page:', 'three-b', s.b, (v) => set({ b: v }))}
      {pick(draft.type === 'ternary' ? 'Bottom left:' : 'Up:', 'three-c', s.c, (v) => set({ c: v }))}
      {pick('Colour by:', 'three-group', s.group, (v) => set({ group: v }), true)}
      <label className="bubble-pick">
        Point size{' '}
        <input className="inp three-size" type="number" min={2} max={20} value={s.size} onChange={(e) => set({ size: Number(e.target.value) })} />
      </label>
      {draft.type === 'scatter3d' ? (
        <>
          <label className="bubble-pick">
            Turned{' '}
            <input className="inp three-rotate" type="number" min={-180} max={180} value={s.rotate} onChange={(e) => set({ rotate: Number(e.target.value) })} />
          </label>
          <label className="bubble-pick">
            Tilted{' '}
            <input className="inp three-tilt" type="number" min={-85} max={85} value={s.tilt} onChange={(e) => set({ tilt: Number(e.target.value) })} />
          </label>
          <p className="hint three-warn">
            Good for looking at the data while you explore. For a figure, a scatterplot matrix or two plain scatters is read correctly; in 3D, perspective makes nearer points
            look bigger.
          </p>
        </>
      ) : (
        <label className="bubble-pick">
          <input type="checkbox" className="three-grid" checked={s.showGrid} onChange={(e) => set({ showGrid: e.target.checked })} /> Grid inside the triangle
        </label>
      )}
    </div>
  );
}

export function SurfaceChoice({ draft, setDraft, table }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable }) {
  const s = surfaceSpec(draft, table);
  const set = (patch: Partial<NonNullable<Graph['surface']>>) => setDraft({ ...draft, surface: { ...draft.surface, ...patch } });
  const pick = (label: string, cls: string, value: number, onChange: (v: number) => void) => (
    <label className="bubble-pick">
      {label}{' '}
      <select className={`inp ${cls}`} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {table.dataSets.map((d, i) => (
          <option key={d.id} value={i}>
            {d.title}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="bubble-choice surface-choice">
      {pick('Across:', 'surface-x', s.x, (v) => set({ x: v }))}
      {pick('Up the page:', 'surface-y', s.y, (v) => set({ y: v }))}
      {pick('Value:', 'surface-value', s.value, (v) => set({ value: v }))}
      <label className="bubble-pick">
        Colours{' '}
        <select className="inp surface-map" value={s.map} onChange={(e) => set({ map: e.target.value })}>
          {HEAT_MAPS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      {draft.type === 'contour' && (
        <>
          <label className="bubble-pick">
            Lines about{' '}
            <input
              type="number"
              className="inp small surface-levels"
              min={2}
              max={20}
              value={s.levels}
              onChange={(e) => set({ levels: Math.max(2, Math.min(20, Number(e.target.value) || 8)) })}
            />
          </label>
          <label className="bubble-pick">
            <input type="checkbox" className="surface-filled" checked={s.filled} onChange={(e) => set({ filled: e.target.checked })} /> Fill between the lines
          </label>
          <label className="bubble-pick">
            <input type="checkbox" className="surface-labels" checked={s.labels} onChange={(e) => set({ labels: e.target.checked })} /> Write the value on the lines
          </label>
        </>
      )}
      {draft.type === 'surface' && (
        <>
          <label className="bubble-pick">
            Turned{' '}
            <input type="range" className="surface-rotate" min={-90} max={90} value={s.rotate} onChange={(e) => set({ rotate: Number(e.target.value) })} /> {s.rotate}°
          </label>
          <label className="bubble-pick">
            Tilted{' '}
            <input type="range" className="surface-tilt" min={10} max={85} value={s.tilt} onChange={(e) => set({ tilt: Number(e.target.value) })} /> {s.tilt}°
          </label>
          <label className="bubble-pick">
            Height{' '}
            <input type="range" className="surface-height" min={0.2} max={2.5} step={0.1} value={s.height} onChange={(e) => set({ height: Number(e.target.value) })} /> ×{s.height}
          </label>
          <label className="bubble-pick">
            <input type="checkbox" className="surface-mesh" checked={s.mesh} onChange={(e) => set({ mesh: e.target.checked })} /> Draw the edges of the facets
          </label>
        </>
      )}
    </div>
  );
}

export function BubbleChoice({ draft, setDraft, table }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable }) {
  const b = bubbleSpec(draft, table);
  const set = (patch: Partial<NonNullable<Graph['bubble']>>) => setDraft({ ...draft, bubble: { ...b, ...patch } });
  const opts = table.dataSets.map((d, i) => (
    <option key={d.id} value={i}>
      {d.title}
    </option>
  ));
  const pickVar = (label: string, cls: string, value: number | null, onChange: (v: number | null) => void, optional: boolean) => (
    <label className="bubble-pick">
      {label}{' '}
      <select className={`inp ${cls}`} value={value ?? -1} onChange={(e) => onChange(Number(e.target.value) < 0 ? null : Number(e.target.value))}>
        {optional && <option value={-1}>(none)</option>}
        {opts}
      </select>
    </label>
  );
  return (
    <div className="bubble-choice">
      {pickVar('X:', 'bubble-x', b.x, (v) => set({ x: v ?? 0 }), false)}
      {pickVar('Y:', 'bubble-y', b.y, (v) => set({ y: v ?? 0 }), false)}
      {pickVar('Size:', 'bubble-size', b.size, (v) => set({ size: v }), true)}
      {pickVar('Color:', 'bubble-color', b.color, (v) => set({ color: v }), true)}
      <label className="bubble-pick">
        Largest bubble (radius px){' '}
        <input className="inp sm" type="number" min={4} max={80} value={b.maxSize ?? 22} onChange={(e) => set({ maxSize: Math.max(4, Math.min(80, Number(e.target.value) || 22)) })} />
      </label>
      {b.color !== null && (
        <label className="bubble-pick">
          Colors from{' '}
          <input type="color" value={b.colorLow ?? '#cfe0f3'} onChange={(e) => set({ colorLow: e.target.value })} /> to <input type="color" value={b.colorHigh ?? '#1f4e8c'} onChange={(e) => set({ colorHigh: e.target.value })} />
        </label>
      )}
    </div>
  );
}

export function ChangeGraphTypeDialog({ graphId }: { graphId: Id }) {
  const graph = useStore((s) => s.project.graphs[graphId]);
  const allTables = useStore((s) => s.project.tables);
  const table = useMemo(() => (graph ? graphTable(allTables, graph) : undefined), [allTables, graph]);
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  const [draft, setDraft] = useState<Graph>(() => structuredClone(graph));
  const family = table ? familyOf(table) : 'column';
  const [tabId, setTabId] = useState(() => tabOfType(family, graph.type).id);
  const [asDefault, setAsDefault] = useState(false);
  if (!table) return null;
  const raw = table.yFormat === 'raw';
  const cat = catalogFor(table);
  const tab = cat.tabs.find((t) => t.id === tabId) ?? cat.tabs[0];
  const all = cat.tabs.flatMap((t) => t.types.map((x) => ({ ...x, tab: t.id }))).filter((t) => raw || !t.rawOnly);
  const pick = (type: Graph['type']) => {
    const def = all.find((t) => t.id === type);
    if (!def) return;
    const next = structuredClone(draft);
    applyGraphType(next, type);
    // Box plots and violins have no error bars; summary tables only have means.
    if (!raw && next.center !== 'mean' && next.center !== 'none') next.center = 'mean';
    setDraft(next);
    setTabId(def.tab);
  };
  const idx = all.findIndex((t) => t.id === draft.type);
  const step = (d: number) => pick(all[(idx + d + all.length) % all.length].id);
  const ok = () => {
    edit('Change graph type', (p) => {
      p.graphs[graphId] = draft;
    });
    if (asDefault) {
      saveGraphDefault(family, draft);
      showToast(`New ${cat.label.toLowerCase()} graphs will be ${typeLabel(draft.type).toLowerCase()}s.`);
    }
    closeDialog();
  };
  const preview = { ...draft, plotHeight: Math.min(draft.plotHeight, 220) };
  return (
    <Modal title="Change Graph Type" onOk={ok} onCancel={closeDialog} width={760}>
      <div className="cgt">
        <div className="cgt-family">
          <span className="bold">Graph family:</span>
          <select className="inp" value={family} onChange={() => undefined} aria-label="Graph family">
            {(['xy', 'column', 'grouped', 'contingency', 'survival', 'parts'] as const).map((f) => (
              <option key={f} value={f} disabled={f !== family}>
                {GRAPH_CATALOG[f].label}
              </option>
            ))}
            {OTHER_FAMILIES.map((f) => (
              <option key={f} value={f} disabled>
                {f}
              </option>
            ))}
          </select>
          <span className="muted small">The family follows the kind of data table.</span>
        </div>
        {cat.tabs.length > 1 && (
          <div className="cgt-tabs" role="tablist">
            {cat.tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={t.id === tab.id} className={`cgt-tab ${t.id === tab.id ? 'on' : ''}`} onClick={() => setTabId(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        <div className="cgt-strip">
          {tab.types.map((t) => {
            const disabled = t.rawOnly && !raw;
            return (
              <button
                key={t.id}
                className={`cgt-icon ${draft.type === t.id ? 'on' : ''}`}
                disabled={disabled}
                title={disabled ? `${t.label} (needs raw values, not summary data)` : t.label}
                aria-label={t.label}
                onClick={() => pick(t.id)}
                onDoubleClick={ok}
              >
                <GraphTypeIcon type={t.id} />
              </button>
            );
          })}
        </div>
        <div className="cgt-opts">
          <div className="bold">{typeLabel(draft.type)}</div>
          {draft.type === 'bubble' && <BubbleChoice draft={draft} setDraft={setDraft} table={table} />}
          {draft.type === 'forest' && <ForestChoice draft={draft} setDraft={setDraft} table={table} />}
          {draft.type === 'superplot' && <SuperChoice draft={draft} setDraft={setDraft} table={table} />}
          {(draft.type === 'contour' || draft.type === 'surface') && <SurfaceChoice draft={draft} setDraft={setDraft} table={table} />}
          {(draft.type === 'ternary' || draft.type === 'scatter3d') && <ThreeChoice draft={draft} setDraft={setDraft} table={table} />}
          {tabOfType(family, draft.type).plot !== 'none' && (
            <div className="cgt-plot">
              <span className="bold">Plot:</span>
              <PlotChoice draft={draft} setDraft={setDraft} tab={tabOfType(family, draft.type)} raw={raw} replicates={table.replicates ?? 1} />
            </div>
          )}
          <label className="check-row">
            <input type="checkbox" checked={asDefault} onChange={(e) => setAsDefault(e.target.checked)} /> Set as default for {typeLabel(draft.type)}
          </label>
        </div>
        <div className="cgt-preview-row">
          <button className="round-arrow" onClick={() => step(-1)} aria-label="Previous graph type" title="Previous graph type">
            ‹
          </button>
          <div className="cgt-preview">
            <div className="bold small">Preview</div>
            <div className="preview">
              <AnyGraph graph={preview} table={table} brackets={graphBrackets(project, results, draft)} fits={graphCurves(project, results, draft)} />
            </div>
          </div>
          <button className="round-arrow" onClick={() => step(1)} aria-label="Next graph type" title="Next graph type">
            ›
          </button>
        </div>
      </div>
    </Modal>
  );
}
