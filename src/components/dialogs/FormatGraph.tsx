import { useMemo, useState, type ReactNode } from 'react';
import { graphTable } from '../../model/table';
import { Modal, NumberInput } from '../Modal';
import { closeDialog, edit, openDialog, useStore } from '../../model/store';
import type { Annotations, DataSetFormat, DataTable, Graph, Id, IdentityLine } from '../../model/types';
import { AnyGraph } from '../../graph/AnyGraph';
import { graphBrackets } from '../../graph/stars';
import { graphCurves } from '../../graph/fits';
import { GRAPH_CATALOG, applyGraphType, familyOf, formatFor, tabOfType } from '../../graph/defaults';
import { effectiveColumnType } from '../../graph/ColumnGraph';
import { HEAT_MAPS } from '../../graph/heat';
import { ColorPick, FillPatternSelect, P, PatternSelect, Section, Sel, ShapePick, ThickSelect } from './controls';
import { BubbleChoice, ForestChoice, PlotChoice, SuperChoice, SurfaceChoice } from './ChangeGraphType';
import { OF_PIE_DEFAULTS, PIE_DEFAULTS, sliceColor } from '../../graph/PartsGraph';

export type FormatGraphTab = 'appearance' | 'sets' | 'settings' | 'annotations';

const ALL = '__all__';
const CAPS = [
  { id: 0, label: 'No cap' },
  { id: 3, label: 'Short cap' },
  { id: 6, label: 'Medium cap' },
  { id: 10, label: 'Wide cap' },
];
const SIZES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 20];
const OPACITY = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

export function useGraphDraft(graphId: Id) {
  const graph = useStore((s) => s.project.graphs[graphId]);
  const allTables = useStore((s) => s.project.tables);
  const table = useMemo(() => (graph ? graphTable(allTables, graph) : undefined), [allTables, graph]);
  const [draft, setDraft] = useState<Graph>(() => structuredClone(graph));
  const apply = (label: string) =>
    edit(label, (p) => {
      p.graphs[graphId] = structuredClone(draft);
    });
  return { graph, table, draft, setDraft, apply };
}

export function GraphPreview({ graph, table }: { graph: Graph; table: DataTable }) {
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  return (
    <div className="preview">
      <AnyGraph graph={graph} table={table} brackets={graphBrackets(project, results, graph)} fits={graphCurves(project, results, graph)} />
    </div>
  );
}

function Appearance({ draft, setDraft, table, dsId, setDsId }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable; dsId: string; setDsId: (id: string) => void }) {
  const ids = draft.dataSetIds;
  const titleOf = (id: Id) => table.dataSets.find((d) => d.id === id)?.title ?? '?';
  const target = dsId === ALL ? ids : [dsId];
  const fmt: DataSetFormat = draft.formats[target[0]] ?? formatFor(0, draft.colorScheme);
  const setFmt = (patch: Partial<DataSetFormat>) => {
    const formats = { ...draft.formats };
    target.forEach((id, i) => (formats[id] = { ...(formats[id] ?? formatFor(i, draft.colorScheme)), ...patch }));
    setDraft({ ...draft, formats });
  };
  const family = familyOf(table);
  const raw = table.yFormat === 'raw';
  const xy = family === 'xy';
  const grouped = family === 'grouped' || family === 'contingency';
  const type = family === 'column' ? effectiveColumnType(draft, raw) : draft.type;
  const pos = ids.indexOf(dsId);
  const [globalOpen, setGlobalOpen] = useState(false);

  if (draft.type === 'heatmap') return <HeatAppearance draft={draft} setDraft={setDraft} />;
  if (draft.type === 'bubble') return <BubbleChoice draft={draft} setDraft={setDraft} table={table} />;
  if (draft.type === 'forest') return <ForestChoice draft={draft} setDraft={setDraft} table={table} />;
  if (draft.type === 'superplot') return <SuperChoice draft={draft} setDraft={setDraft} table={table} />;
  if (draft.type === 'contour' || draft.type === 'surface') return <SurfaceChoice draft={draft} setDraft={setDraft} table={table} />;
  if (family === 'parts') return <PartsAppearance draft={draft} setDraft={setDraft} table={table} />;
  if (family === 'survival') return <SurvivalAppearance draft={draft} setDraft={setDraft} table={table} dsId={dsId} setDsId={setDsId} />;

  const symbolsDefault = true;
  const barsDefault = ['bar', 'scatterBar', 'groupedBar', 'groupedScatterBar', 'stackedBar', 'separatedBar', 'xySpikes'].includes(type);
  const lineDefault = ['meanLine', 'xyLine', 'xyLineOnly', 'xyArea', 'groupedLine'].includes(type);
  const showBars = fmt.showBars ?? barsDefault;
  const showLine = fmt.showLine ?? lineDefault;
  const showErr = fmt.showErrorBars ?? true;
  const errorTypes = !['box', 'violin', 'floating', 'heatmap', 'groupedBox', 'raincloud', 'waterfall', 'estimationMulti'].includes(type);
  const allTypes = GRAPH_CATALOG[family].tabs.flatMap((t) => t.types).filter((t) => raw || !t.rawOnly);

  return (
    <div className="pform">
      <div className="ds-pick">
        <span className="bold">Data set:</span>
        <select className="inp" value={dsId} onChange={(e) => setDsId(e.target.value)} aria-label="Data set">
          <option value={ALL}>--- Change ALL data sets ---</option>
          {ids.map((id) => (
            <option key={id} value={id}>
              {table.name}:{titleOf(id)}
            </option>
          ))}
        </select>
        <button className="btn small" disabled={dsId === ALL || pos <= 0} onClick={() => setDsId(ids[pos - 1])} aria-label="Previous data set">
          &lt;
        </button>
        <button className="btn small" disabled={dsId === ALL || pos >= ids.length - 1} onClick={() => setDsId(ids[pos + 1])} aria-label="Next data set">
          &gt;
        </button>
        <span className="pop-wrap">
          <button className="btn small" onClick={() => setGlobalOpen(!globalOpen)}>
            Global ▾
          </button>
          {globalOpen && (
            <div className="pop menu-pop" onMouseLeave={() => setGlobalOpen(false)}>
              <button
                className="mi"
                onClick={() => {
                  setDsId(ALL);
                  setGlobalOpen(false);
                }}
              >
                Change all data sets
              </button>
              <button
                className="mi"
                disabled={dsId === ALL}
                onClick={() => {
                  const src = draft.formats[dsId];
                  const formats = { ...draft.formats };
                  ids.forEach((id) => (formats[id] = { ...src, color: formats[id]?.color ?? src.color, barFill: formats[id]?.barFill ?? src.barFill, barBorder: formats[id]?.barBorder ?? src.barBorder }));
                  setDraft({ ...draft, formats });
                  setGlobalOpen(false);
                }}
              >
                Copy this style (not colors) to all data sets
              </button>
            </div>
          )}
        </span>
      </div>

      <Section title="Style">
        <div className="pg">
          <P label="Appearance:">
            <Sel
              value={draft.type}
              onChange={(t) => {
                const next = structuredClone(draft);
                applyGraphType(next, t);
                setDraft(next);
              }}
              options={allTypes.map((t) => ({ id: t.id, label: t.label }))}
            />
          </P>
          {tabOfType(family, draft.type).plot !== 'none' && (
            <P label="Plot:" wide>
              <PlotChoice draft={draft} setDraft={setDraft} tab={tabOfType(family, draft.type)} raw={raw} replicates={table.replicates ?? 1} />
            </P>
          )}
        </div>
      </Section>

      <Section title="Show symbols" checked={fmt.showSymbols ?? symbolsDefault} onCheck={(v) => setFmt({ showSymbols: v })}>
        <div className="pg">
          <P label="Color:">
            <ColorPick value={fmt.color} onChange={(c) => setFmt({ color: c })} />
          </P>
          <P label="Shape:">
            <ShapePick value={fmt.symbolShape} onChange={(s) => setFmt({ symbolShape: s })} color={fmt.color} />
          </P>
          <P label="Border color:">
            <ColorPick value={fmt.symbolBorderColor ?? fmt.color} onChange={(c) => setFmt({ symbolBorderColor: c })} />
          </P>
          <P label="Size:">
            <Sel value={fmt.symbolSize} onChange={(v) => setFmt({ symbolSize: v })} options={[...new Set([...SIZES, fmt.symbolSize])].sort((a, b) => a - b).map((v) => ({ id: v, label: String(v) }))} />
          </P>
          <P label="Fill:">
            <Sel value={fmt.symbolFill} onChange={(v) => setFmt({ symbolFill: v })} options={[{ id: 'solid', label: 'Solid' }, { id: 'hollow', label: 'Hollow' }]} />
          </P>
          <P label="Border thickness:">
            <ThickSelect value={fmt.symbolBorderWidth ?? 1} onChange={(v) => setFmt({ symbolBorderWidth: v })} />
          </P>
        </div>
      </Section>

      <Section title={xy ? 'Show bars/spikes/droplines' : 'Show bars'} checked={showBars} onCheck={(v) => setFmt({ showBars: v })}>
        <div className="pg">
          <P label="Fill color:">
            <ColorPick value={fmt.barFill} onChange={(c) => setFmt({ barFill: c })} />
          </P>
          <P label="Pattern:">
            <FillPatternSelect value={fmt.barPattern ?? 'none'} onChange={(v) => setFmt({ barPattern: v })} />
          </P>
          <P label="Border color:">
            <ColorPick value={fmt.barBorder} onChange={(c) => setFmt({ barBorder: c })} />
          </P>
          <P label="Transparency:">
            <Sel value={Math.round((1 - fmt.barOpacity) * 10) * 10} onChange={(v) => setFmt({ barOpacity: 1 - v / 100 })} options={OPACITY.map((o) => ({ id: o, label: `${o}%` }))} />
          </P>
          <P label="Bars begin at Y =">
            <NumberInput value={draft.baseline === 'value' ? draft.baselineAt ?? 0 : null} allowEmpty placeholder="Auto" onChange={(v) => setDraft({ ...draft, baseline: v === null ? 'auto' : 'value', baselineAt: v ?? undefined })} />
          </P>
          <P label="Border thickness:">
            <ThickSelect value={fmt.barBorderWidth} onChange={(v) => setFmt({ barBorderWidth: v })} />
          </P>
        </div>
      </Section>

      {errorTypes && (
        <Section title="Show error bars" checked={showErr} onCheck={(v) => setFmt({ showErrorBars: v })}>
          <div className="pg">
            {xy && (
              <P label="Style:">
                <select className="inp error-style" value={fmt.errorStyle ?? 'bars'} onChange={(e) => setFmt({ errorStyle: e.target.value as 'bars' | 'band' })}>
                  <option value="bars">Error bars</option>
                  <option value="band">Shaded band</option>
                </select>
              </P>
            )}
            <P label="Color:">
              <ColorPick value={fmt.errorColor} onChange={(c) => setFmt({ errorColor: c })} />
            </P>
            <P label="Dir.:">
              <Sel value={fmt.errorDirection} onChange={(v) => setFmt({ errorDirection: v })} options={[{ id: 'both', label: 'Both' }, { id: 'up', label: 'Above' }, { id: 'down', label: 'Below' }]} />
            </P>
            <P label="Cap style:">
              <Sel value={CAPS.reduce((a, b) => (Math.abs(b.id - fmt.errorCap) < Math.abs(a.id - fmt.errorCap) ? b : a)).id} onChange={(v) => setFmt({ errorCap: v })} options={CAPS} />
            </P>
            <P label="Thickness:">
              <ThickSelect value={fmt.errorWidth} onChange={(v) => setFmt({ errorWidth: v })} />
            </P>
          </div>
        </Section>
      )}

      {(xy || type === 'meanLine' || type === 'groupedLine' || family === 'column') && (
        <Section title={xy ? 'Show connecting line/curve' : family === 'column' ? 'Connect means (or medians) with a line' : 'Show connecting line'} checked={showLine} onCheck={(v) => setFmt({ showLine: v })}>
          <div className="pg">
            <P label="Color:">
              <ColorPick value={fmt.lineColor ?? fmt.color} onChange={(c) => setFmt({ lineColor: c })} />
            </P>
            <P label="Thickness:">
              <ThickSelect value={fmt.lineWidth} onChange={(v) => setFmt({ lineWidth: v })} />
            </P>
            <P label="Pattern:">
              <PatternSelect value={fmt.linePattern ?? 'solid'} onChange={(v) => setFmt({ linePattern: v })} />
            </P>
          </div>
          {xy && (
            <div className="pg">
              <P label="Style:">
                <select aria-label="Line style" value={fmt.lineStyle ?? 'straight'} onChange={(e) => setFmt({ lineStyle: e.target.value as DataSetFormat['lineStyle'] })}>
                  <option value="straight">Straight lines</option>
                  <option value="stair">Staircase</option>
                </select>
              </P>
              <label className="check-row">
                <input type="checkbox" aria-label="Start at origin" checked={!!fmt.lineFromOrigin} onChange={(e) => setFmt({ lineFromOrigin: e.target.checked })} /> Start at the origin (0, 0)
              </label>
            </div>
          )}
        </Section>
      )}

      {xy && (
        <Section title="Show area fill" checked={fmt.showArea ?? draft.type === 'xyArea'} onCheck={(v) => setFmt({ showArea: v })}>
          <div className="pg">
            <P label="Fill color:">
              <ColorPick value={fmt.areaColor ?? fmt.color} onChange={(c) => setFmt({ areaColor: c })} />
            </P>
            <P label="Transparency:">
              <Sel value={Math.round((1 - (fmt.areaOpacity ?? 0.35)) * 10) * 10} onChange={(v) => setFmt({ areaOpacity: 1 - v / 100 })} options={OPACITY.map((o) => ({ id: o, label: `${o}%` }))} />
            </P>
          </div>
        </Section>
      )}

      <Section title="Additional options">
        <div className="pg">
          <span className="pc wide">
            <label className="check-row">
              <input type="checkbox" checked={fmt.legend !== false} onChange={(e) => setFmt({ legend: e.target.checked })} /> Show legend
            </label>
          </span>
          {dsId !== ALL && <LegendText fmt={fmt} setFmt={setFmt} title={titleOf(dsId)} />}
          {xy && (
            <span className="pc wide">
              <span className="pl">Plot data on:</span>
              <label className="check-row">
                <input type="radio" checked={!fmt.rightAxis} onChange={() => setFmt({ rightAxis: false })} /> Left Y axis
              </label>
              <label className="check-row">
                <input type="radio" checked={!!fmt.rightAxis} onChange={() => setFmt({ rightAxis: true })} /> Right Y axis
              </label>
            </span>
          )}
          {xy && (
            <span className="pc wide">
              <label className="check-row">
                <input type="checkbox" checked={!!fmt.labelPoints} onChange={(e) => setFmt({ labelPoints: e.target.checked })} /> Label each point with its row title
              </label>
            </span>
          )}
          {grouped && null}
        </div>
      </Section>
    </div>
  );
}

function HeatAppearance({ draft, setDraft }: { draft: Graph; setDraft: (g: Graph) => void }) {
  return (
    <div className="pform">
      <Section title="Color mapping">
        <div className="pg">
          <P label="Color scheme:">
            <Sel value={draft.heatColors ?? 'viridis'} onChange={(v) => setDraft({ ...draft, heatColors: v })} options={HEAT_MAPS.map((m) => ({ id: m.id, label: m.label }))} />
          </P>
          <P label="Smallest value:">
            <NumberInput value={draft.y.min} allowEmpty placeholder="Auto" onChange={(v) => setDraft({ ...draft, y: { ...draft.y, min: v } })} />
          </P>
          <P label="Largest value:">
            <NumberInput value={draft.y.max} allowEmpty placeholder="Auto" onChange={(v) => setDraft({ ...draft, y: { ...draft.y, max: v } })} />
          </P>
          <P label="Scale values:">
            <Sel
              className="inp sm heat-scale"
              value={draft.heat?.scale ?? 'none'}
              onChange={(v) => setDraft({ ...draft, heat: { ...draft.heat, scale: v as 'none' | 'row' | 'column' } })}
              options={[
                { id: 'none', label: 'As entered' },
                { id: 'row', label: 'z score within each row' },
                { id: 'column', label: 'z score within each column' },
              ]}
            />
          </P>
          <P label="Cluster:">
            <Sel
              className="inp sm heat-cluster"
              value={draft.heat?.cluster ?? 'none'}
              onChange={(v) => setDraft({ ...draft, heat: { ...draft.heat, cluster: v as 'none' | 'rows' | 'columns' | 'both' } })}
              options={[
                { id: 'none', label: 'No: keep the table order' },
                { id: 'rows', label: 'Rows, with a tree' },
                { id: 'columns', label: 'Columns, with a tree' },
                { id: 'both', label: 'Rows and columns' },
              ]}
            />
          </P>
        </div>
      </Section>
      <Section title="Gaps">
        <div className="pg">
          <P label="Gap color:">
            <ColorPick value={draft.gridColor ?? '#ffffff'} onChange={(c) => setDraft({ ...draft, gridColor: c })} />
          </P>
          <P label="Gap width:">
            <ThickSelect value={draft.gridWidth ?? 1} onChange={(v) => setDraft({ ...draft, gridWidth: v })} />
          </P>
        </div>
      </Section>
    </div>
  );
}

function DataSetsTab({ draft, setDraft, table }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable }) {
  const ids = draft.dataSetIds;
  const [sel, setSel] = useState<Id | null>(ids[0] ?? null);
  const [adding, setAdding] = useState(false);
  const titleOf = (id: Id) => table.dataSets.find((d) => d.id === id)?.title ?? '?';
  const missing = table.dataSets.filter((d) => !ids.includes(d.id));
  const i = sel ? ids.indexOf(sel) : -1;
  const move = (to: number) => {
    if (i < 0) return;
    const next = [...ids];
    next.splice(i, 1);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, sel!);
    setDraft({ ...draft, dataSetIds: next });
  };
  const btn = (label: string, onClick: () => void, disabled?: boolean): ReactNode => (
    <button className="btn small" onClick={onClick} disabled={disabled}>
      {label}
    </button>
  );
  return (
    <div className="ds-tab">
      <p className="muted small">The order of data sets in this list sets their order on the graph. Data sets placed higher are drawn first.</p>
      <div className="ds-cols">
        <div className="ds-list" role="listbox" aria-label="Data sets plotted">
          {ids.map((id) => (
            <div key={id} role="option" aria-selected={sel === id} className={`ds-row ${sel === id ? 'on' : ''}`} onClick={() => setSel(id)}>
              <span className="sw" style={{ background: draft.formats[id]?.color ?? '#999' }} />
              {table.name}:{titleOf(id)}
            </div>
          ))}
          {!ids.length && <div className="muted small">No data sets are on this graph.</div>}
        </div>
        <div className="ds-btns">
          <div className="bold small">Data on graph</div>
          {btn('Add…', () => setAdding(!adding), !missing.length)}
          {btn('Remove', () => {
            const next = ids.filter((x) => x !== sel);
            setDraft({ ...draft, dataSetIds: next });
            setSel(next[Math.max(0, i - 1)] ?? null);
          }, i < 0)}
          <div className="bold small" style={{ marginTop: 8 }}>
            Reorder
          </div>
          {btn('Top', () => move(0), i <= 0)}
          {btn('Up', () => move(i - 1), i <= 0)}
          {btn('Reverse', () => setDraft({ ...draft, dataSetIds: [...ids].reverse() }), ids.length < 2)}
          {btn('Down', () => move(i + 1), i < 0 || i >= ids.length - 1)}
          {btn('Bottom', () => move(ids.length), i < 0 || i >= ids.length - 1)}
        </div>
      </div>
      {adding && (
        <div className="ds-add">
          <div className="bold small">Add data sets to the graph</div>
          {missing.map((d) => (
            <button
              key={d.id}
              className="btn small"
              onClick={() => {
                const formats = { ...draft.formats };
                if (!formats[d.id]) formats[d.id] = formatFor(table.dataSets.indexOf(d), draft.colorScheme);
                setDraft({ ...draft, dataSetIds: [...ids, d.id], formats });
                setSel(d.id);
                if (missing.length === 1) setAdding(false);
              }}
            >
              + {d.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SettingsTab({ draft, setDraft, table }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable }) {
  const family = familyOf(table);
  const set = (patch: Partial<Graph>) => setDraft({ ...draft, ...patch });
  const id: IdentityLine = draft.identityLine ?? { show: false, color: '#888888', width: 1, pattern: 'dash' };
  const pointsType = ['scatter', 'scatterBar', 'aligned', 'beforeAfter'].includes(draft.type);
  return (
    <div className="pform">
      {family === 'survival' && (
        <>
          <Section title="Y axis">
            <div className="radios">
              <label className="check-row">
                <input type="radio" name="survY" checked={draft.survPercent !== false} onChange={() => set({ survPercent: true, y: { ...draft.y, title: draft.y.title === 'Fraction survival' ? 'Percent survival' : draft.y.title } })} /> Percent survival (0 to 100)
              </label>
              <label className="check-row">
                <input type="radio" name="survY" checked={draft.survPercent === false} onChange={() => set({ survPercent: false, y: { ...draft.y, title: draft.y.title === 'Percent survival' ? 'Fraction survival' : draft.y.title } })} /> Fraction survival (0 to 1)
              </label>
            </div>
          </Section>
          <Section title="Censored subjects">
            <label className="check-row">
              <input type="checkbox" checked={draft.censorMarks !== false} onChange={(e) => set({ censorMarks: e.target.checked })} /> Show a tick mark on the curve at each censored time
            </label>
          </Section>
          <Section title="Curve and table">
            <label className="check-row">
              <input
                type="checkbox"
                className="surv-cuminc"
                checked={!!draft.cumInc}
                onChange={(e) => {
                  const on = e.target.checked;
                  const surv = draft.survPercent !== false ? 'Percent survival' : 'Fraction survival';
                  const inc = draft.survPercent !== false ? 'Percent with event (cumulative incidence)' : 'Fraction with event (cumulative incidence)';
                  set({ cumInc: on, y: { ...draft.y, title: on ? (draft.y.title === surv ? inc : draft.y.title) : draft.y.title === inc ? surv : draft.y.title } });
                }}
              />{' '}
              Plot cumulative incidence (1 − survival), rising from 0
            </label>
            <label className="check-row">
              <input type="checkbox" className="surv-atrisk" checked={!!draft.atRisk} onChange={(e) => set({ atRisk: e.target.checked })} /> Show the number at risk under the X axis
            </label>
          </Section>
        </>
      )}
      {(draft.type === 'dumbbell' || draft.type === 'lollipop') && (
        <Section title="Order of the rows">
          <div className="pg">
            <P label="Sort by:">
              <Sel
                className="inp sm sort-rows"
                value={draft.sortRows ?? 'table'}
                onChange={(v) => set({ sortRows: v })}
                options={
                  draft.type === 'dumbbell'
                    ? [
                        { id: 'table' as const, label: 'The order in the table' },
                        { id: 'value' as const, label: 'The first value, smallest first' },
                        { id: 'change' as const, label: 'The change, smallest first' },
                      ]
                    : [
                        { id: 'table' as const, label: 'The order in the table' },
                        { id: 'value' as const, label: 'The value, smallest first' },
                      ]
                }
              />
            </P>
          </div>
        </Section>
      )}
      {family === 'xy' && (
        <>
          <Section title="For point-to-point connecting lines, at each missing or off-scale Y value:">
            <div className="radios">
              <label className="check-row">
                <input type="radio" checked={draft.missing !== 'connect'} onChange={() => set({ missing: 'gap' })} /> Leave a gap
              </label>
              <label className="check-row">
                <input type="radio" checked={draft.missing === 'connect'} onChange={() => set({ missing: 'connect' })} /> Connect adjacent points
              </label>
            </div>
          </Section>
          <Section title="Line of identity" checked={id.show} onCheck={(v) => set({ identityLine: { ...id, show: v } })}>
            <div className="pg">
              <P label="Color:">
                <ColorPick value={id.color} onChange={(c) => set({ identityLine: { ...id, color: c } })} />
              </P>
              <P label="Thickness:">
                <ThickSelect value={id.width} onChange={(v) => set({ identityLine: { ...id, width: v } })} />
              </P>
              <P label="Pattern:">
                <PatternSelect value={id.pattern} onChange={(v) => set({ identityLine: { ...id, pattern: v } })} />
              </P>
            </div>
          </Section>
          <Section title="Smoothed trend line" checked={!!draft.smooth?.on} onCheck={(v) => set({ smooth: { span: 0.6, band: true, level: 0.95, ...draft.smooth, on: v } })}>
            <p className="muted">A line that follows the points without assuming any equation (local linear regression). It describes the trend; it does not fit a model, so it has no parameters to report.</p>
            <div className="pg">
              <P label="Follows the points:">
                <Sel
                  className="inp sm smooth-span"
                  value={String(draft.smooth?.span ?? 0.6)}
                  onChange={(v) => set({ smooth: { band: true, level: 0.95, ...draft.smooth, on: true, span: Number(v) } })}
                  options={[
                    { id: '0.3', label: 'Closely (wiggly)' },
                    { id: '0.6', label: 'Moderately' },
                    { id: '0.9', label: 'Loosely (smooth)' },
                  ]}
                />
              </P>
            </div>
            <label className="check-row">
              <input type="checkbox" className="smooth-band" checked={draft.smooth?.band !== false} onChange={(e) => set({ smooth: { span: 0.6, level: 0.95, ...draft.smooth, on: true, band: e.target.checked } })} /> Shade the 95% confidence band around it
            </label>
          </Section>
          <Section title="Shade between two data sets">
            <div className="pg">
              <P label="From:">
                <Sel
                  className="inp sm between-a"
                  value={draft.fillBetween?.a ?? ''}
                  onChange={(v) => set({ fillBetween: v ? { b: draft.fillBetween?.b ?? '', ...draft.fillBetween, a: v } : undefined })}
                  options={[{ id: '', label: 'Off' }, ...draft.dataSetIds.map((id) => ({ id, label: table.dataSets.find((d) => d.id === id)?.title ?? id }))]}
                />
              </P>
              <P label="To:">
                <Sel
                  className="inp sm between-b"
                  value={draft.fillBetween?.b ?? ''}
                  onChange={(v) => set({ fillBetween: draft.fillBetween?.a ? { ...draft.fillBetween, a: draft.fillBetween.a, b: v } : undefined })}
                  options={[{ id: '', label: '(pick one)' }, ...draft.dataSetIds.map((id) => ({ id, label: table.dataSets.find((d) => d.id === id)?.title ?? id }))]}
                />
              </P>
              <P label="How solid:">
                <NumberInput
                  className="between-opacity"
                  value={Math.round((draft.fillBetween?.opacity ?? 0.25) * 100)}
                  min={5}
                  max={100}
                  onChange={(v) => v !== null && draft.fillBetween?.a && set({ fillBetween: { ...draft.fillBetween, a: draft.fillBetween.a, b: draft.fillBetween.b, opacity: v / 100 } })}
                />
              </P>
            </div>
          </Section>
          <Section title="Inset panel">
            <label className="check-row">
              <input
                type="checkbox"
                className="inset-on"
                checked={!!draft.inset?.show}
                onChange={(e) =>
                  set({ inset: { xMin: 0, xMax: 1, yMin: 0, yMax: 1, x: 55, y: 8, w: 38, h: 34, frame: true, mark: true, ...draft.inset, show: e.target.checked } })
                }
              />{' '}
              Show part of the plot again, larger, in a panel
            </label>
            {draft.inset?.show && (
              <div className="pg">
                <P label="X from:">
                  <NumberInput className="inset-x1" value={draft.inset.xMin} onChange={(v) => v !== null && draft.inset && set({ inset: { ...draft.inset, xMin: v } })} />
                </P>
                <P label="X to:">
                  <NumberInput className="inset-x2" value={draft.inset.xMax} onChange={(v) => v !== null && draft.inset && set({ inset: { ...draft.inset, xMax: v } })} />
                </P>
                <P label="Y from:">
                  <NumberInput className="inset-y1" value={draft.inset.yMin} onChange={(v) => v !== null && draft.inset && set({ inset: { ...draft.inset, yMin: v } })} />
                </P>
                <P label="Y to:">
                  <NumberInput className="inset-y2" value={draft.inset.yMax} onChange={(v) => v !== null && draft.inset && set({ inset: { ...draft.inset, yMax: v } })} />
                </P>
                <P label="Across the plot (%):">
                  <NumberInput className="inset-left" value={draft.inset.x} min={0} max={95} onChange={(v) => v !== null && draft.inset && set({ inset: { ...draft.inset, x: v } })} />
                </P>
                <P label="Down the plot (%):">
                  <NumberInput className="inset-top" value={draft.inset.y} min={0} max={95} onChange={(v) => v !== null && draft.inset && set({ inset: { ...draft.inset, y: v } })} />
                </P>
                <P label="Width (%):">
                  <NumberInput className="inset-w" value={draft.inset.w} min={10} max={90} onChange={(v) => v !== null && draft.inset && set({ inset: { ...draft.inset, w: v } })} />
                </P>
                <P label="Height (%):">
                  <NumberInput className="inset-h" value={draft.inset.h} min={10} max={90} onChange={(v) => v !== null && draft.inset && set({ inset: { ...draft.inset, h: v } })} />
                </P>
              </div>
            )}
            {draft.inset?.show && (
              <label className="check-row">
                <input type="checkbox" className="inset-mark" checked={draft.inset.mark !== false} onChange={(e) => draft.inset && set({ inset: { ...draft.inset, mark: e.target.checked } })} /> Mark the part it
                shows with a dashed box
              </label>
            )}
          </Section>
          <Section title="Curves">
            <div className="pg">
              <P label="Bands around a fitted curve:">
                <Sel
                  className="inp sm fit-bands"
                  value={draft.fitBands ?? 'none'}
                  onChange={(v) => set({ fitBands: v })}
                  options={[
                    { id: 'none' as const, label: 'None' },
                    { id: 'confidence' as const, label: 'Confidence band (where the curve itself lies)' },
                    { id: 'prediction' as const, label: 'Prediction band (where a new point would fall)' },
                    { id: 'both' as const, label: 'Both bands' },
                  ]}
                />
              </P>
            </div>
            <label className="check-row">
              <input type="checkbox" checked={draft.showFits !== false} onChange={(e) => set({ showFits: e.target.checked })} /> Show fitted curves and lines from regression analyses
            </label>
          </Section>
        </>
      )}
      {family !== 'xy' && family !== 'survival' && family !== 'parts' && draft.type !== 'heatmap' && (
        <>
          <Section title="Direction">
            <div className="radios">
              <label className="check-row">
                <input type="radio" name="direction" checked={draft.direction !== 'horizontal'} onChange={() => set({ direction: 'vertical' })} /> Vertical
              </label>
              <label className="check-row">
                <input type="radio" name="direction" checked={draft.direction === 'horizontal'} onChange={() => set({ direction: 'horizontal' })} /> Horizontal
              </label>
            </div>
          </Section>
          <Section title="Baseline">
            <div className="radios">
              <label className="check-row">
                <input type="radio" checked={(draft.baseline ?? 'auto') === 'auto'} onChange={() => set({ baseline: 'auto' })} /> Automatic (Y = 0)
              </label>
              <label className="check-row">
                <input type="radio" checked={draft.baseline === 'value'} onChange={() => set({ baseline: 'value', baselineAt: draft.baselineAt ?? 0 })} /> Bars begin at Y =
                <NumberInput value={draft.baselineAt ?? 0} onChange={(v) => v !== null && set({ baseline: 'value', baselineAt: v })} />
              </label>
              <label className="check-row">
                <input type="radio" checked={draft.baseline === 'hide'} onChange={() => set({ baseline: 'hide' })} /> Hide baseline
              </label>
            </div>
          </Section>
          <Section title="Dimensions">
            <div className="pg">
              <P label={family === 'grouped' ? 'Width of each bar:' : 'Width of each column:'}>
                <NumberInput value={draft.columnWidth} min={10} max={300} onChange={(v) => v !== null && set({ columnWidth: v })} />
              </P>
              <P label="Bar width (% of column):">
                <Sel value={draft.barWidthPct ?? (family === 'grouped' ? 82 : 62)} onChange={(v) => set({ barWidthPct: v })} options={[30, 40, 50, 62, 70, 82, 90, 100].map((v) => ({ id: v, label: `${v}%` }))} />
              </P>
            </div>
          </Section>
          {family === 'column' && pointsType && (
            <Section title="Scatter plot appearance">
              <div className="radios">
                <label className="check-row">
                  <input type="radio" checked={(draft.scatterLayout ?? 'standard') === 'standard'} onChange={() => set({ scatterLayout: 'standard' })} /> Standard (spread in proportion to the number of points at that Y value)
                </label>
                <label className="check-row">
                  <input type="radio" checked={draft.scatterLayout === 'classic'} onChange={() => set({ scatterLayout: 'classic' })} /> Classic (points in horizontal rows)
                </label>
                <label className="check-row">
                  <input type="radio" checked={draft.scatterLayout === 'expanded'} onChange={() => set({ scatterLayout: 'expanded' })} /> Expanded (wider, so fewer points overlap)
                </label>
              </div>
              <label className="check-row">
                <input type="checkbox" className="points-beside" checked={!!draft.pointsBeside} onChange={(e) => set({ pointsBeside: e.target.checked })} /> Put the points beside each bar instead of on it
              </label>
            </Section>
          )}
          {draft.type === 'waterfall' && (
            <Section title="Waterfall">
              <label className="check-row">
                Dashed reference lines at Y ={' '}
                <input
                  className="inp waterfall-lines"
                  defaultValue={(draft.waterfallLines ?? []).join(', ')}
                  placeholder="such as 20, -30"
                  onBlur={(e) => set({ waterfallLines: e.target.value.split(/[,;\s]+/).map(Number).filter((v) => e.target.value.trim() !== '' && Number.isFinite(v)) })}
                />
              </label>
            </Section>
          )}
          {table.kind === 'multivar' && draft.type === 'panels' && (
            <Section title="Panels">
              <div className="pg">
                <P label="One panel for each value of:">
                  <Sel className="inp sm panels-by" value={draft.panels?.by ?? ''} onChange={(v) => set({ panels: { ...draft.panels, by: v } })} options={table.dataSets.filter((d) => d.text?.some((t) => t)).map((d) => ({ id: d.id, label: d.title }))} />
                </P>
                <P label="X:">
                  <Sel value={draft.panels?.x ?? ''} onChange={(v) => set({ panels: { ...draft.panels, x: v } })} options={table.dataSets.filter((d) => !d.text?.some((t) => t)).map((d) => ({ id: d.id, label: d.title }))} />
                </P>
                <P label="Y:">
                  <Sel value={draft.panels?.y ?? ''} onChange={(v) => set({ panels: { ...draft.panels, y: v } })} options={table.dataSets.filter((d) => !d.text?.some((t) => t)).map((d) => ({ id: d.id, label: d.title }))} />
                </P>
              </div>
            </Section>
          )}
        </>
      )}
      <Section title="Size and legend">
        <div className="pg">
          <P label="Plot height:">
            <NumberInput value={draft.plotHeight} min={60} max={1500} onChange={(v) => v !== null && set({ plotHeight: v })} />
          </P>
          {(family === 'xy' || family === 'survival') && (
            <P label="Plot width:">
              <NumberInput value={draft.plotWidth ?? 360} min={60} max={2000} onChange={(v) => v !== null && set({ plotWidth: v })} />
            </P>
          )}
          <span className="pc wide">
            <label className="check-row">
              <input type="checkbox" checked={draft.showLegend ?? family !== 'column'} onChange={(e) => set({ showLegend: e.target.checked })} /> Show legend
            </label>
{' '}
            <select className="legend-place" value={draft.legendPlace ?? 'right'} disabled={!(draft.showLegend ?? family !== 'column')} onChange={(e) => set({ legendPlace: e.target.value as 'right' | 'bottom', legendPos: undefined })}>
              <option value="right">at the right</option>
              <option value="bottom">below, centred</option>
            </select>
          </span>
          {family === 'column' && (
              <label className="check-row">
                <input type="checkbox" className="show-n" checked={!!draft.showN} onChange={(e) => set({ showN: e.target.checked })} /> Show "n =" under each group
              </label>
            )}
        </div>
      </Section>
      {(family === 'column' || family === 'xy') && (
        <Section title="Individual formatting">
          <label className={`check-row ${draft.pointFormats && Object.keys(draft.pointFormats).length ? '' : 'disabled'}`}>
            <input type="checkbox" checked={false} disabled={!draft.pointFormats || !Object.keys(draft.pointFormats).length} onChange={(e) => e.target.checked && set({ pointFormats: undefined })} /> Remove all individual formatting
            {draft.pointFormats && Object.keys(draft.pointFormats).length ? ` (${Object.keys(draft.pointFormats).length} point${Object.keys(draft.pointFormats).length > 1 ? 's' : ''})` : ''}
          </label>
          <p className="muted">Right-click a point on the graph and choose Format This Point to give it its own symbol, size or color.</p>
        </Section>
      )}
    </div>
  );
}

function AnnotationsTab({ draft, setDraft }: { draft: Graph; setDraft: (g: Graph) => void }) {
  const a: Annotations = draft.annotations ?? { show: 'none', decimals: null, fontSize: 10, color: '#222222' };
  const set = (patch: Partial<Annotations>) => setDraft({ ...draft, annotations: { ...a, ...patch } });
  return (
    <div className="pform">
      <Section title={draft.type === 'heatmap' ? 'Label each cell' : 'Above bar & error bar'}>
        <div className="radios">
          <label className="check-row">
            <input type="radio" checked={a.show === 'none'} onChange={() => set({ show: 'none' })} /> Show nothing
          </label>
          <label className="check-row">
            <input type="radio" checked={a.show === 'value'} onChange={() => set({ show: 'value' })} /> Plotted value (mean or median)
          </label>
          <label className="check-row">
            <input type="radio" checked={a.show === 'n'} onChange={() => set({ show: 'n' })} /> Sample size
          </label>
        </div>
      </Section>
      <Section title="Format" off={a.show === 'none'}>
        <div className="pg">
          <P label="Decimals:">
            <Sel value={a.decimals === null ? -1 : a.decimals} onChange={(v) => set({ decimals: v < 0 ? null : v })} options={[{ id: -1, label: 'Auto' }, ...[0, 1, 2, 3, 4].map((d) => ({ id: d, label: String(d) }))]} />
          </P>
          <P label="Font size:">
            <Sel value={a.fontSize} onChange={(v) => set({ fontSize: v })} options={[7, 8, 9, 10, 11, 12, 14, 16, 18].map((v) => ({ id: v, label: `${v} pt` }))} />
          </P>
          <P label="Color:">
            <ColorPick value={a.color} onChange={(c) => set({ color: c })} />
          </P>
        </div>
      </Section>
    </div>
  );
}

export function FormatGraphDialog({ graphId, dataSetId, tab }: { graphId: Id; dataSetId?: Id; tab?: FormatGraphTab | 'colors' | 'stars' }) {
  const { draft, setDraft, apply, table } = useGraphDraft(graphId);
  const [dsId, setDsId] = useState<string>(dataSetId ?? (draft.dataSetIds.length > 1 ? ALL : draft.dataSetIds[0] ?? ALL));
  const [t, setT] = useState<FormatGraphTab>(tab === 'colors' || tab === 'stars' || !tab ? 'appearance' : tab);
  if (!table) return null;
  const family = familyOf(table);
  const tabs: { id: FormatGraphTab; label: string }[] = [
    { id: 'appearance', label: draft.type === 'heatmap' ? 'Color Mapping' : 'Appearance' },
    { id: 'sets', label: 'Data on this graph' },
    { id: 'settings', label: 'Size and layout' },
    ...(family !== 'xy' && family !== 'survival' && family !== 'parts' ? [{ id: 'annotations' as const, label: draft.type === 'heatmap' ? 'Labels' : 'Annotations' }] : []),
  ];
  return (
    <Modal
      title="Format Graph"
      onOk={() => {
        apply('Format graph');
        closeDialog();
      }}
      onApply={() => apply('Format graph')}
      onCancel={closeDialog}
      width={1060}
      extraButtons={
        <button className="btn" onClick={() => openDialog({ kind: 'graphType', graphId })}>
          Change Graph Type…
        </button>
      }
    >
      <div className="fmt-layout">
        <div className="fmt-controls">
          <div className="tab-list" role="tablist">
            {tabs.map((x) => (
              <button key={x.id} role="tab" aria-selected={t === x.id} className={`tab ${t === x.id ? 'on' : ''}`} onClick={() => setT(x.id)}>
                {x.label}
              </button>
            ))}
          </div>
          {t === 'appearance' && <Appearance draft={draft} setDraft={setDraft} table={table} dsId={dsId} setDsId={setDsId} />}
          {t === 'sets' && <DataSetsTab draft={draft} setDraft={setDraft} table={table} />}
          {t === 'settings' && <SettingsTab draft={draft} setDraft={setDraft} table={table} />}
          {t === 'annotations' && <AnnotationsTab draft={draft} setDraft={setDraft} />}
        </div>
        <div className="fmt-preview">
          <div className="side-head">Preview</div>
          <GraphPreview graph={draft} table={table} />
        </div>
      </div>
    </Modal>
  );
}

function SurvivalAppearance({ draft, setDraft, table, dsId, setDsId }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable; dsId: string; setDsId: (id: string) => void }) {
  const ids = draft.dataSetIds;
  const target = dsId === ALL ? ids : [dsId];
  const fmt: DataSetFormat = draft.formats[target[0]] ?? formatFor(0, draft.colorScheme);
  const setFmt = (patch: Partial<DataSetFormat>) => {
    const formats = { ...draft.formats };
    target.forEach((id, i) => (formats[id] = { ...(formats[id] ?? formatFor(i, draft.colorScheme)), ...patch }));
    setDraft({ ...draft, formats });
  };
  const titleOf = (id: Id) => table.dataSets.find((d) => d.id === id)?.title ?? '?';
  return (
    <div className="pform">
      <div className="ds-pick">
        <span className="bold">Data set:</span>
        <select className="inp" value={dsId} onChange={(e) => setDsId(e.target.value)} aria-label="Data set">
          <option value={ALL}>--- Change ALL data sets ---</option>
          {ids.map((id) => (
            <option key={id} value={id}>
              {table.name}:{titleOf(id)}
            </option>
          ))}
        </select>
      </div>
      <Section title="Survival curve">
        <div className="pg">
          <P label="Color:">
            <ColorPick value={fmt.lineColor ?? fmt.color} onChange={(c) => setFmt({ lineColor: c, color: c })} />
          </P>
          <P label="Thickness:">
            <ThickSelect value={fmt.lineWidth} onChange={(v) => setFmt({ lineWidth: v })} />
          </P>
          <P label="Pattern:">
            <PatternSelect value={fmt.linePattern ?? 'solid'} onChange={(v) => setFmt({ linePattern: v })} />
          </P>
        </div>
      </Section>
      <Section title="Area fill under the curve" checked={!!fmt.showArea} onCheck={(v) => setFmt({ showArea: v })}>
        <div className="pg">
          <P label="Fill color:">
            <ColorPick value={fmt.areaColor ?? fmt.lineColor ?? fmt.color} onChange={(c) => setFmt({ areaColor: c })} disabled={!fmt.showArea} />
          </P>
          <P label="Transparency:">
            <Sel value={Math.round((1 - (fmt.areaOpacity ?? 0.25)) * 10) * 10} onChange={(v) => setFmt({ areaOpacity: 1 - v / 100 })} options={OPACITY.map((o) => ({ id: o, label: `${o}%` }))} />
          </P>
        </div>
      </Section>
      <Section title={draft.type === 'survivalPoints' ? 'Symbols' : 'Censored tick marks'}>
        <div className="pg">
          {draft.type === 'survivalPoints' && (
            <P label="Shape:">
              <ShapePick value={fmt.symbolShape} onChange={(v) => setFmt({ symbolShape: v })} />
            </P>
          )}
          <P label="Size:">
            <Sel value={fmt.symbolSize} onChange={(v) => setFmt({ symbolSize: v })} options={[3, 4, 5, 6, 7, 8, 10, 12, 14].map((v) => ({ id: v, label: String(v) }))} />
          </P>
        </div>
      </Section>
      <Section title="Legend">
        <label className="check-row">
          <input type="checkbox" checked={fmt.legend !== false} onChange={(e) => setFmt({ legend: e.target.checked })} /> Show this data set in the legend
        </label>
        {dsId !== ALL && <LegendText fmt={fmt} setFmt={setFmt} title={titleOf(dsId)} />}
      </Section>
    </div>
  );
}

function PartsAppearance({ draft, setDraft, table }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable }) {
  const p = { ...PIE_DEFAULTS, ...draft.pie };
  const set = (patch: Partial<typeof p>) => setDraft({ ...draft, pie: { ...p, ...patch } });
  const setColor = (row: number, c: string) => {
    const colors = [...(p.colors ?? [])];
    while (colors.length <= row) colors.push(null);
    colors[row] = c;
    set({ colors });
  };
  const rows = Array.from({ length: table.rowCount }, (_, r) => r).filter((r) => table.dataSets.some((d) => (d.sub[0]?.[r] ?? 0) > 0));
  return (
    <div className="pform">
      <Section title="Labels on slices">
        <Sel
          className="inp"
          value={p.labels}
          onChange={(v) => set({ labels: v })}
          options={[
            { id: 'percent', label: 'Percent of total' },
            { id: 'value', label: 'Value' },
            { id: 'category', label: 'Category (row title)' },
            { id: 'categoryPercent', label: 'Category and percent' },
            { id: 'none', label: 'No labels' },
          ]}
        />
      </Section>
      <Section title="Shape">
        <div className="pg">
          {draft.type !== 'partsBar' && (
            <P label="Start angle (degrees clockwise from 12 o'clock):">
              <NumberInput value={p.start} onChange={(v) => set({ start: v ?? 0 })} />
            </P>
          )}
          {draft.type === 'donut' && (
            <P label="Hole size (% of diameter):">
              <NumberInput value={p.hole} onChange={(v) => set({ hole: Math.max(0, Math.min(90, v ?? 50)) })} />
            </P>
          )}
          <P label="Size (diameter):">
            <NumberInput value={draft.plotHeight} min={80} max={1200} onChange={(v) => v !== null && setDraft({ ...draft, plotHeight: v, pie: p })} />
          </P>
        </div>
      </Section>
      <Section title="Borders">
        <div className="pg">
          <P label="Outer border:">
            <ColorPick value={p.border} onChange={(c) => set({ border: c })} label="Outer border color" />
          </P>
          <P label="Thickness:">
            <ThickSelect value={p.borderWidth} onChange={(v) => set({ borderWidth: v })} />
          </P>
          <P label="Between slices:">
            <ColorPick value={p.innerBorder ?? p.border} onChange={(c) => set({ innerBorder: c })} label="Inner border color" />
          </P>
          <P label="Thickness:">
            <ThickSelect value={p.innerBorderWidth ?? p.borderWidth} onChange={(v) => set({ innerBorderWidth: v })} />
          </P>
        </div>
      </Section>
      <Section title="Slices">
        <table className="slice-table">
          <thead>
            <tr>
              <th>Category</th>
              <th>Color</th>
              {draft.type !== 'partsBar' && <th>Explode</th>}
              <th>Hide</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r}>
                <td>{table.rowTitles[r] ?? `Row ${r + 1}`}</td>
                <td>
                  <ColorPick value={sliceColor(draft, r)} onChange={(c) => setColor(r, c)} label={`Color of ${table.rowTitles[r] ?? `row ${r + 1}`}`} />
                </td>
                {draft.type !== 'partsBar' && (
                  <td>
                    <Sel value={p.explode?.[r] ?? 0} onChange={(v) => set({ explode: setAt(p.explode, r, v) })} options={[0, 5, 10, 15, 20, 30, 40].map((v) => ({ id: v, label: v ? `${v}%` : 'None' }))} />
                  </td>
                )}
                <td>
                  <input type="checkbox" checked={!!p.hidden?.[r]} aria-label={`Hide ${table.rowTitles[r] ?? `row ${r + 1}`}`} onChange={(e) => set({ hidden: setAt(p.hidden, r, e.target.checked) })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {p.colors?.some(Boolean) && (
          <button className="btn" onClick={() => set({ colors: undefined })}>
            Use the color scheme for every slice
          </button>
        )}
      </Section>
      {draft.type !== 'partsBar' && (
        <Section title="Show the total" checked={!!p.showTotal} onCheck={(v) => set({ showTotal: v })}>
          <div className="pg">
            <P label="Prefix:">
              <input className="inp sm" value={p.totalPrefix ?? ''} onChange={(e) => set({ totalPrefix: e.target.value })} aria-label="Total prefix" placeholder="Total: " />
            </P>
            <P label="Suffix:">
              <input className="inp sm" value={p.totalSuffix ?? ''} onChange={(e) => set({ totalSuffix: e.target.value })} aria-label="Total suffix" />
            </P>
          </div>
          <p className="muted">{draft.type === 'donut' ? 'The total is shown in the middle of each donut.' : 'The total is shown under each pie.'}</p>
        </Section>
      )}
      {(draft.type === 'pie' || draft.type === 'donut') && (
        <Section title="Pie of pies" checked={!!p.ofPie?.on} onCheck={(v) => set({ ofPie: { ...OF_PIE_DEFAULTS, ...p.ofPie, on: v } })}>
          <p className="muted">The small slices are added together into one slice, and broken out into a second chart beside it. This needs a graph of one column.</p>
          <div className="pg">
            <P label="Break out:">
              <Sel
                className="inp sm ofpie-mode"
                value={p.ofPie?.mode ?? 'smallest'}
                onChange={(v) => set({ ofPie: { ...OF_PIE_DEFAULTS, ...p.ofPie, on: true, mode: v } })}
                options={[
                  { id: 'smallest' as const, label: 'The smallest slices' },
                  { id: 'under' as const, label: 'Slices under a size' },
                  { id: 'rows' as const, label: 'The slices I tick' },
                ]}
              />
            </P>
            {(p.ofPie?.mode ?? 'smallest') === 'smallest' && (
              <P label="How many:">
                <NumberInput value={p.ofPie?.count ?? 3} min={2} max={20} onChange={(v) => set({ ofPie: { ...OF_PIE_DEFAULTS, ...p.ofPie, on: true, count: v ?? 3 } })} />
              </P>
            )}
            {p.ofPie?.mode === 'under' && (
              <P label="Smaller than (%):">
                <NumberInput value={p.ofPie?.under ?? 10} min={1} max={50} onChange={(v) => set({ ofPie: { ...OF_PIE_DEFAULTS, ...p.ofPie, on: true, under: v ?? 10 } })} />
              </P>
            )}
            <P label="Second chart:">
              <Sel
                className="inp sm ofpie-shape"
                value={p.ofPie?.shape ?? 'pie'}
                onChange={(v) => set({ ofPie: { ...OF_PIE_DEFAULTS, ...p.ofPie, on: true, shape: v } })}
                options={[
                  { id: 'pie' as const, label: 'A second pie' },
                  { id: 'bar' as const, label: 'A stacked bar' },
                ]}
              />
            </P>
            <P label="Name of the combined slice:">
              <input className="inp sm ofpie-label" value={p.ofPie?.label ?? 'Other'} aria-label="Name of the combined slice" onChange={(e) => set({ ofPie: { ...OF_PIE_DEFAULTS, ...p.ofPie, on: true, label: e.target.value } })} />
            </P>
          </div>
          {p.ofPie?.mode === 'rows' && (
            <table className="slice-table ofpie-rows">
              <tbody>
                {rows.map((r) => (
                  <tr key={r}>
                    <td>{table.rowTitles[r] ?? `Row ${r + 1}`}</td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Break out ${table.rowTitles[r] ?? `row ${r + 1}`}`}
                        checked={(p.ofPie?.rows ?? []).includes(r)}
                        onChange={(e) => {
                          const cur = new Set(p.ofPie?.rows ?? []);
                          if (e.target.checked) cur.add(r);
                          else cur.delete(r);
                          set({ ofPie: { ...OF_PIE_DEFAULTS, ...p.ofPie, on: true, rows: [...cur].sort((a, b) => a - b) } });
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      )}
      <Section title="Legend">
        <label className="check-row">
          <input type="checkbox" checked={draft.showLegend ?? true} onChange={(e) => setDraft({ ...draft, showLegend: e.target.checked })} /> Show a legend of the categories
        </label>
      </Section>
    </div>
  );
}

/** Legend text for one data set: linked to the column title until the user types their own. */
function LegendText({ fmt, setFmt, title }: { fmt: DataSetFormat; setFmt: (p: Partial<DataSetFormat>) => void; title: string }) {
  return (
    <span className="pc wide legend-text">
      <span className="pl">Legend text:</span>
      <input className="inp" value={fmt.legendText ?? title} aria-label="Legend text" onChange={(e) => setFmt({ legendText: e.target.value === title ? undefined : e.target.value })} />
      {fmt.legendText !== undefined && (
        <label className="check-row">
          <input type="checkbox" checked={false} onChange={(e) => e.target.checked && setFmt({ legendText: undefined })} /> Revert legend to column title
        </label>
      )}
    </span>
  );
}

function setAt<T>(list: (T | null)[] | undefined, i: number, v: T): (T | null)[] {
  const out = [...(list ?? [])];
  while (out.length <= i) out.push(null);
  out[i] = v;
  return out;
}
