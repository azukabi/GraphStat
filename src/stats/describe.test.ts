import { describe, expect, it } from 'vitest';
import { percentile, summarize, tQuantile } from './describe';

describe('graph summaries', () => {
  it('t quantiles match published tables', () => {
    expect(tQuantile(0.975, 4)).toBeCloseTo(2.776445105, 8);
    expect(tQuantile(0.975, 9)).toBeCloseTo(2.262157163, 8);
    expect(tQuantile(0.975, 1000)).toBeCloseTo(1.962339081, 8);
  });

  it('quartiles use the (n+1)p rule like the analysis engine', () => {
    const s = [5, 5.4, 5.9, 6.1, 6.3];
    expect(percentile(s, 25)).toBeCloseTo(5.2, 12);
    expect(percentile(s, 75)).toBeCloseTo(6.2, 12);
  });

  it('CI of the mean matches the t distribution', () => {
    const r = summarize([5.2, 6.1, 4.8, 5.9, 6.4]);
    expect(r.ciLow.toPrecision(4)).toBe('4.859');
    expect(r.ciHigh.toPrecision(4)).toBe('6.501');
  });
});
