// 0.29: the saved annotations library. Keep a note, arrow or bracket drawn on one graph and drop it
// onto another, in this project or a later one.
import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { P, Sel } from './controls';
import { NumberInput } from '../Modal';
import { closeDialog, edit, openDialog, showToast, useStore } from '../../model/store';
import { addAnnotationTo, annotationSummary, deleteAnnotation, loadAnnotations, renameAnnotation, saveAnnotation, type SavedAnnotation } from '../../model/annotations';
import { writeupBlocks, writeupMarkdown } from '../../model/writeup';
import { graphTable } from '../../model/table';
import { graphSvg, exportGraph } from '../../graph/export';
import { buildDocx } from '../../file/docx';
import type { Id } from '../../model/types';

export function AnnotationsDialog({ graphId }: { graphId?: Id }) {
  const project = useStore((s) => s.project);
  const drawSel = useStore((s) => s.drawSel);
  const graph = graphId ? project.graphs[graphId] : undefined;
  const drawings = graph?.drawings ?? [];
  const selected = drawSel && graph && drawSel.graphId === graph.id ? drawings.filter((d) => d.id === drawSel.id) : [];
  const [list, setList] = useState<SavedAnnotation[]>(() => loadAnnotations());
  const [name, setName] = useState('');
  const [what, setWhat] = useState<'selected' | 'all'>(selected.length ? 'selected' : 'all');
  const toSave = what === 'selected' ? selected : drawings;

  const save = () => {
    if (!toSave.length) return showToast('Draw something on the graph first, or pick a drawing to save.', 'error');
    setList(saveAnnotation(name || `Annotation ${list.length + 1}`, toSave));
    setName('');
    showToast(`Saved ${toSave.length} drawing${toSave.length === 1 ? '' : 's'}.`);
  };

  const place = (a: SavedAnnotation) => {
    if (!graph) return showToast('Open a graph first.', 'error');
    let n = 0;
    edit(`Add "${a.name}"`, (p) => {
      const g = p.graphs[graph.id];
      if (g) n = addAnnotationTo(g, a, 10, 10).length;
    });
    closeDialog();
    showToast(`${n} drawing${n === 1 ? '' : 's'} added; drag them where you want them.`);
  };

  return (
    <Modal title="Saved annotations" onOk={closeDialog} okLabel="Close" onCancel={closeDialog} width={620}>
      <div className="form annotations-dialog">
        <p className="muted">
          Keep the notes, arrows and brackets you draw on a graph, and drop them onto any other graph. Saved
          annotations stay on this computer, so they are there in your next project too.
        </p>
        {graph ? (
          <div className="row an-save-row">
            <input className="inp an-name" placeholder="Name this annotation" value={name} onChange={(e) => setName(e.target.value)} />
            <select className="inp sm an-what" value={what} onChange={(e) => setWhat(e.target.value as 'selected' | 'all')}>
              <option value="selected">The drawing I picked ({selected.length})</option>
              <option value="all">Everything on this graph ({drawings.length})</option>
            </select>
            <button className="btn an-save" onClick={save}>
              Save
            </button>
          </div>
        ) : (
          <p className="muted">Open a graph to save what is drawn on it.</p>
        )}
        {list.length === 0 ? (
          <p className="muted an-empty">Nothing saved yet.</p>
        ) : (
          <table className="an-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>What it holds</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id} className="an-row">
                  <td>
                    <input
                      className="inp sm an-rename"
                      value={a.name}
                      onChange={(e) => setList(renameAnnotation(a.id, e.target.value))}
                    />
                  </td>
                  <td className="muted">{annotationSummary(a)}</td>
                  <td className="an-buttons">
                    <button className="btn small an-place" disabled={!graph} onClick={() => place(a)}>
                      Put on this graph
                    </button>
                    <button className="btn small an-delete" onClick={() => setList(deleteAnnotation(a.id))}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Modal>
  );
}

export function WriteupDialog() {
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  const [version, setVersion] = useState('');
  const [keyNumbers, setKeyNumbers] = useState(true);
  const [figures, setFigures] = useState(true);
  const [skipEmpty, setSkipEmpty] = useState(true);
  useEffect(() => {
    void window.gs.info().then((i) => setVersion(i.version));
  }, []);
  const text = useMemo(
    () => writeupMarkdown(project, results, { version: version || '0.29.0', keyNumbers, figures, skipEmpty }),
    [project, results, version, keyNumbers, figures, skipEmpty],
  );
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    showToast('The draft was copied.');
  };
  const saveText = async () => {
    const bytes = new TextEncoder().encode(text);
    const where = await window.gs.exportSave({ defaultName: `${project.title || 'Untitled'} write-up.md`, ext: 'md', bytes });
    if (where) showToast(`Saved ${where}`);
  };
  const saveWord = async () => {
    const images: Record<string, { png: Uint8Array; width: number; height: number }> = {};
    for (const id of project.order) {
      const g = project.graphs[id];
      if (!g) continue;
      const t = graphTable(project.tables, g);
      if (!t) continue;
      try {
        const { width, height } = graphSvg(g, t);
        images[id] = { png: await exportGraph(g, t, { format: 'png', dpi: 200, transparent: false, color: 'rgb' }), width, height };
      } catch {
        /* a graph that will not draw is simply left out */
      }
    }
    const blocks = writeupBlocks(project, results, { version: version || '0.29.0', keyNumbers, figures, skipEmpty, graphImage: (id) => images[id] ?? null });
    const bytes = buildDocx(blocks, { title: project.title || 'Untitled', subtitle: `Draft write-up made by Graph stat ${version} on ${new Date().toLocaleDateString()}` });
    const where = await window.gs.exportSave({ defaultName: `${project.title || 'Untitled'} write-up.docx`, ext: 'docx', bytes });
    if (where) showToast('Saved the draft as a Word document.');
  };
  return (
    <Modal
      title="Draft write-up of this project"
      onOk={copy}
      okLabel="Copy"
      onCancel={closeDialog}
      width={760}
      extraButtons={
        <>
          <button className="btn wu-word" onClick={saveWord}>
            Save as Word…
          </button>
          <button className="btn wu-md" onClick={saveText}>
            Save as text…
          </button>
        </>
      }
    >
      <div className="form writeup-dialog">
        <p className="muted">
          Methods, results and figure captions written out as a first draft. Every sentence comes from what is in this
          project, so read it through and correct it before it goes anywhere.
        </p>
        <div className="row">
          <label className="check-row">
            <input type="checkbox" className="wu-numbers" checked={keyNumbers} onChange={(e) => setKeyNumbers(e.target.checked)} /> Headline numbers under each result
          </label>
          <label className="check-row">
            <input type="checkbox" className="wu-figures" checked={figures} onChange={(e) => setFigures(e.target.checked)} /> Figure captions
          </label>
          <label className="check-row">
            <input type="checkbox" className="wu-skip" checked={skipEmpty} onChange={(e) => setSkipEmpty(e.target.checked)} /> Leave out analyses with no results
          </label>
        </div>
        <textarea className="wu-text" readOnly value={text} rows={22} />
      </div>
    </Modal>
  );
}

type BigFile = { name: string; path: string; size: number; head: string[]; delimiter: string };

const DELIMS: { id: string; label: string }[] = [
  { id: ',', label: 'Comma' },
  { id: '\t', label: 'Tab' },
  { id: ';', label: 'Semicolon' },
  { id: '|', label: 'Bar (|)' },
  { id: ' ', label: 'Space' },
];

function splitLine(line: string, d: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === d) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const mb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

/** 0.29: a file too big to open whole. It is read in chunks, and only the rows asked for are kept. */
export function BigFileDialog() {
  const [file, setFile] = useState<BigFile | null>(null);
  const [delimiter, setDelimiter] = useState(',');
  const [header, setHeader] = useState(true);
  const [take, setTake] = useState<'first' | 'every' | 'random' | 'all'>('first');
  const [maxRows, setMaxRows] = useState(50000);
  const [step, setStep] = useState(10);
  const [chance, setChance] = useState(10);
  const [test, setTest] = useState<'none' | 'contains' | 'equals' | 'notEmpty' | 'gt' | 'lt' | 'between'>('none');
  const [column, setColumn] = useState(0);
  const [value, setValue] = useState('');
  const [value2, setValue2] = useState('');
  const [rows, setRows] = useState<number | null>(null);
  const [busy, setBusy] = useState('');

  const pick = async () => {
    const f = await window.gs.bigPick();
    if (!f) return;
    setFile(f);
    setDelimiter(f.delimiter || ',');
    setRows(null);
  };

  const names = useMemo(() => {
    if (!file) return [];
    const first = splitLine(file.head[0] ?? '', delimiter);
    return header ? first.map((c, i) => c.trim() || `Column ${i + 1}`) : first.map((_c, i) => `Column ${i + 1}`);
  }, [file, delimiter, header]);

  const preview = useMemo(() => (file ? file.head.slice(0, 8).map((l) => splitLine(l, delimiter)) : []), [file, delimiter]);

  const count = async () => {
    if (!file) return;
    setBusy('Counting the rows…');
    const n = await window.gs.bigCount(file.path);
    setRows(Math.max(0, n - (header ? 1 : 0)));
    setBusy('');
  };

  const bring = async () => {
    if (!file) return;
    setBusy('Reading the rows you asked for…');
    try {
      const r = await window.gs.bigRead({
        path: file.path,
        delimiter,
        header,
        maxRows,
        step: take === 'every' ? step : 1,
        chance: take === 'random' ? chance / 100 : 1,
        test,
        column,
        value,
        value2,
      });
      closeDialog();
      openDialog({ kind: 'import', file: { name: file.name, path: file.path, sheets: [{ name: 'Data', grid: r.grid }] } });
      showToast(
        `${r.kept.toLocaleString()} of ${r.rowsRead.toLocaleString()} rows read${test === 'none' ? '' : ` (${r.matched.toLocaleString()} matched the filter)`}${r.truncated ? `; stopped at the limit of ${maxRows.toLocaleString()}` : ''}.`,
      );
    } catch (err) {
      setBusy('');
      showToast((err as Error).message, 'error');
    }
  };

  return (
    <Modal title="Open a large text file" onOk={bring} okLabel="Bring the rows in" okDisabled={!file || !!busy} onCancel={closeDialog} width={760}>
      <div className="form bigfile-dialog">
        <p className="muted">
          A file of millions of rows is read a line at a time, so it never has to fit in memory. Choose which rows you
          want and only those are brought into a data table.
        </p>
        <div className="row">
          <button className="btn big-pick" onClick={pick}>
            Choose a file…
          </button>
          {file && (
            <span className="muted big-name">
              {file.name} — {mb(file.size)}
              {rows !== null ? `, ${rows.toLocaleString()} rows` : ''}
            </span>
          )}
          {file && (
            <button className="btn small big-count" onClick={count} disabled={!!busy}>
              Count the rows
            </button>
          )}
        </div>
        {file && (
          <>
            <div className="pg">
              <P label="Columns are separated by:">
                <Sel className="inp sm big-delim" value={delimiter} onChange={(v: string) => setDelimiter(v)} options={DELIMS.map((d) => ({ id: d.id, label: d.label }))} />
              </P>
              <P label="Rows to bring in at most:">
                <NumberInput className="big-max" value={maxRows} min={100} max={500000} onChange={(v) => v !== null && setMaxRows(Math.round(v))} />
              </P>
            </div>
            <label className="check-row">
              <input type="checkbox" className="big-header" checked={header} onChange={(e) => setHeader(e.target.checked)} /> The first line holds the column names
            </label>
            <div className="pg">
              <P label="Which rows:">
                <Sel
                  className="inp sm big-take"
                  value={take}
                  onChange={(v: string) => setTake(v as typeof take)}
                  options={[
                    { id: 'first', label: 'The first rows' },
                    { id: 'every', label: 'Every Nth row, spread through the file' },
                    { id: 'random', label: 'A random share of the rows' },
                    { id: 'all', label: 'Everything that passes the filter' },
                  ]}
                />
              </P>
              {take === 'every' && (
                <P label="Take one row in every:">
                  <NumberInput className="big-step" value={step} min={2} max={10000} onChange={(v) => v !== null && setStep(Math.round(v))} />
                </P>
              )}
              {take === 'random' && (
                <P label="Share to keep (%):">
                  <NumberInput className="big-chance" value={chance} min={1} max={100} onChange={(v) => v !== null && setChance(v)} />
                </P>
              )}
            </div>
            <div className="pg">
              <P label="Keep rows where:">
                <Sel className="inp sm big-col" value={String(column)} onChange={(v: string) => setColumn(Number(v))} options={names.map((n, i) => ({ id: String(i), label: n }))} />
              </P>
              <P label="">
                <Sel
                  className="inp sm big-test"
                  value={test}
                  onChange={(v: string) => setTest(v as typeof test)}
                  options={[
                    { id: 'none', label: 'No filter: every row' },
                    { id: 'contains', label: 'contains' },
                    { id: 'equals', label: 'is exactly' },
                    { id: 'notEmpty', label: 'is not blank' },
                    { id: 'gt', label: 'is more than' },
                    { id: 'lt', label: 'is less than' },
                    { id: 'between', label: 'is between' },
                  ]}
                />
              </P>
              {test !== 'none' && test !== 'notEmpty' && (
                <P label="">
                  <input className="inp sm big-value" value={value} onChange={(e) => setValue(e.target.value)} />
                </P>
              )}
              {test === 'between' && (
                <P label="and">
                  <input className="inp sm big-value2" value={value2} onChange={(e) => setValue2(e.target.value)} />
                </P>
              )}
            </div>
            <table className="big-preview">
              <tbody>
                {preview.map((r, i) => (
                  <tr key={i} className={i === 0 && header ? 'sec' : ''}>
                    {r.slice(0, 12).map((c, j) => (
                      <td key={j}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {busy && <p className="muted big-busy">{busy}</p>}
      </div>
    </Modal>
  );
}
