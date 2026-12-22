import { describe, expect, it } from 'vitest';
import { matchAxes } from './matchAxes';
import { makeGraph } from './defaults';
import { makeTable } from '../model/table';
import type { Project } from '../model/types';

describe('match axes', () => {
  it('gives every graph the same Y range covering all data', () => {
    const a = makeTable('A', 'raw', [{ title: 'x', values: [[1, 2, 3]] }]);
    const b = makeTable('B', 'raw', [{ title: 'y', values: [[10, 40, 55]] }]);
    const ga = makeGraph(a);
    const gb = makeGraph(b);
    const p = { tables: { [a.id]: a, [b.id]: b }, graphs: { [ga.id]: ga, [gb.id]: gb } } as unknown as Project;
    expect(matchAxes(p, [ga.id, gb.id])).toBe(2);
    expect(ga.y.min).toBe(gb.y.min);
    expect(ga.y.max).toBe(gb.y.max);
    expect(ga.y.min!).toBeLessThanOrEqual(1);
    expect(ga.y.max!).toBeGreaterThanOrEqual(55);
  });
});
