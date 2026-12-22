import { describe, expect, it } from 'vitest';
import { kaplanMeier } from './kaplan';

describe('Kaplan-Meier', () => {
  it('matches the product-limit steps of a small example', () => {
    // Invented data: nine subjects, three censored.
    const km = kaplanMeier([[4, 1], [11, 1], [20, 0], [25, 1], [33, 1], [41, 1], [57, 1], [70, 0], [88, 0]]);
    const at = (t: number) => km.find((s) => s.t === t)!.S;
    expect(at(4)).toBeCloseTo(8 / 9, 10);
    expect(at(11)).toBeCloseTo(7 / 9, 10);
    expect(at(20)).toBeCloseTo(7 / 9, 10);
    expect(at(25)).toBeCloseTo((7 / 9) * (5 / 6), 10);
    expect(at(41)).toBeLessThan(0.5);
    expect(at(33)).toBeGreaterThan(0.5);
    expect(km.find((s) => s.t === 20)!.censored).toBe(1);
  });
});
