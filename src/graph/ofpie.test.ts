import { describe, expect, it } from 'vitest';
import { OF_PIE_DEFAULTS, splitOfPie, type Slice } from './PartsGraph';

function slices(values: number[]): Slice[] {
  const total = values.reduce((a, b) => a + b, 0);
  return values.map((v, i) => ({ row: i, title: `Row ${i + 1}`, value: v, frac: v / total }));
}

describe('pie of pies', () => {
  it('adds the smallest slices together into one slice of the main pie', () => {
    const { main, broken } = splitOfPie(slices([50, 30, 8, 7, 5]), { ...OF_PIE_DEFAULTS, mode: 'smallest', count: 3 });
    expect(broken.map((s) => s.value)).toEqual([8, 7, 5]);
    expect(main.map((s) => s.value)).toEqual([50, 30, 20]);
    expect(main[2].row).toBe(-1);
    expect(main[2].frac).toBeCloseTo(0.2, 10);
    // The second chart's slices are shares of the group, not of the whole.
    expect(broken.reduce((a, s) => a + s.frac, 0)).toBeCloseTo(1, 10);
  });

  it('can take every slice under a size', () => {
    const { main, broken } = splitOfPie(slices([60, 25, 6, 5, 4]), { ...OF_PIE_DEFAULTS, mode: 'under', under: 10 });
    expect(broken.map((s) => s.row)).toEqual([2, 3, 4]);
    expect(main.map((s) => s.value)).toEqual([60, 25, 15]);
  });

  it('can take the rows the user ticks', () => {
    const { main, broken } = splitOfPie(slices([40, 30, 20, 10]), { ...OF_PIE_DEFAULTS, mode: 'rows', rows: [1, 3] });
    expect(broken.map((s) => s.row)).toEqual([1, 3]);
    expect(main.map((s) => s.row)).toEqual([0, 2, -1]);
    expect(main[2].value).toBe(40);
  });

  it('leaves the pie alone when the breakout would hold everything or almost nothing', () => {
    expect(splitOfPie(slices([5, 4, 3]), { ...OF_PIE_DEFAULTS, mode: 'smallest', count: 3 }).broken).toHaveLength(0);
    expect(splitOfPie(slices([5, 4, 3]), { ...OF_PIE_DEFAULTS, mode: 'smallest', count: 1 }).broken).toHaveLength(0);
    expect(splitOfPie(slices([50, 30, 20]), { ...OF_PIE_DEFAULTS, mode: 'under', under: 1 }).broken).toHaveLength(0);
  });
});
