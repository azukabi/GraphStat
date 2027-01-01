// 0.28: record what was done to one data table and run the whole lot again on new data.
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import { addAnalysis, uniqueName } from '../../actions';
import { makeGraph } from '../../graph/defaults';
import { deleteWorkflow, loadWorkflows, planFor, recordWorkflow, saveWorkflow, workflowSummary, type Workflow } from '../../model/workflow';
import type { Id } from '../../model/types';

export function WorkflowDialog({ tableId }: { tableId?: Id }) {
  const project = useStore((s) => s.project);
  const tables = project.order.map((id) => project.tables[id]).filter((t) => !!t);
  const [source, setSource] = useState<Id>(tableId && project.tables[tableId] ? tableId : (tables[0]?.id ?? ''));
  const [name, setName] = useState('');
  const [list, setList] = useState<Workflow[]>(() => loadWorkflows());
  const [chosen, setChosen] = useState<string>(() => loadWorkflows()[0]?.id ?? '');
  const [targets, setTargets] = useState<Set<Id>>(new Set());
  const workflow = list.find((w) => w.id === chosen) ?? null;

  const plans = useMemo(() => {
    if (!workflow) return [];
    return [...targets]
      .map((id) => project.tables[id])
      .filter((t) => !!t)
      .map((t) => ({ table: t, plan: planFor(workflow, t) }));
  }, [workflow, targets, project.tables]);

  const record = () => {
    const w = recordWorkflow(project, source, name);
    if (!w) return showToast('Pick the data table to record from.', 'error');
    if (!w.steps.length && !w.graphs.length) return showToast('That table has no analyses or graphs to record yet.', 'error');
    const next = saveWorkflow(w);
    setList(next);
    setChosen(w.id);
    setName('');
    showToast(`Recorded "${w.name}": ${workflowSummary(w)}.`);
  };

  const remove = (id: string) => {
    const next = deleteWorkflow(id);
    setList(next);
    if (chosen === id) setChosen(next[0]?.id ?? '');
  };

  const replay = () => {
    if (!workflow) return showToast('Pick a workflow to run.', 'error');
    if (!plans.length) return showToast('Tick the data tables to run it on.', 'error');
    let analyses = 0;
    let graphs = 0;
    const skipped: string[] = [];
    for (const { table, plan } of plans) {
      if (!plan.steps.length && !plan.graphs.length) {
        skipped.push(...plan.warnings);
        continue;
      }
      for (const s of plan.steps) {
        addAnalysis(s.type, table.id, s.dataSetIds, s.params, false);
        analyses++;
      }
      for (const g of plan.graphs) {
        const made = makeGraph(table);
        Object.assign(made, g.look);
        made.type = g.type;
        made.dataSetIds = g.dataSetIds;
        made.title = g.title || table.name;
        made.name = uniqueName(table.name);
        edit('Workflow graph', (d) => {
          d.graphs[made.id] = made;
          d.order.push(made.id);
        });
        graphs++;
      }
      skipped.push(...plan.warnings);
    }
    closeDialog();
    showToast(
      analyses || graphs
        ? `Ran "${workflow.name}" on ${plans.length} table${plans.length === 1 ? '' : 's'}: ${analyses} ${analyses === 1 ? 'analysis' : 'analyses'} and ${graphs} graph${graphs === 1 ? '' : 's'}.${skipped.length ? ` ${skipped[0]}` : ''}`
        : skipped[0] || 'Nothing in the workflow fitted those tables.',
      analyses || graphs ? 'info' : 'error',
    );
  };

  const toggle = (id: Id) => {
    const next = new Set(targets);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setTargets(next);
  };

  return (
    <Modal title="Record and replay a workflow" onOk={replay} okLabel="Run it" okDisabled={!workflow || !targets.size} onCancel={closeDialog} width={760}>
      <div className="form">
        <div className="side-head">Record what was done to a table</div>
        <div className="pg wf-record">
          <select className="inp wf-source" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Data table to record">
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <input className="inp wf-name" placeholder="Name it, such as “Weekly plate run”" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn sm wf-record-go" onClick={record}>
            Record
          </button>
        </div>
        <div className="side-head">Saved workflows</div>
        {!list.length && <p className="muted">None yet. Record one from a table that already has its analyses and graphs.</p>}
        <div className="wf-list">
          {list.map((w) => (
            <div key={w.id} className={`wf-item${chosen === w.id ? ' picked' : ''}`} data-workflow={w.id}>
              <label className="wf-pick">
                <input type="radio" name="wf" checked={chosen === w.id} onChange={() => setChosen(w.id)} />{' '}
                <span className="wf-item-name">{w.name}</span>
              </label>
              <div className="muted small wf-what">{workflowSummary(w)}</div>
              <ol className="wf-steps muted small">
                {w.steps.slice(0, 6).map((s, i) => (
                  <li key={i}>{s.name}</li>
                ))}
                {w.steps.length > 6 && <li>and {w.steps.length - 6} more</li>}
              </ol>
              <button className="btn sm wf-delete" onClick={() => remove(w.id)}>
                Delete
              </button>
            </div>
          ))}
        </div>
        <div className="side-head">Run it on these data tables</div>
        <div className="wf-targets">
          {tables.map((t) => (
            <label key={t.id} className="check-row">
              <input type="checkbox" className="wf-target" data-table={t.id} checked={targets.has(t.id)} onChange={() => toggle(t.id)} /> {t.name}{' '}
              <span className="muted small">({t.kind})</span>
            </label>
          ))}
        </div>
        {plans.some(({ plan }) => plan.warnings.length) && (
          <p className="warn-text wf-warn">{plans.flatMap(({ plan }) => plan.warnings)[0]}</p>
        )}
      </div>
    </Modal>
  );
}
