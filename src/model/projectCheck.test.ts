import { describe, expect, it } from 'vitest';
import { checkProject, checkSummary, checkText } from './projectCheck';
import { makeTable } from './table';
import { emptyProject } from './store';
import { makeGraph } from '../graph/defaults';

function project() {
  const p = emptyProject();
  const t = makeTable('Enzyme activity', 'raw', [
    { title: 'Control', values: [[10, 12, 11, 13, 12, 11]] },
    { title: 'Treated', values: [[20, 22, 21, 23, 20, 22]] },
  ]);
  p.tables[t.id] = t;
  p.order.push(t.id);
  return { p, t };
}

describe('project check', () => {
  it('asks for the axis titles a figure needs', () => {
    const { p, t } = project();
    const g = makeGraph(t);
    g.y = { ...g.y, title: '' };
    p.graphs[g.id] = g;
    p.order.push(g.id);
    const issues = checkProject(p);
    expect(issues.some((i) => i.area === 'Graphs' && i.text.includes('Y axis has no title'))).toBe(true);
  });

  it('flags type too small to read', () => {
    const { p, t } = project();
    const g = makeGraph(t);
    g.y = { ...g.y, title: 'Activity', fontSize: 4 };
    g.x = { ...g.x, title: 'Group' };
    p.graphs[g.id] = g;
    p.order.push(g.id);
    expect(checkProject(p).some((i) => i.text.includes('4 pt'))).toBe(true);
  });

  it('says when a table has not been analysed, and when it holds nothing', () => {
    const { p } = project();
    const empty = makeTable('Spare', 'raw', [{ title: 'A', values: [[]] }]);
    p.tables[empty.id] = empty;
    p.order.push(empty.id);
    const issues = checkProject(p);
    expect(issues.some((i) => i.sheet === 'Enzyme activity' && i.text === 'This table has not been analysed.')).toBe(true);
    expect(issues.some((i) => i.sheet === 'Spare' && i.text.includes('no values'))).toBe(true);
  });

  it('counts what needs attention and writes it out as text', () => {
    const { p, t } = project();
    const g = makeGraph(t);
    g.y = { ...g.y, title: '' };
    p.graphs[g.id] = g;
    p.order.push(g.id);
    const issues = checkProject(p);
    const { warn, clean } = checkSummary(issues);
    expect(warn).toBeGreaterThan(0);
    expect(clean).toBe(false);
    const text = checkText(p, issues);
    expect(text).toContain('Project check');
    expect(text).toContain('Graphs');
    expect(text.trim().endsWith('worth knowing.')).toBe(true);
  });

  it('is clean when nothing is wrong', () => {
    const p = emptyProject();
    p.title = 'Mitochondria study';
    const issues = checkProject(p).filter((i) => i.area !== 'Data');
    expect(issues.filter((i) => i.level === 'warn')).toEqual([]);
  });
});
