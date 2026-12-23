// 0.28: ready-made starting points. Pick one and the table, the analysis and the graph are there,
// waiting for the numbers.
import { useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, loadProject, showToast } from '../../model/store';
import { START_TEMPLATES, projectFromTemplate } from '../../model/startTemplates';

export function StartTemplateDialog() {
  const [picked, setPicked] = useState(START_TEMPLATES[0].id);
  const start = () => {
    const t = START_TEMPLATES.find((x) => x.id === picked);
    if (!t) return;
    loadProject(projectFromTemplate(t), null);
    closeDialog();
    showToast(`Started from "${t.name}". Type or paste your numbers into the table.`);
  };
  return (
    <Modal title="Start from a template" onOk={start} okLabel="Start" onCancel={closeDialog} width={680}>
      <p className="muted">
        Each one makes an empty data table with its columns named, the graph, and the analysis where there is an
        obvious one. Nothing is filled in: the results appear as you type.
      </p>
      <div className="tpl-list">
        {START_TEMPLATES.map((t) => (
          <button
            key={t.id}
            className={`tpl-item${picked === t.id ? ' picked' : ''}`}
            data-template={t.id}
            onClick={() => setPicked(t.id)}
            onDoubleClick={start}
          >
            <div className="tpl-name">{t.name}</div>
            <div className="tpl-what muted small">{t.what}</div>
            <div className="tpl-type muted small">You type: {t.youType}</div>
          </button>
        ))}
      </div>
    </Modal>
  );
}
