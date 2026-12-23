import { describe, expect, it } from 'vitest';
import { contourSegments, fieldFrom, levelsFor, project, stackSeries, surfaceQuads } from './surface';

const gridPoints = () => {
  const pts = [];
  for (let x = 0; x <= 4; x++) for (let y = 0; y <= 4; y++) pts.push({ x, y, z: x + y });
  return pts;
};

describe('contour and surface', () => {
  it('uses the values as they are when the points already form a grid', () => {
    const f = fieldFrom(gridPoints())!;
    expect(f.exact).toBe(true);
    expect(f.xs).toEqual([0, 1, 2, 3, 4]);
    expect(f.z[2][3]).toBe(5);
    expect([f.lo, f.hi]).toEqual([0, 8]);
  });

  it('fills a grid from scattered points, keeping the values at the points', () => {
    const pts = [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 10 },
      { x: 0, y: 1, z: 10 },
      { x: 1, y: 1, z: 20 },
      { x: 0.5, y: 0.5, z: 10 },
      { x: 0.2, y: 0.8, z: 9 },
    ];
    const f = fieldFrom(pts, 11)!;
    expect(f.exact).toBe(false);
    expect(f.xs).toHaveLength(11);
    expect(f.z[0][0]).toBeCloseTo(0, 6);
    expect(f.z[10][10]).toBeCloseTo(20, 6);
    expect(f.lo).toBeGreaterThanOrEqual(0);
    expect(f.hi).toBeLessThanOrEqual(20);
  });

  it('says nothing when there is almost no data', () => {
    expect(fieldFrom([{ x: 1, y: 1, z: 1 }])).toBeNull();
  });

  it('picks round levels', () => {
    expect(levelsFor(0, 8, 8)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(levelsFor(0, 1, 4)).toEqual([0.2, 0.4, 0.6, 0.8]);
  });

  it('cuts the grid where a level crosses it', () => {
    const f = fieldFrom(gridPoints())!;
    const segs = contourSegments(f, 4);
    expect(segs.length).toBeGreaterThan(0);
    // z = x + y, so the line z = 4 runs along x + y = 4.
    for (const s of segs) {
      expect(s.x1 + s.y1).toBeCloseTo(4, 6);
      expect(s.x2 + s.y2).toBeCloseTo(4, 6);
    }
    expect(contourSegments(f, 99)).toHaveLength(0);
  });

  it('turns and tilts a point', () => {
    const p = project(1, 0, 0, 0, 90);
    expect(p.px).toBeCloseTo(1, 6);
    expect(p.py).toBeCloseTo(0, 6);
    const q = project(0, 0, 1, 0, 0);
    expect(q.py).toBeCloseTo(-1, 6);
  });

  it('draws the far facets first', () => {
    const quads = surfaceQuads(fieldFrom(gridPoints())!, 30, 50);
    expect(quads).toHaveLength(16);
    for (let i = 1; i < quads.length; i++) expect(quads[i].depth).toBeGreaterThanOrEqual(quads[i - 1].depth);
    expect(quads.every((q) => q.pts.length === 4 && q.shade > 0 && q.shade <= 1)).toBe(true);
  });

  it('stacks series one on the next', () => {
    const s = stackSeries([
      [1, 2, 3],
      [2, 2, 2],
      [0, null, 1],
    ]);
    expect(s[0]).toEqual({ lo: [0, 0, 0], hi: [1, 2, 3] });
    expect(s[1]).toEqual({ lo: [1, 2, 3], hi: [3, 4, 5] });
    expect(s[2]).toEqual({ lo: [3, 4, 5], hi: [3, 4, 6] });
  });
});
