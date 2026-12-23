// 0.28: the maths behind contour and surface plots.
//
// The data arrives as three columns (x, y and a value), which may sit on a regular grid or
// anywhere at all. Both plots want a grid, so this fills one: where the points already form a
// grid the values are used as they are, and where they do not each node is the weighted average
// of the points near it, nearer points counting for more.

export interface Field {
  xs: number[];
  ys: number[];
  /** z[row of y][column of x], null where nothing could be worked out. */
  z: (number | null)[][];
  lo: number;
  hi: number;
  /** True when the points were already a regular grid, so nothing was filled in. */
  exact: boolean;
}

export interface Point {
  x: number;
  y: number;
  z: number;
}

function unique(vals: number[], tol: number): number[] {
  const out: number[] = [];
  for (const v of [...vals].sort((a, b) => a - b)) if (!out.length || Math.abs(v - out[out.length - 1]) > tol) out.push(v);
  return out;
}

/** A grid of values from scattered points. */
export function fieldFrom(points: Point[], steps = 40, power = 2): Field | null {
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
  if (pts.length < 4) return null;
  const xr = [Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x))];
  const yr = [Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y))];
  if (!(xr[1] > xr[0]) || !(yr[1] > yr[0])) return null;
  const ux = unique(pts.map((p) => p.x), (xr[1] - xr[0]) * 1e-6);
  const uy = unique(pts.map((p) => p.y), (yr[1] - yr[0]) * 1e-6);
  // Already a grid: one point for each pair, give or take repeats.
  if (ux.length >= 3 && uy.length >= 3 && ux.length * uy.length <= pts.length * 1.0001 + 0.5 && ux.length * uy.length >= pts.length * 0.5) {
    const z: (number | null)[][] = uy.map(() => ux.map(() => null));
    const n: number[][] = uy.map(() => ux.map(() => 0));
    const near = (arr: number[], v: number) => {
      let k = 0;
      for (let i = 1; i < arr.length; i++) if (Math.abs(arr[i] - v) < Math.abs(arr[k] - v)) k = i;
      return k;
    };
    for (const p of pts) {
      const i = near(uy, p.y);
      const j = near(ux, p.x);
      z[i][j] = (z[i][j] ?? 0) + p.z;
      n[i][j]++;
    }
    for (let i = 0; i < uy.length; i++) for (let j = 0; j < ux.length; j++) if (n[i][j]) z[i][j] = (z[i][j] as number) / n[i][j];
    const all = z.flat().filter((v): v is number => v !== null);
    if (all.length >= 4) return { xs: ux, ys: uy, z, lo: Math.min(...all), hi: Math.max(...all), exact: true };
  }
  // Scattered: fill a grid, each node the weighted average of the points around it.
  const m = Math.max(8, Math.min(120, Math.round(steps)));
  const xs = Array.from({ length: m }, (_, j) => xr[0] + ((xr[1] - xr[0]) * j) / (m - 1));
  const ys = Array.from({ length: m }, (_, i) => yr[0] + ((yr[1] - yr[0]) * i) / (m - 1));
  const sx = xr[1] - xr[0];
  const sy = yr[1] - yr[0];
  const z = ys.map((yv) =>
    xs.map((xv) => {
      let num = 0;
      let den = 0;
      for (const p of pts) {
        const dx = (p.x - xv) / sx;
        const dy = (p.y - yv) / sy;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1e-12) return p.z;
        const w = 1 / Math.pow(d2, power / 2);
        num += w * p.z;
        den += w;
      }
      return den ? num / den : null;
    }),
  );
  const all = z.flat().filter((v): v is number => v !== null);
  return { xs, ys, z, lo: Math.min(...all), hi: Math.max(...all), exact: false };
}

/** Round levels between lo and hi: the lines the contour plot draws. */
export function levelsFor(lo: number, hi: number, want = 8): number[] {
  if (!(hi > lo)) return [];
  const raw = (hi - lo) / Math.max(2, want);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => (hi - lo) / s <= want * 1.4) ?? mag * 10;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v < hi; v += step) if (v > lo) out.push(Number(v.toPrecision(12)));
  return out;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Where one level crosses the grid: marching squares, cell by cell. */
export function contourSegments(f: Field, level: number): Segment[] {
  const segs: Segment[] = [];
  const at = (i: number, j: number) => f.z[i]?.[j];
  for (let i = 0; i + 1 < f.ys.length; i++) {
    for (let j = 0; j + 1 < f.xs.length; j++) {
      const v = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)];
      if (v.some((x) => x === null || x === undefined)) continue;
      const corners: [number, number][] = [
        [f.xs[j], f.ys[i]],
        [f.xs[j + 1], f.ys[i]],
        [f.xs[j + 1], f.ys[i + 1]],
        [f.xs[j], f.ys[i + 1]],
      ];
      const cut: [number, number][] = [];
      for (let k = 0; k < 4; k++) {
        const a = v[k] as number;
        const b = v[(k + 1) % 4] as number;
        if ((a < level && b >= level) || (b < level && a >= level)) {
          const t = (level - a) / (b - a);
          const [ax, ay] = corners[k];
          const [bx, by] = corners[(k + 1) % 4];
          cut.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
        }
      }
      if (cut.length === 2) segs.push({ x1: cut[0][0], y1: cut[0][1], x2: cut[1][0], y2: cut[1][1] });
      else if (cut.length === 4) {
        segs.push({ x1: cut[0][0], y1: cut[0][1], x2: cut[1][0], y2: cut[1][1] });
        segs.push({ x1: cut[2][0], y1: cut[2][1], x2: cut[3][0], y2: cut[3][1] });
      }
    }
  }
  return segs;
}

/** A point of the surface, turned and tilted onto the page. */
export function project(x: number, y: number, z: number, rotate: number, tilt: number): { px: number; py: number; depth: number } {
  const a = (rotate * Math.PI) / 180;
  const t = (tilt * Math.PI) / 180;
  const rx = x * Math.cos(a) - y * Math.sin(a);
  const ry = x * Math.sin(a) + y * Math.cos(a);
  return { px: rx, py: ry * Math.sin(t) - z * Math.cos(t), depth: ry * Math.cos(t) + z * Math.sin(t) };
}

export interface Quad {
  pts: { px: number; py: number }[];
  z: number;
  depth: number;
  /** How much light the facet catches, 0 to 1, from its slope. */
  shade: number;
}

/** The facets of a surface, furthest first so the nearer ones are drawn over them. */
export function surfaceQuads(f: Field, rotate: number, tilt: number, zExaggerate = 1): Quad[] {
  const xr = f.xs[f.xs.length - 1] - f.xs[0] || 1;
  const yr = f.ys[f.ys.length - 1] - f.ys[0] || 1;
  const zr = f.hi - f.lo || 1;
  const nx = (v: number) => (v - f.xs[0]) / xr - 0.5;
  const ny = (v: number) => (v - f.ys[0]) / yr - 0.5;
  const nz = (v: number) => ((v - f.lo) / zr - 0.5) * zExaggerate;
  const out: Quad[] = [];
  for (let i = 0; i + 1 < f.ys.length; i++) {
    for (let j = 0; j + 1 < f.xs.length; j++) {
      const vs = [f.z[i][j], f.z[i][j + 1], f.z[i + 1][j + 1], f.z[i + 1][j]];
      if (vs.some((v) => v === null || v === undefined)) continue;
      const xyz: [number, number, number][] = [
        [f.xs[j], f.ys[i], vs[0] as number],
        [f.xs[j + 1], f.ys[i], vs[1] as number],
        [f.xs[j + 1], f.ys[i + 1], vs[2] as number],
        [f.xs[j], f.ys[i + 1], vs[3] as number],
      ];
      const pr = xyz.map(([x, y, z]) => project(nx(x), ny(y), nz(z), rotate, tilt));
      const mean = (vs as number[]).reduce((a, b) => a + b, 0) / 4;
      // Steeper facets catch less light, which is what makes the shape readable.
      const dzdx = ((vs[1] as number) - (vs[0] as number) + ((vs[2] as number) - (vs[3] as number))) / 2 / zr;
      const dzdy = ((vs[3] as number) - (vs[0] as number) + ((vs[2] as number) - (vs[1] as number))) / 2 / zr;
      const slope = Math.sqrt(dzdx * dzdx + dzdy * dzdy) * Math.max(f.xs.length, f.ys.length) * 0.1;
      out.push({
        pts: pr.map(({ px, py }) => ({ px, py })),
        z: mean,
        depth: pr.reduce((a, p) => a + p.depth, 0) / 4,
        shade: 1 / (1 + slope),
      });
    }
  }
  out.sort((a, b) => a.depth - b.depth);
  return out;
}

/** Running totals for a stacked area graph: each series sits on the one before it. */
export function stackSeries(series: (number | null)[][]): { lo: number[]; hi: number[] }[] {
  const n = Math.max(0, ...series.map((s) => s.length));
  const base = Array.from({ length: n }, () => 0);
  return series.map((s) => {
    const lo = base.slice();
    const hi = base.map((b, i) => b + (s[i] ?? 0));
    for (let i = 0; i < n; i++) base[i] = hi[i];
    return { lo, hi };
  });
}
