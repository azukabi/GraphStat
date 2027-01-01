// Hierarchical clustering for heat maps (0.24): average linkage (UPGMA) on Euclidean distances,
// with blank cells left out of each distance. Returns the leaf order and the tree for drawing.

export interface Merge {
  a: number; // node ids: leaves are 0..n-1, merges n, n+1, ...
  b: number;
  height: number;
}

export function distances(M: number[][]): number[][] {
  const n = M.length;
  const D = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      let s = 0;
      let k = 0;
      const a = M[i];
      const b = M[j];
      for (let c = 0; c < a.length; c++)
        if (Number.isFinite(a[c]) && Number.isFinite(b[c])) {
          s += (a[c] - b[c]) ** 2;
          k++;
        }
      // Scaled up for the cells left out, so rows with gaps are not made to look closer.
      const d = k ? Math.sqrt((s * a.length) / k) : 0;
      D[i][j] = D[j][i] = d;
    }
  return D;
}

export function hclust(M: number[][]): { order: number[]; merges: Merge[] } {
  const n = M.length;
  if (n < 2) return { order: n ? [0] : [], merges: [] };
  const D = distances(M);
  // Active clusters: id -> members.
  const members = new Map<number, number[]>();
  for (let i = 0; i < n; i++) members.set(i, [i]);
  const dist = new Map<string, number>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) dist.set(key(i, j), D[i][j]);
  const merges: Merge[] = [];
  let next = n;
  while (members.size > 1) {
    let best = Infinity;
    let ba = -1;
    let bb = -1;
    const ids = [...members.keys()];
    for (let x = 0; x < ids.length; x++)
      for (let y = x + 1; y < ids.length; y++) {
        const d = dist.get(key(ids[x], ids[y]))!;
        if (d < best) {
          best = d;
          ba = ids[x];
          bb = ids[y];
        }
      }
    const ma = members.get(ba)!;
    const mb = members.get(bb)!;
    members.delete(ba);
    members.delete(bb);
    for (const [id, mc] of members) {
      // Average linkage: the mean of all distances between the members.
      const d = (dist.get(key(ba, id))! * ma.length + dist.get(key(bb, id))! * mb.length) / (ma.length + mb.length);
      dist.set(key(next, id), d);
      void mc;
    }
    members.set(next, [...ma, ...mb]);
    merges.push({ a: ba, b: bb, height: best });
    next++;
  }
  // Leaf order: walk the tree, left branch first.
  const order: number[] = [];
  const walk = (id: number) => {
    if (id < n) order.push(id);
    else {
      const m = merges[id - n];
      walk(m.a);
      walk(m.b);
    }
  };
  walk(next - 1);
  return { order, merges };
}

/** Line segments of a dendrogram: leaf positions along one axis, heights along the other (0 = leaves). */
export function dendroSegments(tree: { order: number[]; merges: Merge[] }, leafPos: (k: number) => number): { pos: number[]; h: number[] }[] {
  const n = tree.order.length;
  const where = new Map<number, number>();
  tree.order.forEach((leaf, k) => where.set(leaf, leafPos(k)));
  const posOf = new Map<number, number>();
  const hOf = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    posOf.set(i, where.get(i)!);
    hOf.set(i, 0);
  }
  const segs: { pos: number[]; h: number[] }[] = [];
  tree.merges.forEach((m, k) => {
    const id = n + k;
    const pa = posOf.get(m.a)!;
    const pb = posOf.get(m.b)!;
    segs.push({ pos: [pa, pa, pb, pb], h: [hOf.get(m.a)!, m.height, m.height, hOf.get(m.b)!] });
    posOf.set(id, (pa + pb) / 2);
    hOf.set(id, m.height);
  });
  return segs;
}
