// Project search and data checks (0.19).
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, setActive, showToast, useStore } from '../../model/store';
import { applyTemplate, deleteTemplate, listTemplates, saveTemplate, templateFromGraph, type GraphTemplate } from '../../graph/templates';
import type { Id } from '../../model/types';
import { checkTable, searchProject } from '../../model/projectTools';

export function SearchDialog() {
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  const [q, setQ] = useState('');
  const hits = useMemo(() => searchProject(project, q, results), [project, results, q]);
  const go = (id: Id) => {
    setActive(id);
    closeDialog();
  };
  return (
    <Modal title="Search the Project" onOk={closeDialog} okLabel="Close" onCancel={closeDialog} width={620}>
      <input className="inp search-q" autoFocus placeholder="Text or number to find in sheets, titles, cells, notes and results" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%' }} />
      <div className="search-hits">
        {q.trim() && !hits.length && <p className="muted">Nothing found.</p>}
        {hits.map((h, i) => (
          <button key={i} className="search-hit" onClick={() => go(h.sheetId)} title="Go to this sheet">
            <span className="sh-sheet">{h.sheet}</span>
            <span className="sh-kind">{h.kind}</span>
            <span className="sh-where">{h.where}</span>
            <span className="sh-text">{h.text.length > 120 ? `${h.text.slice(0, 120)}…` : h.text}</span>
          </button>
        ))}
        {hits.length >= 500 && <p className="muted small">Showing the first 500 matches.</p>}
      </div>
    </Modal>
  );
}

export function DataChecksDialog({ tableId }: { tableId: Id | null }) {
  const t = useStore((s) => (tableId ? s.project.tables[tableId] : undefined));
  const checks = useMemo(() => (t ? checkTable(t) : []), [t]);
  return (
    <Modal title={`Check Data${t ? `: ${t.name}` : ''}`} onOk={closeDialog} okLabel="Close" onCancel={closeDialog} width={560}>
      {!t ? (
        <p>Select a data table first.</p>
      ) : (
        <>
          <ul className="data-checks">
            {checks.map((c, i) => (
              <li key={i} className={`chk-${c.level}`}>
                {c.text}
              </li>
            ))}
          </ul>
          <RangeEditor tableId={t.id} />
        </>
      )}
      <p className="muted small">These checks look for common data entry problems. Only the allowed ranges you set here are saved with the table; nothing else changes.</p>
    </Modal>
  );
}

/** Allowed ranges (0.24): a lowest and highest value for each column. Values outside are flagged and tinted in the grid. */
function RangeEditor({ tableId }: { tableId: Id }) {
  const t = useStore((s) => s.project.tables[tableId]);
  const [open, setOpen] = useState(() => !!t?.dataSets.some((d) => d.range));
  if (!t) return null;
  const sets = t.dataSets.filter((d) => !d.text?.some((x) => x));
  const setRange = (id: Id, key: 'min' | 'max', raw: string) => {
    const v = raw.trim() === '' ? null : Number(raw);
    if (v !== null && !Number.isFinite(v)) return;
    edit('Set allowed range', (p) => {
      const d = p.tables[tableId]?.dataSets.find((x) => x.id === id);
      if (!d) return;
      const next = { min: d.range?.min ?? null, max: d.range?.max ?? null, [key]: v };
      if (next.min === null && next.max === null) delete d.range;
      else d.range = next;
    });
  };
  return (
    <details className="range-editor" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Allowed ranges</summary>
      <p className="muted small">Type the lowest and highest value that makes sense for a column (for example 0 to 120 for age). Leave a box empty for no limit.</p>
      <table>
        <thead>
          <tr>
            <th>Column</th>
            <th>Lowest</th>
            <th>Highest</th>
          </tr>
        </thead>
        <tbody>
          {sets.map((d) => (
            <tr key={d.id}>
              <td>{d.title || '(untitled)'}</td>
              <td>
                <input className="range-min" type="number" defaultValue={d.range?.min ?? ''} aria-label={`Lowest value for ${d.title}`} onBlur={(e) => setRange(d.id, 'min', e.target.value)} />
              </td>
              <td>
                <input className="range-max" type="number" defaultValue={d.range?.max ?? ''} aria-label={`Highest value for ${d.title}`} onBlur={(e) => setRange(d.id, 'max', e.target.value)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Graph templates (0.20): save a whole graph's settings and apply them to a graph of new data. */
export function GraphTemplatesDialog({ graphId }: { graphId: Id }) {
  const graph = useStore((s) => s.project.graphs[graphId]);
  const kind = useStore((s) => (graph ? s.project.tables[graph.tableId]?.kind ?? '' : ''));
  const [list, setList] = useState<GraphTemplate[]>(() => listTemplates());
  const [sel, setSel] = useState<string>('');
  const [name, setName] = useState('');
  if (!graph) return null;
  const fits = list.filter((t) => t.tableKind === kind);
  const other = list.length - fits.length;
  const chosen = fits.find((t) => t.id === sel) ?? fits[0];
  const apply = () => {
    if (!chosen) return;
    edit(`Apply template ${chosen.name}`, (p) => {
      if (p.graphs[graphId]) applyTemplate(p.graphs[graphId], chosen);
    });
    showToast(`Applied the template "${chosen.name}".`);
    closeDialog();
  };
  const save = () => {
    const nm = name.trim();
    if (!nm) return;
    const next = saveTemplate(templateFromGraph(graph, kind, nm));
    setList(next);
    setSel(next.find((t) => t.name === nm)?.id ?? '');
    setName('');
    showToast(`Saved "${graph.name}" as the template "${nm}".`);
  };
  return (
    <Modal title="Graph Templates" onCancel={closeDialog} onOk={apply} okLabel="Apply" okDisabled={!chosen} width={540}>
      <div className="side-head">Templates for this kind of table</div>
      <div className="style-list template-list">
        {!fits.length && <p className="muted">No templates yet. Save this graph as one below.</p>}
        {fits.map((t) => (
          <label key={t.id} className={`style-row ${chosen?.id === t.id ? 'on' : ''}`}>
            <input type="radio" name="gtemplate" checked={chosen?.id === t.id} onChange={() => setSel(t.id)} />
            <span className="style-name">{t.name}</span>
            <span className="muted small">{new Date(t.saved).toLocaleDateString()}</span>
            <button
              className="btn small style-del"
              onClick={(e) => {
                e.preventDefault();
                setList(deleteTemplate(t.id));
              }}
            >
              Delete
            </button>
          </label>
        ))}
      </div>
      {other > 0 && <p className="muted small">{other} other template{other === 1 ? ' is' : 's are'} for other kinds of table.</p>}
      <p className="muted small">A template sets everything about the graph except its data: type, colors, symbols, axis ranges and titles, size, legend and brackets.</p>
      <div className="side-head">Save this graph as a template</div>
      <div className="radio-row">
        <input className="inp template-name" placeholder="Template name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />{' '}
        <button className="btn template-save" onClick={save} disabled={!name.trim()}>
          Save
        </button>
      </div>
    </Modal>
  );
}
