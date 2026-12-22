// 0.24 dialogs: the ELISA assistant (plate readings, a well layout drawn by clicking and dragging,
// curve settings) that makes the table of wells, the standard curve analysis and the group graph.
import { useEffect, useMemo, useState } from 'react';
import { Field, NumberInput } from '../Modal';
import { Modal } from '../Modal';
import { closeDialog, showToast } from '../../model/store';
import { addElisa, openSample } from '../../actions';
import { galleryItems, searchGallery } from '../../model/gallery';
import { analysisDef } from '../../model/analyses';
import { PLATE_SIZES, wellName, type PlateSize } from '../../model/plate';
import {
  buildElisaTable,
  clearWells,
  deleteLayout,
  emptyLayout,
  layoutSummary,
  normRect,
  parseList,
  parsePlateText,
  findPlateGrid,
  saveLayout,
  savedLayouts,
  setBlank,
  setSamples,
  setStandards,
  type ElisaLayout,
  type Rect,
  type WellRole,
} from '../../model/elisa';
import { readImportFile } from '../../file/importData';
import { ElisaSettings, Select } from './Stage24Forms';

type Tool = 'standard' | 'sample' | 'blank' | 'clear';
interface PlateInput {
  name: string;
  text: string;
  grid?: string[][];
}

const GROUP_COLORS = ['#ff1e56', '#00b37e', '#8a2be2', '#ff8a00', '#00b4d8', '#e6007e', '#1b1b3a', '#0057ff'];
const ROLE_CLASS: Record<WellRole['kind'], string> = { blank: 'w-blank', standard: 'w-std', sample: 'w-sample' };

/** A typical layout to start from: standards down columns 1-2, blanks in H1-H2, samples in pairs. */
export function typicalLayout(size: PlateSize): ElisaLayout {
  const [nr, nc] = PLATE_SIZES[size];
  let l = emptyLayout(size);
  l = setStandards(l, { r0: 0, c0: 0, r1: nr - 2, c1: 1 }, { top: 1000, fold: 2, levels: 'down' });
  l = setBlank(l, { r0: nr - 1, c0: 0, r1: nr - 1, c1: 1 });
  l = setSamples(l, { r0: 0, c0: 2, r1: nr - 1, c1: nc - 1 }, { prefix: 'S', start: 1, reps: 2, along: 'across', group: 'Group 1', dilution: 1 });
  return l;
}

export function ElisaDialog() {
  const [size, setSize] = useState<PlateSize>(96);
  const [layout, setLayout] = useState<ElisaLayout>(() => emptyLayout(96));
  const [plates, setPlates] = useState<PlateInput[]>([{ name: '1', text: '' }]);
  const [cur, setCur] = useState(0);
  const [sel, setSel] = useState<Rect | null>(null);
  const [drag, setDrag] = useState<Rect | null>(null);
  const [tool, setTool] = useState<Tool>('standard');
  // Tool settings.
  const [top, setTop] = useState(1000);
  const [fold, setFold] = useState(2);
  const [levels, setLevels] = useState<'down' | 'across'>('down');
  const [concList, setConcList] = useState('');
  const [zeroLast, setZeroLast] = useState(false);
  const [prefix, setPrefix] = useState('S');
  const [start, setStart] = useState(1);
  const [reps, setReps] = useState(2);
  const [along, setAlong] = useState<'across' | 'down'>('across');
  const [group, setGroup] = useState('Control');
  const [dilution, setDilution] = useState<number | null>(1);
  const [names, setNames] = useState('');
  // Settings of the analysis.
  const [params, setParams] = useState<Record<string, unknown>>({ model: '4pl', weighting: 'none', blank: true, scope: 'plate', cvLimit: 15, compare: 'auto', units: '', ciLevel: 0.95 });
  const [tableName, setTableName] = useState('ELISA');
  const [groupGraph, setGroupGraph] = useState(true);
  const [layoutName, setLayoutName] = useState('');
  const [saved, setSaved] = useState(() => savedLayouts());
  const [nr, nc] = PLATE_SIZES[size];

  useEffect(() => {
    const up = () => {
      setDrag((d) => {
        if (d) setSel(normRect(d));
        return null;
      });
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  const readings = useMemo(() => plates.map((p) => p.grid ?? (p.text.trim() ? parsePlateText(p.text, size) : [])), [plates, size]);
  const shown = drag ? normRect(drag) : sel;
  const inSel = (i: number, j: number) => !!shown && i >= shown.r0 && i <= shown.r1 && j >= shown.c0 && j <= shown.c1;
  const sum = layoutSummary(layout);
  const filled = readings.filter((r) => r.length > 0).length;
  const groupList = useMemo(() => {
    const g: string[] = [];
    for (const w of Object.values(layout.wells)) if (w.kind === 'sample' && !g.includes(w.group || '')) g.push(w.group || '');
    return g;
  }, [layout]);
  const groupColor = (g: string) => GROUP_COLORS[Math.max(0, groupList.indexOf(g)) % GROUP_COLORS.length];

  const changeSize = (s: PlateSize) => {
    setSize(s);
    setLayout((l) => ({ size: s, wells: l.size === s ? l.wells : {} }));
    setSel(null);
  };

  const apply = () => {
    if (!sel) return showToast('Select wells on the plate first: click a well, or drag across several.', 'error');
    if (tool === 'clear') setLayout((l) => clearWells(l, sel));
    else if (tool === 'blank') setLayout((l) => setBlank(l, sel));
    else if (tool === 'standard') {
      const list = parseList(concList);
      if (!list.length && !(top > 0)) return showToast('Type the top concentration, or a list of concentrations.', 'error');
      setLayout((l) => setStandards(l, sel, { top, fold, levels, list: list.length ? list : undefined, zeroLast }));
    } else {
      const nm = names.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
      setLayout((l) => setSamples(l, sel, { prefix, start, reps, along, group: group.trim(), dilution, names: nm.length ? nm : undefined }));
      // The next block of samples carries on the numbering.
      const r = normRect(sel);
      const count = along === 'across' ? (r.r1 - r.r0 + 1) * Math.ceil((r.c1 - r.c0 + 1) / Math.max(1, reps)) : (r.c1 - r.c0 + 1) * Math.ceil((r.r1 - r.r0 + 1) / Math.max(1, reps));
      if (!nm.length) setStart((s) => s + count);
    }
  };

  const setGroupOnly = () => {
    if (!sel) return showToast('Select the sample wells whose group you want to change.', 'error');
    setLayout((l) => {
      const wells = { ...l.wells };
      const r = normRect(sel);
      for (let i = r.r0; i <= r.r1; i++)
        for (let j = r.c0; j <= r.c1; j++) {
          const k = wellName(i, j);
          if (wells[k]?.kind === 'sample') wells[k] = { ...wells[k], group: group.trim(), dilution };
        }
      return { ...l, wells };
    });
  };

  const loadFile = async () => {
    const picked = await window.gs.importPick();
    if (!picked) return;
    try {
      const f = readImportFile(picked.name, picked.bytes);
      const grid = findPlateGrid(f.sheets[0]?.grid ?? [], size);
      if (!grid.length) return showToast('No plate readings found in this file.', 'error');
      setPlates((ps) => ps.map((p, i) => (i === cur ? { ...p, grid, text: grid.map((r) => r.join('\t')).join('\n') } : p)));
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const ok = () => {
    if (!sum.standards) return showToast('Mark some wells as Standard first.', 'error');
    if (!sum.samples) return showToast('Mark some wells as Sample first.', 'error');
    if (!filled) return showToast('Paste the readings of the plate, or load them from a file.', 'error');
    const used = plates.map((p, i) => ({ name: p.name || String(i + 1), readings: readings[i] })).filter((p) => p.readings.length);
    const { table, missing } = buildElisaTable(tableName.trim() || 'ELISA', used, layout);
    if (!table.rowCount) return showToast('None of the marked wells has a reading.', 'error');
    addElisa(table, params, { groupGraph });
    if (missing) showToast(`${missing} marked well${missing === 1 ? '' : 's'} without a number ${missing === 1 ? 'was' : 'were'} left out.`);
    closeDialog();
  };

  const cellText = (w: WellRole | undefined) => {
    if (!w) return '';
    if (w.kind === 'blank') return 'Blank';
    if (w.kind === 'standard') return w.conc === null || w.conc === undefined ? 'Std' : `${+w.conc.toPrecision(4)}`;
    return w.name ?? '';
  };

  return (
    <Modal title="ELISA Assistant" onCancel={closeDialog} onOk={ok} okLabel="Create" width={1040}>
      <div className="form elisa-dialog">
        <p className="muted">
          1. Paste or load the readings of each plate. 2. Mark the wells: pick Standard, Sample or Blank on the right, drag across wells on the plate, then Apply. 3. Choose the curve and press Create. Several plates share one layout.
        </p>
        <div className="elisa-top">
          <Field label="Plate">
            <Select className="elisa-size" value={String(size)} onChange={(v) => changeSize(Number(v) as PlateSize)} options={(Object.keys(PLATE_SIZES) as string[]).sort((a, b) => Number(b) - Number(a)).map((k) => [k, `${k} wells`])} />
          </Field>
          <Field label="Saved layouts">
            <Select
              className="elisa-saved"
              value=""
              onChange={(v) => {
                if (v === '__typical') setLayout(typicalLayout(size));
                else if (v && saved[v]) {
                  setSize(saved[v].size);
                  setLayout(saved[v]);
                }
              }}
              options={[['', 'Open a layout…'], ['__typical', 'Typical: standards in columns 1–2, samples in pairs'], ...Object.keys(saved).map((k) => [k, k] as [string, string])]}
            />
          </Field>
          <Field label="Save this layout as">
            <div className="row-inline">
              <input className="inp elisa-layout-name" value={layoutName} onChange={(e) => setLayoutName(e.target.value)} placeholder="Layout name" />
              <button
                className="btn"
                onClick={() => {
                  if (!layoutName.trim()) return showToast('Type a name for the layout.', 'error');
                  saveLayout(layoutName.trim(), layout);
                  setSaved(savedLayouts());
                  showToast(`Layout “${layoutName.trim()}” saved.`);
                }}
              >
                Save
              </button>
              {layoutName.trim() && saved[layoutName.trim()] && (
                <button
                  className="btn"
                  onClick={() => {
                    deleteLayout(layoutName.trim());
                    setSaved(savedLayouts());
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </Field>
        </div>
        <div className="elisa-main">
          <div className="elisa-left">
            <div className="res-tabs elisa-plates">
              {plates.map((p, i) => (
                <button key={i} className={`tab ${i === cur ? 'on' : ''}`} onClick={() => setCur(i)}>
                  Plate {p.name || i + 1}
                  {readings[i]?.length ? ' ✓' : ''}
                </button>
              ))}
              <button
                className="tab elisa-add-plate"
                onClick={() => {
                  setPlates((ps) => [...ps, { name: String(ps.length + 1), text: '' }]);
                  setCur(plates.length);
                }}
              >
                + Plate
              </button>
              {plates.length > 1 && (
                <button
                  className="tab"
                  onClick={() => {
                    setPlates((ps) => ps.filter((_, i) => i !== cur));
                    setCur(0);
                  }}
                >
                  Remove this plate
                </button>
              )}
            </div>
            <div className="elisa-plate" style={{ gridTemplateColumns: `22px repeat(${nc}, minmax(0, 1fr))` }} onMouseLeave={() => undefined}>
              <span />
              {Array.from({ length: nc }, (_, j) => (
                <span key={`h${j}`} className="elisa-head">
                  {j + 1}
                </span>
              ))}
              {Array.from({ length: nr }, (_, i) => (
                <div key={`r${i}`} style={{ display: 'contents' }}>
                  <span className="elisa-head">{'ABCDEFGHIJKLMNOP'[i]}</span>
                  {Array.from({ length: nc }, (_, j) => {
                    const w = layout.wells[wellName(i, j)];
                    const v = readings[cur]?.[i]?.[j] ?? '';
                    return (
                      <button
                        key={j}
                        data-well={wellName(i, j)}
                        className={`elisa-well ${w ? ROLE_CLASS[w.kind] : ''} ${inSel(i, j) ? 'sel' : ''}`}
                        title={`${wellName(i, j)}${w ? `: ${w.kind === 'sample' ? `${w.name} (${w.group || 'no group'}, dilution ${w.dilution ?? 1})` : cellText(w)}` : ''}${v ? ` · reading ${v}` : ''}`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setDrag({ r0: i, c0: j, r1: i, c1: j });
                        }}
                        onMouseEnter={() => setDrag((d) => (d ? { ...d, r1: i, c1: j } : d))}
                        style={w?.kind === 'sample' ? { borderColor: groupColor(w.group || ''), background: `${groupColor(w.group || '')}22` } : undefined}
                      >
                        <span className="wl">{cellText(w)}</span>
                        {size <= 96 && <span className="wv">{v}</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            {groupList.length > 0 && (
              <div className="elisa-groups">
                {groupList.map((g) => (
                  <span key={g} className="elisa-group-chip" style={{ borderColor: groupColor(g), background: `${groupColor(g)}22` }}>
                    {g || '(no group)'}
                  </span>
                ))}
              </div>
            )}
            <div className="elisa-summary">
              {sum.standards} standard wells ({sum.levels} concentrations) · {sum.blanks} blanks · {sum.samples} samples in {sum.groups} group{sum.groups === 1 ? '' : 's'} · {filled} of {plates.length} plate{plates.length === 1 ? '' : 's'} with readings
            </div>
            <Field label={`Readings of plate ${plates[cur]?.name || cur + 1}`}>
              <textarea
                className="inp mono elisa-readings"
                rows={4}
                wrap="off"
                value={plates[cur]?.text ?? ''}
                placeholder="Paste the grid of readings from the plate reader or a spreadsheet; row letters and column numbers are fine"
                onChange={(e) => setPlates((ps) => ps.map((p, i) => (i === cur ? { ...p, text: e.target.value, grid: undefined } : p)))}
              />
            </Field>
            <div className="row-inline">
              <button className="btn elisa-load" onClick={loadFile}>
                Load from a file…
              </button>
              <Field label="Plate name">
                <input className="inp" value={plates[cur]?.name ?? ''} onChange={(e) => setPlates((ps) => ps.map((p, i) => (i === cur ? { ...p, name: e.target.value } : p)))} />
              </Field>
            </div>
          </div>
          <div className="elisa-right">
            <div className="elisa-tools">
              {(
                [
                  ['standard', 'Standard'],
                  ['sample', 'Sample'],
                  ['blank', 'Blank'],
                  ['clear', 'Clear'],
                ] as [Tool, string][]
              ).map(([k, l]) => (
                <button key={k} className={`btn elisa-tool-${k} ${tool === k ? 'primary' : ''}`} onClick={() => setTool(k)}>
                  {l}
                </button>
              ))}
            </div>
            {tool === 'standard' && (
              <div className="elisa-tool-box">
                <Field label="Top concentration">
                  <NumberInput value={top} onChange={(v) => setTop(v ?? 0)} />
                </Field>
                <Field label="Each next one divided by">
                  <NumberInput value={fold} onChange={(v) => setFold(v ?? 2)} />
                </Field>
                <Field label="Concentrations go">
                  <Select value={levels} onChange={(v) => setLevels(v as 'down' | 'across')} options={[['down', 'Down the rows (replicates side by side)'], ['across', 'Across the columns (replicates one above another)']]} />
                </Field>
                <label className="check-row">
                  <input type="checkbox" checked={zeroLast} onChange={(e) => setZeroLast(e.target.checked)} /> Last one is a zero standard
                </label>
                <Field label="Or type the concentrations">
                  <input className="inp elisa-conc-list" value={concList} onChange={(e) => setConcList(e.target.value)} placeholder="1000, 500, 250, …" />
                </Field>
              </div>
            )}
            {tool === 'sample' && (
              <div className="elisa-tool-box">
                <Field label="Group">
                  <input className="inp elisa-group" value={group} onChange={(e) => setGroup(e.target.value)} />
                </Field>
                <Field label="Dilution factor">
                  <NumberInput value={dilution} onChange={(v) => setDilution(v)} />
                </Field>
                <Field label="Wells per sample (replicates)">
                  <NumberInput value={reps} onChange={(v) => setReps(Math.max(1, Math.round(v ?? 1)))} />
                </Field>
                <Field label="Replicates sit">
                  <Select value={along} onChange={(v) => setAlong(v as 'across' | 'down')} options={[['across', 'Side by side'], ['down', 'One above another']]} />
                </Field>
                <div className="row-2">
                  <Field label="Name">
                    <input className="inp elisa-prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
                  </Field>
                  <Field label="Starting number">
                    <NumberInput value={start} onChange={(v) => setStart(Math.round(v ?? 1))} />
                  </Field>
                </div>
                <Field label="Or type the sample names">
                  <textarea className="inp" rows={2} value={names} onChange={(e) => setNames(e.target.value)} placeholder="One per line, or separated by commas" />
                </Field>
                <button className="btn elisa-set-group" onClick={setGroupOnly}>
                  Only change the group and dilution of the selected samples
                </button>
              </div>
            )}
            {tool === 'blank' && <p className="muted">The mean of the Blank wells of each plate is subtracted from every reading of that plate.</p>}
            {tool === 'clear' && <p className="muted">Unmarks the selected wells.</p>}
            <button className="btn primary elisa-apply" onClick={apply} disabled={!sel}>
              Apply to {sel ? `${(normRect(sel).r1 - normRect(sel).r0 + 1) * (normRect(sel).c1 - normRect(sel).c0 + 1)} selected well${(normRect(sel).r1 - normRect(sel).r0 + 1) * (normRect(sel).c1 - normRect(sel).c0 + 1) === 1 ? '' : 's'}` : 'the selected wells'}
            </button>
            <div className="side-head">Curve and results</div>
            <ElisaSettings params={params} set={(p) => setParams((x) => ({ ...x, ...p }))} />
            <Field label="Table name">
              <input className="inp elisa-name" value={tableName} onChange={(e) => setTableName(e.target.value)} />
            </Field>
            <label className="check-row">
              <input type="checkbox" checked={groupGraph} onChange={(e) => setGroupGraph(e.target.checked)} /> Make a graph of the concentration in each group
            </label>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Sample data gallery ----------

const GALLERY_KINDS = ['all', 'Column', 'XY', 'Grouped', 'Contingency', 'Survival', 'Parts of a total', 'Nested', 'Multiple variables'];

export function GalleryDialog() {
  const items = useMemo(() => galleryItems(), []);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const list = searchGallery(items, q, kind);
  const open = (id: string, analyze: boolean) => {
    closeDialog();
    openSample(id, analyze);
  };
  return (
    <Modal title="Sample Data Gallery" onCancel={closeDialog} onOk={closeDialog} okLabel="Close" width={860}>
      <div className="form gallery-dlg">
        <p className="muted">Every example in Graph stat, all with invented numbers. Open one as a new table, or open it with the analysis it was written for.</p>
        <div className="row-inline">
          <input className="inp gallery-search" placeholder="Search, for example ANOVA, dose, survival" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <Select className="gallery-kind" value={kind} onChange={setKind} options={GALLERY_KINDS.map((k) => [k, k === 'all' ? 'All kinds of table' : k] as [string, string])} />
        </div>
        <div className="gallery-count muted">
          {list.length} of {items.length} examples
        </div>
        <div className="gallery-list">
          {list.map((s) => (
            <div key={s.id} className="gallery-item" data-sample={s.id}>
              <div className="gallery-text">
                <div className="gallery-label">
                  {s.label} <span className="gallery-kind-tag">{s.kind}</span>
                </div>
                <div className="muted">{s.description}</div>
              </div>
              <div className="gallery-buttons">
                <button className="btn gallery-open" onClick={() => open(s.id, false)}>
                  Open
                </button>
                {s.analysis && (
                  <button className="btn primary gallery-analyze" onClick={() => open(s.id, true)} title={`Open it, then ${analysisDef(s.analysis).label}`}>
                    Open and analyze
                  </button>
                )}
              </div>
            </div>
          ))}
          {!list.length && <p className="muted">No example matches. Try fewer words.</p>}
        </div>
      </div>
    </Modal>
  );
}
