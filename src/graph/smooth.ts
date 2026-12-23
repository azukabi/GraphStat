// A smoothed trend line through a cloud of points: local linear regression (LOESS) with tricube
// weights, and a confidence band from the spread of the points around it.

export type SmoothPoint = { x: number; y: number; lo: number; hi: number };

/** A standard normal quantile, good to about 4 decimals, for the band. */
function zFor(level: number) {
  const p = (1 + level) / 2;
  // Beasley-Springer-Moro
  const a = [2.50662823884, -18.61500062529, 41.39119773534, -25.44106049637];
  const b = [-8.4735109309, 23.08336743743, -21.06224101826, 3.13082909833];
  const c = [0.337475482272615, 0.976169019091719, 0.160797971491821, 0.0276438810333863, 0.0038405729373609, 0.0003951896511919, 0.0000321767881768, 0.0000002888167364, 0.0000003960315187];
  const y = p - 0.5;
  if (Math.abs(y) < 0.42) {
    const r = y * y;
    return (y * (((a[3] * r + a[2]) * r + a[1]) * r + a[0])) / ((((b[3] * r + b[2]) * r + b[1]) * r + b[0]) * r + 1);
  }
  let r = p < 0.5 ? p : 1 - p;
  r = Math.log(-Math.log(r));
  let x = c[0];
  for (let i = 1; i < c.length; i++) x += c[i] * r ** i;
  return p < 0.5 ? -x : x;
}

/**
 * The smoothed line through (x, y) at `points` evenly spaced X values.
 * `span` is the share of the points that each local fit uses (0.2 to 1).
 */
export function loess(x: number[], y: number[], span = 0.6, points = 60, level = 0.95): SmoothPoint[] {
  const pairs = x.map((v, i) => [v, y[i]] as [number, number]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  pairs.sort((a, b) => a[0] - b[0]);
  const n = pairs.length;
  if (n < 4) return [];
  const xs = pairs.map((p) => p[0]);
  const ys = pairs.map((p) => p[1]);
  const q = Math.max(3, Math.min(n, Math.round(Math.max(0.1, Math.min(1, span)) * n)));
  const lo = xs[0];
  const hi = xs[n - 1];
  if (!(hi > lo)) return [];
  const z = zFor(level);
  const out: SmoothPoint[] = [];
  for (let k = 0; k < points; k++) {
    const x0 = lo + ((hi - lo) * k) / (points - 1);
    // The q nearest points, and the distance to the furthest of them.
    const d = xs.map((v, i) => [Math.abs(v - x0), i] as [number, number]).sort((a, b) => a[0] - b[0]);
    const near = d.slice(0, q);
    const dmax = near[near.length - 1][0] || 1e-12;
    let sw = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    let sw2 = 0;
    const used: [number, number, number][] = [];
    for (const [dist, i] of near) {
      const u = dist / dmax;
      const w = (1 - u ** 3) ** 3;
      if (!(w > 0)) continue;
      const xi = xs[i] - x0;
      sw += w;
      sw2 += w * w;
      sx += w * xi;
      sy += w * ys[i];
      sxx += w * xi * xi;
      sxy += w * xi * ys[i];
      used.push([xi, ys[i], w]);
    }
    if (used.length < 2 || sw <= 0) continue;
    const den = sw * sxx - sx * sx;
    const slope = Math.abs(den) < 1e-12 ? 0 : (sw * sxy - sx * sy) / den;
    const intercept = (sy - slope * sx) / sw;
    // The spread of the points around the local line gives the band.
    let rss = 0;
    for (const [xi, yi, w] of used) rss += w * (yi - (intercept + slope * xi)) ** 2;
    // With few effective points the residual degrees of freedom can fall to almost nothing, which
    // would blow the band up at a gap in the data; one is the floor.
    const dfe = Math.max(sw - 2, 1);
    const s2 = rss / dfe;
    const eff = sw2 > 0 ? (sw * sw) / sw2 : used.length; // effective number of points behind this fit
    const se = Math.sqrt(Math.max(s2, 0) / Math.max(eff, 1));
    out.push({ x: x0, y: intercept, lo: intercept - z * se, hi: intercept + z * se });
  }
  return out;
}
