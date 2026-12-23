import { describe, expect, it } from 'vitest';
import { loess } from './smooth';

function sample(n: number, f: (x: number) => number, noise = 0) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 2;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < n; i++) {
    const xv = (i / (n - 1)) * 10;
    x.push(xv);
    y.push(f(xv) + noise * rnd());
  }
  return { x, y };
}

describe('loess', () => {
  it('follows a straight line', () => {
    const { x, y } = sample(60, (v) => 3 * v + 2);
    const s = loess(x, y, 0.5);
    expect(s.length).toBe(60);
    for (const p of s) expect(Math.abs(p.y - (3 * p.x + 2))).toBeLessThan(0.05);
  });

  it('follows a curve that a straight line would miss', () => {
    const { x, y } = sample(80, (v) => Math.sin(v / 2) * 5, 0.2);
    const s = loess(x, y, 0.35);
    for (const p of s) expect(Math.abs(p.y - Math.sin(p.x / 2) * 5)).toBeLessThan(1.2);
  });

  it('gives a band that holds the line and widens with noise', () => {
    const quiet = sample(80, (v) => v, 0.1);
    const loud = sample(80, (v) => v, 3);
    const a = loess(quiet.x, quiet.y, 0.5);
    const b = loess(loud.x, loud.y, 0.5);
    for (const p of a) expect(p.lo).toBeLessThanOrEqual(p.hi);
    const width = (s: ReturnType<typeof loess>) => s.reduce((t, p) => t + (p.hi - p.lo), 0) / s.length;
    expect(width(b)).toBeGreaterThan(width(a) * 3);
  });

  it('returns nothing for too few points', () => {
    expect(loess([1, 2, 3], [1, 2, 3])).toEqual([]);
  });

  it('ignores blanks and does not mind unsorted input', () => {
    const { x, y } = sample(40, (v) => 2 * v);
    const mixed = x.map((v, i) => [v, y[i]] as [number, number]).reverse();
    const s = loess([...mixed.map((p) => p[0]), NaN], [...mixed.map((p) => p[1]), 5], 0.6);
    expect(s.length).toBe(60);
    expect(Math.abs(s[30].y - 2 * s[30].x)).toBeLessThan(0.2);
  });
});

describe('loess band at a gap in the data', () => {
  it('does not spike where the points thin out', () => {
    const x = [0, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
    const y = x.map((v) => 50 * Math.exp(-v / 6));
    const s = loess(x, y, 0.6);
    const widths = s.map((p) => p.hi - p.lo).sort((a, b) => a - b);
    const median = widths[Math.floor(widths.length / 2)];
    expect(widths[widths.length - 1]).toBeLessThan(Math.max(median * 6, 1));
  });
});
