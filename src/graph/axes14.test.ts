import { describe, expect, it } from 'vitest';
import { makeScale } from './axes';
import { defaultAxis } from './defaults';

describe('axis gap', () => {
  it('splits a linear axis in two segments and leaves out the gap', () => {
    const axis = { ...defaultAxis('Y'), gap: { from: 20, to: 80, at: 50 } };
    const sc = makeScale(axis, [0, 5, 10, 90, 100], [300, 0], true);
    const p = (v: number) => sc.s(v) as number;
    expect(sc.gapPx).toBeDefined();
    expect(p(0)).toBeCloseTo(300);
    expect(p(100)).toBeCloseTo(0);
    expect(p(20)).toBeGreaterThan(p(80));
    expect(p(20) - p(80)).toBeCloseTo(10);
    expect(sc.ticks.every((t) => t <= 20 || t >= 80)).toBe(true);
    expect(sc.s.domain()).toEqual([0, 100]);
  });
  it('ignores a gap on a log axis or when the gap is empty', () => {
    expect(makeScale({ ...defaultAxis('Y'), scale: 'log10', gap: { from: 2, to: 5, at: 50 } }, [1, 100], [300, 0], false).gapPx).toBeUndefined();
    expect(makeScale({ ...defaultAxis('Y'), gap: { from: 5, to: 2, at: 50 } }, [1, 100], [300, 0], false).gapPx).toBeUndefined();
  });
});
