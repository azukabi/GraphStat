import { describe, expect, it } from 'vitest';
import { project, threeSpec } from './Ternary3D';
import { makeMultivarTable } from '../model/table';
import { makeGraph } from './defaults';

const table = makeMultivarTable('Soil', [
  { title: 'Field', values: ['A', 'B', 'A'] },
  { title: 'Sand', values: [60, 30, 55] },
  { title: 'Silt', values: [25, 45, 30] },
  { title: 'Clay', values: [15, 25, 15] },
]);

describe('three columns at once', () => {
  it('picks the number columns by default and colours by the text one', () => {
    const s = threeSpec(makeGraph(table), table);
    expect([s.a, s.b, s.c]).toEqual([1, 2, 3]);
    expect(s.group).toBe(0);
  });

  it('keeps a chosen column, and lets the colouring be turned off', () => {
    const g = makeGraph(table);
    g.three = { a: 3, group: -1 };
    const s = threeSpec(g, table);
    expect(s.a).toBe(3);
    expect(s.group).toBe(-1);
  });

  it('turning the view moves a point, and the depth changes with it', () => {
    const a = project(0.5, 0.2, -0.1, 0, 25);
    const b = project(0.5, 0.2, -0.1, 90, 25);
    expect(a.px).not.toBeCloseTo(b.px);
    expect(a.depth).not.toBeCloseTo(b.depth);
  });

  it('a point on the axis of rotation stays put', () => {
    const a = project(0, 0, 0.4, 0, 30);
    const b = project(0, 0, 0.4, 120, 30);
    expect(a.px).toBeCloseTo(b.px);
    expect(a.py).toBeCloseTo(b.py);
  });
});
