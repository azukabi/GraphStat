import { describe, expect, it } from 'vitest';
import { writeupMarkdown, writeupSections } from './writeup';
import { makeTable } from './table';
import { emptyProject } from './store';
import { makeGraph } from '../graph/defaults';
import { newId } from './ids';
import type { Analysis } from './types';
import type { ResultState } from './store';

function project() {
  const p = emptyProject();
  p.title = 'Enzyme study';
  const t = makeTable('Enzyme activity', 'raw', [
    { title: 'Control', values: [[10, 12, 11, 13, 12, 11]] },
    { title: 'Treated', values: [[20, 22, 21, 23, 20, 22]] },
  ]);
  p.tables[t.id] = t;
  p.order.push(t.id);
  const g = makeGraph(t);
  p.graphs[g.id] = g;
  p.order.push(g.id);
  const a: Analysis = { id: newId(), name: 'Unpaired t test', type: 'ttest', tableId: t.id, dataSetIds: t.dataSets.map((d) => d.id), params: {} };
  p.analyses[a.id] = a;
  p.order.push(a.id);
  const results: Record<string, ResultState> = {
    [a.id]: {
      status: 'ok',
      result: {
        tabs: [{ title: 'Unpaired t test', columns: ['', ''], rows: [{ label: 'P value', cells: [0.0003] }, { label: 'Difference', cells: [9.5] }] }],
        values: { p: 0.0003, test: 'Unpaired t test' },
      },
    } as unknown as ResultState,
  };
  return { p, t, g, a, results };
}

const opts = { version: '0.29.0' };

describe('draft write-up', () => {
  it('opens with the methods, naming the data and the software', () => {
    const { p, results } = project();
    const s = writeupSections(p, results, opts);
    expect(s[0].title).toBe('Methods');
    expect(s[0].paragraphs[0]).toContain('Enzyme activity');
    expect(s[0].paragraphs[0]).toContain('Graph stat 0.29.0');
  });

  it('says each method once, however many analyses share it', () => {
    const { p, a, results } = project();
    const twin: Analysis = { ...a, id: newId(), name: 'Unpaired t test again' };
    p.analyses[twin.id] = twin;
    p.order.push(twin.id);
    results[twin.id] = results[a.id];
    const methods = writeupSections(p, results, opts)[0].paragraphs;
    const tTests = methods.filter((m) => m.toLowerCase().includes('t test'));
    expect(tTests).toHaveLength(1);
  });

  it('reads each result in plain words, with its headline numbers', () => {
    const { p, results } = project();
    const s = writeupSections(p, results, opts);
    const res = s.find((x) => x.title === 'Results');
    expect(res).toBeTruthy();
    expect(res!.paragraphs.join(' ')).toContain('Unpaired t test');
    expect(res!.numbers?.[0]).toContain('P value');
  });

  it('writes a caption for every graph', () => {
    const { p, results } = project();
    const figs = writeupSections(p, results, opts).find((s) => s.title === 'Figure captions');
    expect(figs?.paragraphs[0]).toMatch(/^Figure 1\./);
    expect(figs?.paragraphs[0]).toContain('Control');
  });

  it('can leave the captions and the numbers out', () => {
    const { p, results } = project();
    const s = writeupSections(p, results, { ...opts, figures: false, keyNumbers: false });
    expect(s.some((x) => x.title === 'Figure captions')).toBe(false);
    expect(s.find((x) => x.title === 'Results')?.numbers).toBeUndefined();
  });

  it('skips an analysis with no results when asked to', () => {
    const { p, a, results } = project();
    const pending: Analysis = { ...a, id: newId(), name: 'Not run yet' };
    p.analyses[pending.id] = pending;
    p.order.push(pending.id);
    const kept = writeupSections(p, results, { ...opts, skipEmpty: true });
    expect(JSON.stringify(kept)).not.toContain('has not been calculated');
    const all = writeupSections(p, results, { ...opts, skipEmpty: false });
    expect(JSON.stringify(all)).toContain('has not been calculated');
  });

  it('writes Markdown with the project title and a warning to check it', () => {
    const { p, results } = project();
    const md = writeupMarkdown(p, results, opts);
    expect(md.startsWith('# Enzyme study')).toBe(true);
    expect(md).toContain('Check every number');
    expect(md).toContain('## Methods');
    expect(md).toContain('## Results');
  });
});
