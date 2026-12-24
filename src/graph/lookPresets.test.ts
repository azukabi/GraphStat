import { describe, expect, it } from 'vitest';
import { GRAPH_STYLES, applyGraphStyle, printWarning } from './lookPresets';
import { makeTable } from '../model/table';
import { makeGraph } from './defaults';

const graph = () => makeGraph(makeTable('Enzyme', 'raw', [{ title: 'Control', values: [[1, 2, 3]] }, { title: 'Treated', values: [[4, 5, 6]] }]));

describe('graph styles', () => {
  it('offers the paper look and the ones meant for slides', () => {
    expect(GRAPH_STYLES[0].id).toBe('paper');
    expect(GRAPH_STYLES.filter((s) => s.slides).length).toBeGreaterThanOrEqual(4);
  });

  it('puts a frosted panel and see-through fills on the graph', () => {
    const g = graph();
    applyGraphStyle(g, 'glassDark');
    expect(g.glass?.on).toBe(true);
    expect(g.pageBg).toBe('#101624');
    expect(Object.values(g.formats).every((f) => f.barOpacity < 1)).toBe(true);
    expect(g.textColor).toBe('#f2f6ff');
  });

  it('makes the type and lines bigger for a talk', () => {
    const g = graph();
    const before = g.titleSize;
    applyGraphStyle(g, 'talkDark');
    expect(g.titleSize).toBeGreaterThan(before);
    expect(g.x.fontSize).toBe(17);
    expect(Object.values(g.formats).every((f) => f.lineWidth >= 3)).toBe(true);
  });

  it('puts everything back for the paper look', () => {
    const g = graph();
    applyGraphStyle(g, 'glassDark');
    applyGraphStyle(g, 'paper');
    expect(g.glass).toBeUndefined();
    expect(g.pageBg).toBe('#ffffff');
    expect(Object.values(g.formats).every((f) => f.barOpacity === 1)).toBe(true);
    expect(printWarning(g)).toBeNull();
  });

  it('says when a look will not print well', () => {
    const g = graph();
    applyGraphStyle(g, 'talkDark');
    expect(printWarning(g)).toContain('dark page');
    const h = graph();
    applyGraphStyle(h, 'glassLight');
    Object.values(h.formats).forEach((f) => (f.barOpacity = 0.2));
    expect(printWarning(h)).toContain('washed out');
  });
});

describe('switching between looks', () => {
  it('brings the error bars back to a dark colour when the light looks are chosen', () => {
    const g = graph();
    applyGraphStyle(g, 'talkDark');
    expect(Object.values(g.formats).every((f) => f.errorColor === '#e6ebf2')).toBe(true);
    applyGraphStyle(g, 'talkLight');
    expect(Object.values(g.formats).every((f) => f.errorColor === '#111111')).toBe(true);
    applyGraphStyle(g, 'paper');
    expect(Object.values(g.formats).every((f) => f.errorColor === '#333333')).toBe(true);
  });
});
