// Small, fast summaries used to draw graphs. Analyses themselves run in Python.

export function mean(x: number[]): number {
  let s = 0;
  for (const v of x) s += v;
  return s / x.length;
}

export function sd(x: number[]): number {
  if (x.length < 2) return NaN;
  const m = mean(x);
  let s = 0;
  for (const v of x) s += (v - m) * (v - m);
  return Math.sqrt(s / (x.length - 1));
}

/** Percentile by the (n+1)p rule, matching the analysis engine. */
export function percentile(sorted: number[], p: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (n === 1) return sorted[0];
  const pos = ((n + 1) * p) / 100;
  if (pos <= 1) return sorted[0];
  if (pos >= n) return sorted[n - 1];
  const lo = Math.floor(pos);
  return sorted[lo - 1] + (pos - lo) * (sorted[lo] - sorted[lo - 1]);
}

function logGamma(z: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const ci of c) ser += ci / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 300;
  const EPS = 3e-16;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta function I_x(a, b). */
export function ibeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** Student t cumulative distribution. */
export function tCdf(t: number, df: number): number {
  const x = df / (df + t * t);
  const tail = 0.5 * ibeta(x, df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}

/** Student t quantile, by bisection on the CDF (precise to ~1e-12). */
export function tQuantile(p: number, df: number): number {
  let lo = -1e3;
  let hi = 1e3;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (tCdf(mid, df) < p) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-13) break;
  }
  return (lo + hi) / 2;
}

export interface ColumnSummary {
  n: number;
  values: number[]; // sorted
  mean: number;
  sd: number;
  sem: number;
  ciLow: number;
  ciHigh: number;
  median: number;
  q1: number;
  q3: number;
  min: number;
  max: number;
  p5: number;
  p95: number;
  // Only for raw values.
  gmean?: number;
  gsdFactor?: number;
  gciLow?: number;
  gciHigh?: number;
  medCiLow?: number;
  medCiHigh?: number;
  pct?: (p: number) => number;
  /** Summary data: error bar ends typed in directly. */
  fixed?: [number, number];
}

/** Ranks (1-based) of the order statistics that bound the median with at least 95% confidence. */
export function medianCiRanks(n: number): [number, number] | null {
  if (n < 6) return null;
  // One pass, with the binomial terms in logs: exact for any n, and no underflow for large n (0.18).
  let j = 0;
  let logTerm = n * Math.log(0.5);
  let cdf = 0;
  for (let k = 1; k <= n; k++) {
    cdf += Math.exp(logTerm); // P(X <= k - 1)
    if (cdf <= 0.025) j = k;
    else break;
    logTerm += Math.log((n - (k - 1)) / k);
  }
  if (j < 1) return null;
  return [j, n - j + 1];
}

export function summarize(values: number[]): ColumnSummary {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  const m = n ? mean(s) : NaN;
  const d = sd(s);
  const sem = d / Math.sqrt(n);
  const tc = n > 1 ? tQuantile(0.975, n - 1) : NaN;
  return {
    n,
    values: s,
    mean: m,
    sd: d,
    sem,
    ciLow: m - tc * sem,
    ciHigh: m + tc * sem,
    median: percentile(s, 50),
    q1: percentile(s, 25),
    q3: percentile(s, 75),
    min: s[0],
    max: s[n - 1],
    p5: percentile(s, 5),
    p95: percentile(s, 95),
    ...geoStats(s),
    ...medCi(s),
    pct: (p: number) => percentile(s, p),
  };
}

function geoStats(s: number[]) {
  if (!s.length || s[0] <= 0) return {};
  const logs = s.map(Math.log);
  const m = mean(logs);
  const d = sd(logs);
  const n = s.length;
  const tc = n > 1 ? tQuantile(0.975, n - 1) : NaN;
  return { gmean: Math.exp(m), gsdFactor: Math.exp(d), gciLow: Math.exp(m - (tc * d) / Math.sqrt(n)), gciHigh: Math.exp(m + (tc * d) / Math.sqrt(n)) };
}

function medCi(s: number[]) {
  const r = medianCiRanks(s.length);
  return r ? { medCiLow: s[r[0] - 1], medCiHigh: s[r[1] - 1] } : {};
}

export function fromSummary(meanV: number, sdV: number, n: number, semV?: number | null, fixed?: [number, number]): ColumnSummary {
  const sem = semV != null && Number.isFinite(semV) ? semV : sdV / Math.sqrt(n);
  const tc = n > 1 ? tQuantile(0.975, n - 1) : NaN;
  return {
    n,
    values: [],
    mean: meanV,
    sd: sdV,
    sem,
    ciLow: meanV - tc * sem,
    ciHigh: meanV + tc * sem,
    median: NaN,
    q1: NaN,
    q3: NaN,
    min: NaN,
    max: NaN,
    p5: NaN,
    p95: NaN,
    ...(fixed ? { fixed } : {}),
  };
}

/** Gaussian kernel density, for violin plots. */
export function kde(values: number[], points: number[], bandwidthScale = 1): number[] {
  const n = values.length;
  if (n < 2) return points.map(() => 0);
  const s = sd(values);
  const sorted = [...values].sort((a, b) => a - b);
  const iqr = percentile(sorted, 75) - percentile(sorted, 25);
  const spread = Math.min(s, iqr / 1.34) || s || 1;
  const h = 0.9 * spread * Math.pow(n, -0.2) * bandwidthScale;
  const k = 1 / (n * h * Math.sqrt(2 * Math.PI));
  return points.map((p) => {
    let sum = 0;
    for (const v of values) {
      const z = (p - v) / h;
      sum += Math.exp(-0.5 * z * z);
    }
    return sum * k;
  });
}
