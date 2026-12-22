import { describe, expect, it } from 'vitest';
import { dendroSegments, hclust } from './hclust';

describe('hierarchical clustering', () => {
  it('puts close rows next to each other', () => {
    const M = [[0, 0], [10, 10], [0.2, 0.1], [10.1, 9.8], [5, 5]];
    const t = hclust(M);
    expect(t.order).toHaveLength(5);
    const at = (i: number) => t.order.indexOf(i);
    expect(Math.abs(at(0) - at(2))).toBe(1);
    expect(Math.abs(at(1) - at(3))).toBe(1);
    expect(t.merges).toHaveLength(4);
    // Heights never go down as clusters join.
    for (let k = 1; k < t.merges.length; k++) expect(t.merges[k].height).toBeGreaterThanOrEqual(t.merges[k - 1].height - 1e-9);
    expect(dendroSegments(t, (k) => k * 10)).toHaveLength(4);
  });
  it('matches average linkage by hand', () => {
    // 1-D points 0, 1, 5: first 0 and 1 join at 1, then 5 joins at the mean of 5 and 4 = 4.5.
    const t = hclust([[0], [1], [5]]);
    expect(t.merges.map((m) => m.height)).toEqual([1, 4.5]);
  });
});
