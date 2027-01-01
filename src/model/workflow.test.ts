import { beforeEach, describe, expect, it } from 'vitest';
import { makeMultivarTable, makeTable } from './table';
import { makeGraph } from '../graph/defaults';
import { deleteWorkflow, loadWorkflows, planFor, recordWorkflow, saveWorkflow, workflowSummary } from './workflow';
import type { Project } from './types';

function project() {
  const t = makeTable('Week 1', 'raw', [
    { title: 'Control', values: [[1, 2, 3]] },
    { title: 'Treated', values: [[4, 5, 6]] },
  ]);
  const g = makeGraph(t);
  g.title = 'Week 1';
  const p: Project = { formatVersion: 1, id: 'p', title: 'P', tables: { [t.id]: t }, analyses: {}, graphs: { [g.id]: g }, order: [t.id] };
  p.analyses['a1'] = { id: 'a1', name: 't test of Week 1', type: 'ttest', tableId: t.id, dataSetIds: t.dataSets.map((d) => d.id), params: { paired: false } };
  p.analyses['a2'] = { id: 'a2', name: 'Descriptive statistics of Week 1', type: 'descriptive', tableId: t.id, dataSetIds: [t.dataSets[0].id], params: {} };
  p.order.push('a1', 'a2', g.id);
  return { p, t };
}

// The tests run outside a browser, so the store is a small stand-in.
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
} as Storage;

describe('workflows', () => {
  beforeEach(() => store.clear());

  it('records the analyses and graphs of one table, in order', () => {
    const { p, t } = project();
    const w = recordWorkflow(p, t.id, 'Weekly run')!;
    expect(w.name).toBe('Weekly run');
    expect(w.kind).toBe('column');
    expect(w.steps.map((s) => s.type)).toEqual(['ttest', 'descriptive']);
    expect(w.steps[0].columns).toEqual([0, 1]);
    expect(w.steps[1].columns).toEqual([0]);
    expect(w.graphs).toHaveLength(1);
    expect(workflowSummary(w)).toBe('2 analyses, 1 graph, from a column table of 2 columns');
  });

  it('matches columns by their place on the new table', () => {
    const { p, t } = project();
    const w = recordWorkflow(p, t.id, 'Weekly run')!;
    const next = makeTable('Week 2', 'raw', [
      { title: 'Control', values: [[7, 8, 9]] },
      { title: 'Treated', values: [[10, 11, 12]] },
    ]);
    const plan = planFor(w, next);
    expect(plan.warnings).toEqual([]);
    expect(plan.steps[0].dataSetIds).toEqual(next.dataSets.map((d) => d.id));
    expect(plan.steps[1].dataSetIds).toEqual([next.dataSets[0].id]);
    expect(plan.graphs[0].type).toBe(w.graphs[0].type);
  });

  it('says so when the new table is a different kind or is narrower', () => {
    const { p, t } = project();
    const w = recordWorkflow(p, t.id, 'Weekly run')!;
    const other = makeMultivarTable('People', [{ title: 'Age', values: [1, 2] }]);
    expect(planFor(w, other).steps).toHaveLength(0);
    expect(planFor(w, other).warnings[0]).toMatch(/multivar table/);
    const narrow = makeTable('Week 3', 'raw', [{ title: 'Control', values: [[1, 2]] }]);
    const plan = planFor(w, narrow);
    expect(plan.warnings[0]).toMatch(/1 columns/);
    // The t test asked for two columns and finds one: it runs on what is there.
    expect(plan.steps[0].dataSetIds).toEqual([narrow.dataSets[0].id]);
  });

  it('keeps saved workflows, newest first, and deletes them', () => {
    const { p, t } = project();
    const a = recordWorkflow(p, t.id, 'One')!;
    const b = recordWorkflow(p, t.id, 'Two')!;
    saveWorkflow(a);
    const list = saveWorkflow(b);
    expect(list.map((w) => w.name)).toEqual(['Two', 'One']);
    expect(loadWorkflows()).toHaveLength(2);
    expect(deleteWorkflow(b.id).map((w) => w.name)).toEqual(['One']);
  });
});
