import { describe, expect, it } from 'vitest';
import { describePoints, pointsInBox, type PointRef } from './pointSelect';

/** A stand-in for the drawn graph: elements that report where they are on screen. */
function fakeRoot(points: { ds: string; row: number; sub?: number; x: number; y: number }[]) {
  const nodes = points.map((p) => ({
    getAttribute: (name: string) => (name === 'data-ds' ? p.ds : name === 'data-row' ? String(p.row) : name === 'data-sub' ? (p.sub === undefined ? null : String(p.sub)) : null),
    getBoundingClientRect: () => ({ left: p.x - 3, top: p.y - 3, width: 6, height: 6 }),
  }));
  return { querySelectorAll: () => ({ forEach: (f: (n: unknown) => void) => nodes.forEach(f) }) } as unknown as Element;
}

describe('picking points on a graph', () => {
  const root = fakeRoot([
    { ds: 'A', row: 0, sub: 0, x: 10, y: 10 },
    { ds: 'A', row: 1, sub: 0, x: 50, y: 50 },
    { ds: 'B', row: 1, sub: 1, x: 52, y: 52 },
    { ds: 'B', row: 4, x: 200, y: 200 },
  ]);

  it('finds only the points inside the box', () => {
    const got = pointsInBox(root, { left: 40, top: 40, right: 60, bottom: 60 });
    expect(got).toEqual([
      { ds: 'A', row: 1, sub: 0 },
      { ds: 'B', row: 1, sub: 1 },
    ]);
  });

  it('keeps the replicate column when the graph draws every replicate', () => {
    const [p] = pointsInBox(root, { left: 0, top: 0, right: 20, bottom: 20 });
    expect(p.sub).toBe(0);
  });

  it('leaves the column out when the point stands for a whole row', () => {
    const [p] = pointsInBox(root, { left: 190, top: 190, right: 210, bottom: 210 });
    expect(p.sub).toBeUndefined();
  });

  it('an empty box finds nothing', () => {
    expect(pointsInBox(root, { left: 300, top: 300, right: 400, bottom: 400 })).toEqual([]);
  });

  it('says what was picked, by row title where there is one', () => {
    const refs: PointRef[] = [
      { ds: 'A', row: 0 },
      { ds: 'A', row: 2 },
    ];
    expect(describePoints(refs, ['Control', null, 'Dose 10'])).toBe('2 points from Control, Dose 10');
    expect(describePoints([], [])).toBe('No points in the box');
  });

  it('counts the rows beyond the first few', () => {
    const refs = [0, 1, 2, 3, 4, 5].map((row) => ({ ds: 'A', row }));
    expect(describePoints(refs, [])).toBe('6 points from row 1, row 2, row 3, row 4 and 2 more');
  });
});
