/** Places recipes on a grid so that similar ones are neighbors. */

/** t-SNE on cosine distances. Starts from a fixed spiral, so the same collection gives the same map. */
export function spread(vectors: Array<Map<string, number>>): Array<[number, number]> {
  const n = vectors.length;
  const size = vectors.map(v => Math.hypot(...v.values()) || 1);
  const far = vectors.map((a, i) => vectors.map((b, j) => {
    let dot = 0;
    for (const [k, x] of a) dot += x * (b.get(k) ?? 0);
    return i === j ? 0 : 1 - dot / (size[i]! * size[j]!);
  }));
  // How near each one counts others, tuned so that it has about a dozen neighbors.
  const near = far.map((row, i) => {
    let [low, high] = [1e-3, 1e4];
    let p: number[] = [];
    for (let t = 0; t < 40; t++) {
      const sharp = Math.sqrt(low * high);
      p = row.map((d, j) => (i === j ? 0 : Math.exp(-sharp * d * d)));
      const sum = p.reduce((a, b) => a + b, 0) || 1e-12;
      p = p.map(x => x / sum);
      const entropy = -p.reduce((a, x) => a + (x > 0 ? x * Math.log2(x) : 0), 0);
      if (entropy > Math.log2(12)) low = sharp; else high = sharp;
    }
    return p;
  });
  const P = near.map((row, i) => row.map((x, j) => Math.max((x + near[j]![i]!) / (2 * n), 1e-12)));
  const at = vectors.map((_, i): [number, number] => [Math.sqrt(i) * Math.cos(i * 2.4) * 1e-2, Math.sqrt(i) * Math.sin(i * 2.4) * 1e-2]);
  const speed = at.map((): [number, number] => [0, 0]);
  for (let round = 0; round < 700; round++) {
    const pull = round < 150 ? 6 : 1;
    const q = at.map(a => at.map(b => 1 / (1 + (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2)));
    let total = -n;
    for (const row of q) for (const x of row) total += x;
    for (let i = 0; i < n; i++) {
      let [x, y] = [0, 0];
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const w = q[i]![j]!;
        const force = 4 * (pull * P[i]![j]! - w / total) * w;
        x += force * (at[i]![0] - at[j]![0]);
        y += force * (at[i]![1] - at[j]![1]);
      }
      const keep = round < 150 ? 0.5 : 0.8;
      speed[i] = [keep * speed[i]![0] - 60 * x, keep * speed[i]![1] - 60 * y];
    }
    for (let i = 0; i < n; i++) at[i] = [at[i]![0] + speed[i]![0], at[i]![1] + speed[i]![1]];
  }
  return at;
}

/** Gives every point its own cell, moving all of them as little as possible in total (the Hungarian method). */
export function toGrid(points: Array<[number, number]>, columns: number, rows: number): Array<[number, number]> {
  // By rank along each axis, so crowded places open up and empty ones close.
  const rank = (axis: 0 | 1, cells: number) => {
    const order = points.map((p, i) => [p[axis], i] as const).sort((a, b) => a[0] - b[0]);
    const out: number[] = [];
    order.forEach(([value, i], k) => {
      const even = k / (points.length - 1);
      const plain = (value - order[0]![0]) / (order.at(-1)![0] - order[0]![0] || 1);
      out[i] = (0.6 * even + 0.4 * plain) * (cells - 1);
    });
    return out;
  };
  const [x, y] = [rank(0, columns), rank(1, rows)];
  const cells = Array.from({ length: columns * rows }, (_, k): [number, number] => [k % columns, Math.floor(k / columns)]);
  const [n, m] = [points.length, cells.length];
  const cost = (i: number, j: number) => (x[i]! - cells[j]![0]) ** 2 + (y[i]! - cells[j]![1]) ** 2;
  const u = new Float64Array(n + 1);
  const v = new Float64Array(m + 1);
  const owner = new Int32Array(m + 1);
  const way = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    owner[0] = i;
    let j0 = 0;
    const least = new Float64Array(m + 1).fill(Infinity);
    const used = new Uint8Array(m + 1);
    do {
      used[j0] = 1;
      const i0 = owner[j0]!;
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const c = cost(i0 - 1, j - 1) - u[i0]! - v[j]!;
        if (c < least[j]!) { least[j] = c; way[j] = j0; }
        if (least[j]! < delta) { delta = least[j]!; j1 = j; }
      }
      for (let j = 0; j <= m; j++) if (used[j]) { u[owner[j]!]! += delta; v[j]! -= delta; } else least[j]! -= delta;
      j0 = j1;
    } while (owner[j0] !== 0);
    do { const j1 = way[j0]!; owner[j0] = owner[j1]!; j0 = j1; } while (j0);
  }
  const out: Array<[number, number]> = [];
  for (let j = 1; j <= m; j++) if (owner[j]) out[owner[j]! - 1] = cells[j - 1]!;
  return out;
}
