import { describe, expect, it } from 'vitest';
import { compareProjects, diffSummary, diffText, graphChanges, matchSheets, paramChanges, tableChanges } from './compareProjects';
import type { Analysis, DataTable, Graph, Project } from './types';

function table(id: string, name: string, cols: { title: string; values: (number | null)[]; text?: string[] }[]): DataTable {
  return {
    id, name, kind: 'multivar', yFormat: 'raw', rowCount: Math.max(...cols.map((c) => c.values.length)),
    dataSets: cols.map((c, i) => ({ id: `${id}-d${i}`, title: c.title, sub: [c.values], excluded: [], text: c.text })),
  } as unknown as DataTable;
}

function project(): Project {
  const p: Project = { formatVersion: 1, id: 'p', title: 'Study', tables: {}, analyses: {}, graphs: {}, layouts: {}, order: [] };
  p.tables.t1 = table('t1', 'Wounds', [{ title: 'Control', values: [1, 2, 3] }, { title: 'Drug', values: [4, 5, 6] }]);
  p.analyses.a1 = { id: 'a1', name: 'ANOVA', type: 'anova1', tableId: 't1', dataSetIds: ['t1-d0', 't1-d1'], params: { alpha: 0.05, posthoc: 'tukey' } } as unknown as Analysis;
  p.graphs.g1 = { id: 'g1', name: 'Bars', tableId: 't1', type: 'bar', showTitle: true } as unknown as Graph;
  p.order = ['t1', 'a1', 'g1'];
  return p;
}

const clone = (p: Project) => JSON.parse(JSON.stringify(p)) as Project;

describe('comparing two projects', () => {
  it('finds nothing when the two are the same', () => {
    const d = compareProjects(project(), clone(project()));
    expect(d.sections).toEqual([]);
    expect(diffSummary(d)).toMatch(/the same/);
  });

  it('names a changed value with its row and both numbers', () => {
    const b = clone(project());
    b.tables.t1.dataSets[1].sub[0][2] = 99;
    const d = compareProjects(project(), b);
    const line = d.sections[0].lines[0];
    expect(line.kind).toBe('changed');
    expect(line.detail).toContain('Drug, row 3: 6 → 99');
  });

  it('counts a new sheet and one that is only on the left', () => {
    const b = clone(project());
    b.graphs.g2 = { id: 'g2', name: 'Scatter', tableId: 't1', type: 'xy' } as unknown as Graph;
    delete b.analyses.a1;
    const d = compareProjects(project(), b);
    expect(d.counts.added).toBe(1);
    expect(d.counts.removed).toBe(1);
    expect(diffText(d)).toContain('+ New graph: Scatter');
    expect(diffText(d)).toContain('- Only on the left: ANOVA');
  });

  it('matches sheets by name when the ids differ, as in two separate files', () => {
    const a = { x1: { id: 'x1', name: 'Wounds' } };
    const b = { y9: { id: 'y9', name: 'wounds' } };
    const m = matchSheets(a, b);
    expect(m.both.length).toBe(1);
    expect(m.onlyA).toEqual([]);
    expect(m.onlyB).toEqual([]);
  });

  it('prefers the same id over the same name', () => {
    const a = { s1: { id: 's1', name: 'Alpha' }, s2: { id: 's2', name: 'Beta' } };
    const b = { s1: { id: 's1', name: 'Beta' }, s2: { id: 's2', name: 'Alpha' } };
    const m = matchSheets(a, b);
    expect(m.both.map(([x, y]) => `${x.name}→${y.name}`)).toEqual(['Alpha→Beta', 'Beta→Alpha']);
  });

  it('lists the settings of an analysis one by one', () => {
    const a = project().analyses.a1;
    const b = { ...a, params: { alpha: 0.01, posthoc: 'tukey', correction: 'holm' } } as Analysis;
    expect(paramChanges(a, b)).toEqual(['alpha: 0.05 → 0.01', 'correction: (not set) → "holm"']);
  });

  it('notices a changed analysis type', () => {
    const a = project().analyses.a1;
    const b = { ...a, type: 'kruskal' } as unknown as Analysis;
    expect(paramChanges(a, b)[0]).toBe('Analysis: anova1 → kruskal');
  });

  it('lists the graph settings that differ and leaves the name out', () => {
    const a = project().graphs.g1;
    const b = { ...a, name: 'Other', showTitle: false, type: 'scatter' } as unknown as Graph;
    expect(graphChanges(a, b)).toEqual(['showTitle: true → false', 'type: "bar" → "scatter"']);
  });

  it('reports a renamed sheet with its old and new name', () => {
    const b = clone(project());
    b.graphs.g1.name = 'Columns';
    const d = compareProjects(project(), b);
    const graphs = d.sections.find((s) => s.title === 'Graphs')!;
    expect(graphs.lines[0].detail).toContain('Renamed: Bars → Columns');
  });

  it('says how many rows and columns the table gained', () => {
    const a = project().tables.t1;
    const b = clone(project()).tables.t1;
    b.dataSets.push({ id: 'n', title: 'New', sub: [[7, 8, 9]], excluded: [] } as never);
    b.rowCount = 5;
    expect(tableChanges(a, b)).toEqual(['2 → 3 columns', '3 → 5 rows']);
  });

  it('writes the whole comparison out as text with its headings', () => {
    const b = clone(project());
    b.title = 'Study 2';
    b.tables.t1.dataSets[0].sub[0][0] = 10;
    const text = diffText(compareProjects(project(), b, 'Now', 'Saved version'));
    expect(text.startsWith('Comparing Now with Saved version')).toBe(true);
    expect(text).toContain('The project');
    expect(text).toContain('Title: Study → Study 2');
    expect(text).toContain('Control, row 1: 1 → 10');
  });
});
