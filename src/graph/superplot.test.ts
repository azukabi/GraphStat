import { describe, expect, it } from 'vitest';
import { compareMeans, holm, overallTest } from './SuperPlot';

describe('SuperPlot tests on experiment means', () => {
  it('paired t test when every experiment has both conditions', () => {
    // differences 1, 2, 3 -> t = 2 / (1 / sqrt 3) = 3.464, df 2, P = 0.0742
    const r = compareMeans([10, 12, 11], [11, 14, 14]);
    expect(r?.test).toBe('paired t test');
    expect(r!.p).toBeCloseTo(0.0742, 3);
  });
  it("Welch's t test when experiments are missing", () => {
    const r = compareMeans([10, 12, 11, null], [null, 14, 15, 13]);
    expect(r?.test).toBe("Welch's t test");
    expect(r!.p).toBeGreaterThan(0);
  });
  it('repeated measures ANOVA on complete blocks', () => {
    const r = overallTest([
      [10, 12, 11],
      [11, 14, 14],
      [9, 11, 10.5],
    ]);
    expect(r?.test).toBe('repeated measures ANOVA');
    expect(r!.p).toBeCloseTo(0.0065, 4);
  });
  it('Holm adjustment', () => {
    expect(holm([0.01, 0.04, 0.03])).toEqual([0.03, 0.06, 0.06]);
  });
});
