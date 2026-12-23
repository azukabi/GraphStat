// 0.29: the saved annotations library. Keep a note, arrow or bracket drawn on one graph and drop it
// onto another, in this project or a later one.
import { useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import { addAnnotationTo, annotationSummary, deleteAnnotation, loadAnnotations, renameAnnotation, saveAnnotation, type SavedAnnotation } from '../../model/annotations';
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
