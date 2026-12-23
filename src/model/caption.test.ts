import { describe, expect, it } from 'vitest';
import { captionFor, captionForLayout, captionParts } from './caption';
import { makeTable } from './table';
import { emptyProject } from './store';
import { makeGraph } from '../graph/defaults';
import { newId } from './ids';
import type { Analysis } from './types';

function project() {
  const p = emptyProject();
  const t = makeTable('Enzyme activity', 'raw', [
    { title: 'Control', values: [[10, 12, 11, 13, 12, 11]] },
    { title: 'Treated', values: [[20, 22, 21, 23, 20, 22]] },
  ]);
  p.tables[t.id] = t;
  p.order.push(t.id);
  const g = makeGraph(t);
  g.error = 'sd';
  p.graphs[g.id] = g;
  p.order.push(g.id);
  return { p, t, g };
}

describe('figure captions', () => {
  it('says what the graph draws, and for which groups', () => {
    const { p, t, g } = project();
    const parts = captionParts(p, {}, g, t);
    expect(parts.shows).toContain('Control');
    expect(parts.shows).toContain('Treated');
  });

  it('counts the values, and says so once when the groups match', () => {
    const { p, t, g } = project();
    expect(captionParts(p, {}, g, t).n).toBe('n = 6 in each of the 2 groups.');
  });

  it('counts each group when they differ', () => {
    const { p, t, g } = project();
    p.tables[t.id].dataSets[1].sub[0] = [20, 22, 21, null, null, null];
    expect(captionParts(p, {}, g, t).n).toBe('n = 6, 3 (9 values in all).');
  });

  it('leaves out values that were excluded', () => {
    const { p, t, g } = project();
    p.tables[t.id].dataSets[0].excluded = ['0:0', '0:1'];
    expect(captionParts(p, {}, g, t).n).toContain('n = 4, 6');
  });

  it('says what the error bars mean', () => {
    const { p, t, g } = project();
    expect(captionParts(p, {}, g, t).error).toBe('Error bars are the standard deviation.');
    p.graphs[g.id].error = 'none';
    expect(captionParts(p, {}, p.graphs[g.id], t).error).toBe('');
  });

  it('adds the P value of an analysis of the same table', () => {
    const { p, t, g } = project();
    const a: Analysis = { id: newId(), name: 'Unpaired t test', type: 'ttest', tableId: t.id, dataSetIds: t.dataSets.map((d) => d.id), params: {} };
    p.analyses[a.id] = a;
    const text = captionFor(p, { [a.id]: { result: { tabs: [], values: { p: 0.0003, test: 'Unpaired t test' } } } }, g, t);
    expect(text).toContain('Unpaired t test: P = 3.00e-4.');
  });

  it('writes a very small P value as a limit', () => {
    const { p, t, g } = project();
    const a: Analysis = { id: newId(), name: 'Unpaired t test', type: 'ttest', tableId: t.id, dataSetIds: [], params: {} };
    p.analyses[a.id] = a;
    expect(captionFor(p, { [a.id]: { result: { tabs: [], values: { p: 1e-9 } } } }, g, t)).toContain('P < 0.0001');
  });

  it('letters the panels of a figure page', () => {
    const { p, g } = project();
    const layout = { id: newId(), name: 'Figure 1', orientation: 'portrait' as const, items: [
      { id: newId(), kind: 'graph' as const, graphId: g.id, x: 0, y: 0, w: 200, h: 200 },
      { id: newId(), kind: 'graph' as const, graphId: g.id, x: 0, y: 220, w: 200, h: 200 },
    ] };
    p.layouts = { [layout.id]: layout };
    const text = captionForLayout(p, {}, layout);
    expect(text.startsWith('(A) ')).toBe(true);
    expect(text).toContain('(B) ');
  });
});
