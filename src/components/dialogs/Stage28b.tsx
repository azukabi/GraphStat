// 0.28: a first draft of the figure caption, written from the graph and the analyses of its table.
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import { captionFor, captionForLayout } from '../../model/caption';
import { graphTable } from '../../model/table';
import { newId } from '../../model/ids';
import type { Drawing, Id, LayoutItem } from '../../model/types';

export function CaptionDialog({ sheetId }: { sheetId: Id }) {
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  const graph = project.graphs[sheetId];
  const layout = project.layouts?.[sheetId];
  const table = graph ? graphTable(project.tables, graph) : undefined;
  const draft = useMemo(() => {
    if (graph && table) return captionFor(project, results, graph, table);
    if (layout) return captionForLayout(project, results, layout);
    return '';
  }, [project, results, graph, table, layout]);
  const [text, setText] = useState(draft);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    showToast('Caption copied.');
  };
  const place = () => {
    if (graph) {
      const d: Drawing = { id: newId(), kind: 'text', x: 16, y: 16, text, fontSize: 11, color: '#222222' };
      edit('Add caption', (p) => {
        const g = p.graphs[sheetId];
        g.drawings = [...(g.drawings ?? []), d];
      });
    } else if (layout) {
      const item: LayoutItem = { id: newId(), kind: 'text', x: 8, y: 8, w: 420, h: 60, text, fontSize: 10 };
      edit('Add caption', (p) => {
        const l = p.layouts?.[sheetId];
        if (l) l.items = [...l.items, item];
      });
    }
    closeDialog();
    showToast('The caption was added; drag it where you want it.');
  };
  return (
    <Modal
      title={layout ? 'Caption for this figure page' : 'Caption for this graph'}
      onOk={copy}
      okLabel="Copy"
      onCancel={closeDialog}
      width={660}
      extraButtons={
        <>
          <button className="btn cap-place" onClick={place}>
            Put it on the {layout ? 'page' : 'graph'}
          </button>
          <button className="btn cap-reset" onClick={() => setText(draft)}>
            Start again
          </button>
        </>
      }
    >
      <p className="muted">
        A first draft, written from what the graph draws and what the analyses of its table found. Edit it to say
        what the figure is for: a caption should tell the reader what to look at, not only what was done.
      </p>
      <textarea className="inp cap-text" rows={7} value={text} onChange={(e) => setText(e.target.value)} aria-label="Caption" />
    </Modal>
  );
}
