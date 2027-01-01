import { useMemo, useState } from 'react';
import { graphTable } from '../../model/table';
import { Field, Modal } from '../Modal';
import { closeDialog, showToast, useStore } from '../../model/store';
import type { DataTable, Graph, Id } from '../../model/types';
import { exportGraph, graphSvg, preparedSvg, type ExportColor, type ExportFormat, type ExportOptions } from '../../graph/export';
import type { TiffCompression } from '../../graph/imageWriters';
import { addGraphOf } from '../../actions';
import { ColorPick, P, Section, Sel, ShapePick } from './controls';
import { allSchemes, deleteUserScheme, noteSchemeUsed, saveUserScheme, userSchemes } from '../../graph/schemes';
import { applyScheme, formatFor } from '../../graph/defaults';
import { edit } from '../../model/store';
import { GraphPreview, useGraphDraft } from './FormatGraph';

export { ChangeGraphTypeDialog as GraphTypeDialog } from './ChangeGraphType';
export { FormatGraphDialog } from './FormatGraph';
export { FormatAxesDialog } from './FormatAxes';
export { PairwiseDialog, DEFAULT_STARS } from './Pairwise';

// ---------------- color scheme ----------------
export function ColorSchemeDialog({ graphId }: { graphId: Id }) {
  const { draft, setDraft, apply, table } = useGraphDraft(graphId);
  const schemes = allSchemes();
  if (!table) return null;
  const pick = (id: string) => {
    const next = structuredClone(draft);
    applyScheme(next, id);
    setDraft(next);
  };
  const at = schemes.findIndex((x) => x.id === draft.colorScheme);
  const stepBy = (d: number) => pick(schemes[(Math.max(0, at) + d + schemes.length) % schemes.length].id);
  const ok = () => {
    noteSchemeUsed(draft.colorScheme);
    apply('Color scheme');
  };
  return (
    <Modal
      title="Browse Color Schemes"
      onOk={() => {
        ok();
        closeDialog();
      }}
      onApply={ok}
      onCancel={closeDialog}
      width={900}
    >
      <div className="scheme-step">
        <button className="round-arrow" onClick={() => stepBy(-1)} aria-label="Previous color scheme" title="Previous color scheme">
          ◀
        </button>
        <select className="inp" value={at >= 0 ? draft.colorScheme : ''} onChange={(e) => pick(e.target.value)} aria-label="Color scheme">
          {at < 0 && <option value="">(custom colors)</option>}
          {schemes.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <button className="round-arrow" onClick={() => stepBy(1)} aria-label="Next color scheme" title="Next color scheme">
          ▶
        </button>
      </div>
      <div className="fmt-layout">
        <div className="fmt-controls scheme-list" role="listbox" aria-label="Color schemes">
          {schemes.map((x) => (
            <button key={x.id} role="option" aria-selected={draft.colorScheme === x.id} className={`scheme-row ${draft.colorScheme === x.id ? 'on' : ''}`} onClick={() => pick(x.id)}>
              <span className="scheme-name">{x.name}</span>
              <span className="swatches">
                {x.colors.slice(0, 6).map((c, i) => (
                  <span key={i} style={{ background: c }} />
                ))}
              </span>
            </button>
          ))}
        </div>
        <div className="fmt-preview">
          <div className="side-head">Preview</div>
          <GraphPreview graph={draft} table={table} />
        </div>
      </div>
    </Modal>
  );
}

/** Save the colours of a graph as a colour scheme of the user's own, and delete old ones. */
export function DefineSchemeDialog({ graphId }: { graphId: Id }) {
  const graph = useStore((s) => s.project.graphs[graphId]);
  const [name, setName] = useState('My colors');
  const [list, setList] = useState(userSchemes());
  if (!graph) return null;
  const colors = graph.pie
    ? Array.from({ length: 8 }, (_, r) => graph.pie?.colors?.[r] ?? allSchemes().find((x) => x.id === graph.colorScheme)?.colors[r % 8] ?? '#000000')
    : graph.dataSetIds.map((id, i) => graph.formats[id]?.color ?? formatFor(i, graph.colorScheme).color);
  const first = graph.dataSetIds[0];
  const barOpacity = (first ? graph.formats[first]?.barOpacity : undefined) ?? 0.3;
  return (
    <Modal
      title="Define Color Scheme"
      onOk={() => {
        if (!name.trim()) return showToast('Type a name for the color scheme.', 'error');
        if (!colors.length) return showToast('This graph has no data sets to take colors from.', 'error');
        const sc = saveUserScheme(name.trim(), colors, barOpacity);
        noteSchemeUsed(sc.id);
        edit('Define color scheme', (p) => void (p.graphs[graphId].colorScheme = sc.id));
        closeDialog();
      }}
      onCancel={closeDialog}
      width={520}
    >
      <div className="form">
        <p className="muted">The new scheme takes the colors of this graph's data sets, in order. It is kept on this computer and listed at the top of the color scheme menu.</p>
        <Field label="Name">
          <input className="inp" value={name} onChange={(e) => setName(e.target.value)} aria-label="Scheme name" autoFocus />
        </Field>
        <div className="swatches big">
          {colors.map((c, i) => (
            <span key={i} style={{ background: c }} title={c} />
          ))}
        </div>
        {list.length > 0 && (
          <>
            <div className="side-head">Your color schemes</div>
            {list.map((x) => (
              <div key={x.id} className="scheme-row">
                <span className="scheme-name">{x.name}</span>
                <span className="swatches">
                  {x.colors.slice(0, 6).map((c, i) => (
                    <span key={i} style={{ background: c }} />
                  ))}
                </span>
                <button
                  className="btn"
                  onClick={() => {
                    deleteUserScheme(x.id);
                    setList(userSchemes());
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </Modal>
  );
}

/** Format one point: symbol, size and colour, apart from the rest of its data set. */
/** Format Points from the data table: the selected cells' points get their own look on every graph of the table. */
export function FormatTablePointsDialog({ tableId, points }: { tableId: Id; points: { dataSetId: Id; row: number }[] }) {
  const project = useStore((s) => s.project);
  const graphs = Object.values(project.graphs).filter((g) => g.tableId === tableId && points.some((pt) => g.dataSetIds.includes(pt.dataSetId)));
  const first = graphs[0];
  const f0 = first ? (first.formats[points[0].dataSetId] ?? formatFor(0, first.colorScheme)) : null;
  const o = first?.pointFormats?.[`${points[0].dataSetId}:${points[0].row}`] ?? {};
  const [color, setColor] = useState(o.color ?? f0?.color ?? '#c0504d');
  const [shape, setShape] = useState(o.symbolShape ?? f0?.symbolShape ?? 'circle');
  const [size, setSize] = useState(o.symbolSize ?? f0?.symbolSize ?? 7);
  const apply = (revert: boolean) =>
    edit(revert ? 'Revert point formats' : 'Format points', (p) => {
      for (const g0 of graphs) {
        const g = p.graphs[g0.id];
        const pf = { ...(g.pointFormats ?? {}) };
        for (const pt of points) {
          if (!g.dataSetIds.includes(pt.dataSetId)) continue;
          const key = `${pt.dataSetId}:${pt.row}`;
          if (revert) delete pf[key];
          else pf[key] = { color, symbolShape: shape, symbolSize: size };
        }
        g.pointFormats = pf;
      }
    });
  if (!graphs.length) {
    return (
      <Modal title="Format Points" onOk={closeDialog} onCancel={closeDialog} width={420}>
        <p>No graph of this table shows the selected values yet. Make a graph first, then format its points here.</p>
      </Modal>
    );
  }
  return (
    <Modal
      title="Format Points"
      onOk={() => {
        apply(false);
        closeDialog();
      }}
      onApply={() => apply(false)}
      onCancel={closeDialog}
      width={460}
      extraButtons={
        <button
          className="btn"
          onClick={() => {
            apply(true);
            closeDialog();
          }}
        >
          Revert to Data Set Format
        </button>
      }
    >
      <div className="pform">
        <p className="muted">
          {points.length} selected value{points.length === 1 ? '' : 's'}, on {graphs.length} graph{graphs.length === 1 ? '' : 's'}: {graphs.map((g) => g.name).join(', ')}. Other points keep the data set's format.
        </p>
        <Section title="Symbol">
          <div className="pg">
            <P label="Shape:">
              <ShapePick value={shape} onChange={setShape} color={color} />
            </P>
            <P label="Size:">
              <Sel value={size} onChange={setSize} options={[3, 4, 5, 6, 7, 8, 10, 12, 14, 18, 24].map((v) => ({ id: v, label: String(v) }))} />
            </P>
            <P label="Color:">
              <ColorPick value={color} onChange={setColor} />
            </P>
          </div>
        </Section>
      </div>
    </Modal>
  );
}

export function FormatPointDialog({ graphId, dataSetId, row }: { graphId: Id; dataSetId: Id; row: number }) {
  const graph = useStore((s) => s.project.graphs[graphId]);
  const allTables = useStore((s) => s.project.tables);
  const table = useMemo(() => (graph ? graphTable(allTables, graph) : undefined), [allTables, graph]);
  const key = `${dataSetId}:${row}`;
  const f = graph ? (graph.formats[dataSetId] ?? formatFor(Math.max(0, graph.dataSetIds.indexOf(dataSetId)), graph.colorScheme)) : null;
  const o = graph?.pointFormats?.[key] ?? {};
  const [color, setColor] = useState(o.color ?? f?.color ?? '#000000');
  const [shape, setShape] = useState(o.symbolShape ?? f?.symbolShape ?? 'circle');
  const [size, setSize] = useState(o.symbolSize ?? f?.symbolSize ?? 7);
  if (!graph || !table || !f) return null;
  const ds = table.dataSets.find((d) => d.id === dataSetId);
  const rowName = table.rowTitles[row] || (table.x?.[row] !== undefined && table.x?.[row] !== null ? `X = ${table.x[row]}` : `Row ${row + 1}`);
  const ok = () =>
    edit('Format point', (p) => {
      const g = p.graphs[graphId];
      g.pointFormats = { ...(g.pointFormats ?? {}), [key]: { color, symbolShape: shape, symbolSize: size } };
    });
  return (
    <Modal
      title="Format This Point"
      onOk={() => {
        ok();
        closeDialog();
      }}
      onApply={ok}
      onCancel={closeDialog}
      width={460}
    >
      <div className="pform">
        <p className="muted">
          {ds?.title ?? 'Data set'}, {rowName}. Other points keep the data set's format.
        </p>
        <Section title="Symbol">
          <div className="pg">
            <P label="Shape:">
              <ShapePick value={shape} onChange={setShape} color={color} />
            </P>
            <P label="Size:">
              <Sel value={size} onChange={setSize} options={[3, 4, 5, 6, 7, 8, 10, 12, 14, 18, 24].map((v) => ({ id: v, label: String(v) }))} />
            </P>
            <P label="Color:">
              <ColorPick value={color} onChange={setColor} />
            </P>
          </div>
        </Section>
      </div>
    </Modal>
  );
}

// ---------------- export ----------------
const EXPORT_FORMATS: { id: ExportFormat; label: string; raster: boolean; note: string }[] = [
  { id: 'pdf', label: 'PDF', raster: false, note: 'Vector' },
  { id: 'svg', label: 'SVG', raster: false, note: 'Vector' },
  { id: 'tif', label: 'TIF', raster: true, note: 'Image' },
  { id: 'png', label: 'PNG', raster: true, note: 'Image' },
  { id: 'jpg', label: 'JPG', raster: true, note: 'Image' },
  { id: 'bmp', label: 'BMP', raster: true, note: 'Image' },
];
const UNITS = { in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72, px: 1 } as const;
type Unit = keyof typeof UNITS;

function loadExportDefaults() {
  try {
    return JSON.parse(localStorage.getItem('gs.export.defaults') ?? '{}') as Partial<{ format: ExportFormat; dpi: number; color: ExportColor; compression: TiffCompression; bg: 'white' | 'clear'; unit: Unit }>;
  } catch {
    return {};
  }
}

/** Export one graph, or every graph of the project, as journals ask: format, resolution, color model, compression, size. */
export function ExportDialog({ graphId }: { graphId: Id }) {
  const project = useStore((s) => s.project);
  const graph = project.graphs[graphId];
  const table = graph ? graphTable(project.tables, graph) : undefined;
  const saved = loadExportDefaults();
  const [format, setFormat] = useState<ExportFormat>(saved.format ?? ((localStorage.getItem('gs.export.format') as ExportFormat) || 'png'));
  const [dpi, setDpi] = useState(saved.dpi ?? (Number(localStorage.getItem('gs.export.dpi')) || 300));
  const [bg, setBg] = useState<'white' | 'clear'>(saved.bg ?? 'white');
  const [color, setColor] = useState<ExportColor>(saved.color ?? 'rgb');
  const [compression, setCompression] = useState<TiffCompression>(saved.compression ?? 'lzw');
  const [sizeMode, setSizeMode] = useState<'actual' | 'scale' | 'width'>('actual');
  const [scale, setScale] = useState(100);
  const [unit, setUnit] = useState<Unit>(saved.unit ?? 'in');
  const [quality, setQuality] = useState(95);
  const [which, setWhich] = useState<'this' | 'all'>('this');
  const [allMode, setAllMode] = useState<'onePdf' | 'files'>('onePdf');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const base = useMemo(() => (graph && table ? graphSvg(graph, table) : { width: 600, height: 400 }), [graph, table]);
  const [widthVal, setWidthVal] = useState(() => +(base.width / UNITS[saved.unit ?? 'in']).toFixed(2));
  if (!graph || !table) return null;
  const raster = format !== 'pdf' && format !== 'svg';
  const clearOk = format === 'png' || format === 'svg' || format === 'pdf' || format === 'tif';
  const colorOptions: { id: ExportColor; label: string }[] = [
    { id: 'rgb', label: format === 'tif' || format === 'png' ? 'RGB color (24-bit)' : 'RGB color' },
    { id: 'gray', label: raster ? 'Grayscale (8-bit)' : 'Grayscale' },
    ...(format === 'tif' ? [{ id: 'mono' as ExportColor, label: 'Monochrome (1-bit black and white)' }, { id: 'cmyk' as ExportColor, label: 'CMYK (for print)' }] : []),
  ];
  const colorNow = colorOptions.some((c) => c.id === color) ? color : 'rgb';
  const factor = sizeMode === 'width' ? (widthVal * UNITS[unit]) / base.width : sizeMode === 'scale' ? scale / 100 : 1;
  const w = base.width * factor;
  const h = base.height * factor;
  const graphs = project.order.map((id) => project.graphs[id]).filter((g): g is Graph => !!g && !!project.tables[g.tableId]);
  const optsFor = (g: Graph, t: DataTable): ExportOptions => {
    const b = g.id === graph.id ? base : graphSvg(g, t);
    return {
      format,
      dpi,
      transparent: bg === 'clear' && clearOk && format !== 'pdf',
      color: colorNow,
      compression,
      widthPx: sizeMode === 'width' ? widthVal * UNITS[unit] : undefined,
      scale: sizeMode === 'scale' ? scale / 100 : sizeMode === 'width' ? (widthVal * UNITS[unit]) / b.width : 1,
      jpegQuality: quality / 100,
    };
  };
  const safe = (n: string) => n.replace(/[\\/:*?"<>|]/g, '_');
  const go = async () => {
    setBusy(true);
    try {
      if (remember) localStorage.setItem('gs.export.defaults', JSON.stringify({ format, dpi, color: colorNow, compression, bg, unit }));
      if (which === 'this') {
        const bytes = await exportGraph(graph, table, optsFor(graph, table));
        const path = await window.gs.exportSave({ defaultName: `${safe(graph.name)}.${format}`, ext: format, bytes });
        if (path) {
          showToast(`Exported to ${path}`);
          closeDialog();
        }
      } else if (format === 'pdf' && allMode === 'onePdf') {
        const pages = graphs.map((g) => {
          const t = graphTable(project.tables, g)!;
          const p = preparedSvg(g, t, optsFor(g, t));
          return { svg: p.svg, widthPt: (p.width * 72) / 96, heightPt: (p.height * 72) / 96 };
        });
        const bytes = await window.gs.exportPdfPages({ pages });
        const path = await window.gs.exportSave({ defaultName: `${safe(project.title || 'Graphs')}.pdf`, ext: 'pdf', bytes });
        if (path) {
          showToast(`Exported ${graphs.length} graphs to ${path}`);
          closeDialog();
        }
      } else {
        const folder = await window.gs.exportPickFolder();
        if (!folder) return;
        const used = new Set<string>();
        for (const g of graphs) {
          const t = graphTable(project.tables, g)!;
          let name = `${safe(g.name)}.${format}`;
          for (let k = 2; used.has(name); k++) name = `${safe(g.name)} (${k}).${format}`;
          used.add(name);
          await window.gs.exportWriteInFolder({ folder, name, bytes: await exportGraph(g, t, optsFor(g, t)) });
        }
        showToast(`Exported ${graphs.length} graphs to ${folder}`);
        closeDialog();
      }
    } catch (e) {
      showToast(`Export failed: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Export Graph" onOk={go} okLabel={busy ? 'Exporting…' : 'OK'} okDisabled={busy} onCancel={closeDialog} width={700}>
      <div className="export-dlg">
        <div className="export-formats">
          <div className="bold small">File format</div>
          {EXPORT_FORMATS.map((f) => (
            <button key={f.id} className={`fmt-tile ${format === f.id ? 'on' : ''}`} onClick={() => setFormat(f.id)} aria-pressed={format === f.id}>
              <span className="fmt-ext">{f.label}</span>
              <span className="muted small">{f.note}</span>
            </button>
          ))}
        </div>
        <div className="pform">
          <Section title="Options">
            <div className="pg">
              <P label="Background:">
                <Sel value={clearOk ? bg : 'white'} disabled={!clearOk} onChange={setBg} options={[{ id: 'white', label: 'White' }, { id: 'clear', label: 'Clear (transparent)' }]} />
              </P>
              <P label="Resolution:">
                <Sel value={dpi} disabled={!raster} onChange={setDpi} options={[72, 100, 150, 300, 600, 1200].map((d) => ({ id: d, label: `${d} dpi` }))} />
              </P>
              <P label="Color model:">
                <Sel value={colorNow} onChange={setColor} options={colorOptions} />
              </P>
              {format === 'tif' && (
                <P label="Compression:">
                  <Sel value={compression} onChange={setCompression} options={[{ id: 'lzw', label: 'LZW (lossless, recommended)' }, { id: 'packbits', label: 'PackBits (lossless)' }, { id: 'none', label: 'None' }]} />
                </P>
              )}
              {format === 'jpg' && (
                <P label="Quality:">
                  <Sel value={quality} onChange={setQuality} options={[100, 95, 90, 80, 70].map((q) => ({ id: q, label: `${q}%` }))} />
                </P>
              )}
            </div>
          </Section>
          <Section title="Size">
            <div className="radios">
              <label className="check-row">
                <input type="radio" checked={sizeMode === 'actual'} onChange={() => setSizeMode('actual')} /> Actual size
              </label>
              <label className="check-row">
                <input type="radio" checked={sizeMode === 'width'} onChange={() => setSizeMode('width')} /> Width of the whole graph:&nbsp;
                <input aria-label="Width" type="number" min={0.5} step={0.1} value={widthVal} disabled={sizeMode !== 'width'} onChange={(e) => setWidthVal(+e.target.value || widthVal)} style={{ width: 70 }} />
                &nbsp;
                <select
                  aria-label="Unit"
                  value={unit}
                  disabled={sizeMode !== 'width'}
                  onChange={(e) => {
                    const u = e.target.value as Unit;
                    setWidthVal(+((widthVal * UNITS[unit]) / UNITS[u]).toFixed(u === 'px' || u === 'pt' ? 0 : 2));
                    setUnit(u);
                  }}
                >
                  <option value="in">inches</option>
                  <option value="cm">cm</option>
                  <option value="mm">mm</option>
                  <option value="pt">points</option>
                  <option value="px">pixels at 96 dpi</option>
                </select>
              </label>
              <label className="check-row">
                <input type="radio" checked={sizeMode === 'scale'} onChange={() => setSizeMode('scale')} /> Scale:&nbsp;
                <Sel value={scale} disabled={sizeMode !== 'scale'} onChange={setScale} options={[25, 50, 75, 100, 125, 150, 200, 300, 400].map((v) => ({ id: v, label: `${v}%` }))} />
              </label>
            </div>
            <p className="muted small">
              {((w / 96) * 2.54).toFixed(1)} × {((h / 96) * 2.54).toFixed(1)} cm ({(w / 96).toFixed(2)} × {(h / 96).toFixed(2)} in)
              {raster && `, ${Math.round((w * dpi) / 96)} × ${Math.round((h * dpi) / 96)} pixels`}
            </p>
          </Section>
          <Section title="Which graphs?">
            <div className="radios">
              <label className="check-row">
                <input type="radio" checked={which === 'this'} onChange={() => setWhich('this')} /> This graph
              </label>
              <label className="check-row">
                <input type="radio" checked={which === 'all'} onChange={() => setWhich('all')} /> All {graphs.length} graphs in the project
              </label>
              {which === 'all' && format === 'pdf' && (
                <div className="indent">
                  <label className="check-row">
                    <input type="radio" checked={allMode === 'onePdf'} onChange={() => setAllMode('onePdf')} /> One PDF file, one graph per page
                  </label>
                  <label className="check-row">
                    <input type="radio" checked={allMode === 'files'} onChange={() => setAllMode('files')} /> One file per graph, in a folder
                  </label>
                </div>
              )}
              {which === 'all' && format !== 'pdf' && <p className="muted small">One file per graph, in a folder you choose.</p>}
            </div>
          </Section>
          <label className="check-row">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Save these settings as the default
          </label>
          <p className="muted small">For journals: TIF with LZW at 300 to 1200 dpi, or PDF. EPS and Windows EMF are not available.</p>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- new graph of existing data ----------------
export function NewGraphDialog() {
  const tables = useStore((s) => Object.values(s.project.tables));
  const [tableId, setTableId] = useState(tables[0]?.id);
  return (
    <Modal title="New graph of existing data" onOk={() => {
      addGraphOf(tableId);
      closeDialog();
    }} okDisabled={!tableId} onCancel={closeDialog} width={460}>
      <Field label="Graph data from">
        <select className="inp" value={tableId} onChange={(e) => setTableId(e.target.value)}>
          {tables.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
    </Modal>
  );
}
