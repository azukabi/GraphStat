// 0.29: the saved annotations library. Keep a note, arrow or bracket drawn on one graph and drop it
// onto another, in this project or a later one.
import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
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
