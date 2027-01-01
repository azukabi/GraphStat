import { describe, expect, it } from 'vitest';
import { mosaicLayout, residualFill, treemapLayout, waffleCounts } from './PartsExtra';

describe('mosaicLayout', () => {
  it('gives every tile an area in proportion to its count', () => {
    const { tiles, grand } = mosaicLayout([[30, 10], [20, 40]], 400, 200, 0);
    expect(grand).toBe(100);
    const total = tiles.reduce((a, t) => a + t.w * t.h, 0);
    expect(total).toBeCloseTo(400 * 200, 3);
    const a = tiles.find((t) => t.col === 0 && t.row === 0) as NonNullable<(typeof tiles)[0]>;
    expect(a.w * a.h).toBeCloseTo(0.3 * 400 * 200, 3);
  });

  it('column widths follow the column totals', () => {
    const { tiles } = mosaicLayout([[10, 10], [30, 30]], 400, 200, 0);
    expect(tiles.find((t) => t.col === 0)?.w).toBeCloseTo(100, 6);
    expect(tiles.find((t) => t.col === 1)?.w).toBeCloseTo(300, 6);
  });

  it('expects independence and reports the standardised residual', () => {
    const { tiles } = mosaicLayout([[40, 10], [10, 40]], 400, 200, 0);
    const t = tiles.find((x) => x.col === 0 && x.row === 0) as NonNullable<(typeof tiles)[0]>;
    expect(t.expected).toBeCloseTo(25, 6);
    expect(t.resid).toBeCloseTo(3, 6);
  });

  it('leaves an empty cell out and still fills the column', () => {
    const { tiles } = mosaicLayout([[10, 0], [5, 5]], 400, 200, 0);
    const col0 = tiles.filter((t) => t.col === 0);
    expect(col0).toHaveLength(1);
    expect(col0[0].h).toBeCloseTo(200, 6);
  });

  it('draws nothing when every count is zero', () => {
    expect(mosaicLayout([[0, 0], [0, 0]], 400, 200).tiles).toHaveLength(0);
  });
});

describe('residualFill', () => {
  it('stays grey inside two residuals and parts into blue and red outside', () => {
    expect(residualFill(1.5)).toContain('150,158,166');
    expect(residualFill(3)).toContain('0,87,255');
    expect(residualFill(-3)).toContain('255,30,86');
  });
});

describe('treemapLayout', () => {
  const items = [40, 25, 15, 12, 8].map((v, i) => ({ row: i, title: `Part ${i}`, value: v, frac: v / 100 }));

  it('fills the box and gives each part its share of the area', () => {
    const tiles = treemapLayout(items, 300, 200);
    expect(tiles).toHaveLength(5);
    const area = tiles.reduce((a, t) => a + t.w * t.h, 0);
    expect(area).toBeCloseTo(300 * 200, 1);
    const big = tiles.find((t) => t.row === 0) as NonNullable<(typeof tiles)[0]>;
    expect(big.w * big.h).toBeCloseTo(0.4 * 300 * 200, 1);
  });

  it('keeps the rectangles inside the box', () => {
    for (const t of treemapLayout(items, 300, 200)) {
      expect(t.x).toBeGreaterThanOrEqual(-1e-6);
      expect(t.y).toBeGreaterThanOrEqual(-1e-6);
      expect(t.x + t.w).toBeLessThanOrEqual(300 + 1e-6);
      expect(t.y + t.h).toBeLessThanOrEqual(200 + 1e-6);
    }
  });

  it('keeps the shapes close to square', () => {
    for (const t of treemapLayout(items, 300, 200)) expect(Math.max(t.w / t.h, t.h / t.w)).toBeLessThan(4);
  });

  it('drops values that are not positive', () => {
    expect(treemapLayout([...items, { row: 9, title: 'None', value: 0, frac: 0 }], 300, 200)).toHaveLength(5);
  });
});

describe('waffleCounts', () => {
  it('always uses all hundred squares', () => {
    expect(waffleCounts([1 / 3, 1 / 3, 1 / 3]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(waffleCounts([0.555, 0.333, 0.112]).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('gives the spare squares to the largest remainders', () => {
    expect(waffleCounts([1 / 3, 1 / 3, 1 / 3])).toEqual([34, 33, 33]);
    expect(waffleCounts([0.505, 0.495])).toEqual([51, 49]);
  });

  it('can count a different number of squares', () => {
    expect(waffleCounts([0.5, 0.25, 0.25], 20)).toEqual([10, 5, 5]);
  });
});
