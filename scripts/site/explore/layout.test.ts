import { expect, test } from 'bun:test';
import { spread, toGrid } from './layout.ts';

const kind = (n: number) => n % 3;
const vectors = Array.from({ length: 60 }, (_, n) => new Map([[`kind${kind(n)}`, 5], [`own${n}`, 1], [`some${n % 7}`, 1]]));

test('every recipe gets a cell of its own, the same one each time', () => {
  const cells = toGrid(spread(vectors), 8, 8);
  expect(new Set(cells.map(String)).size).toBe(60);
  for (const [x, y] of cells) expect(x >= 0 && x < 8 && y >= 0 && y < 8).toBe(true);
  expect(toGrid(spread(vectors), 8, 8)).toEqual(cells);
});

test('neighbors are mostly of the same kind', () => {
  const cells = toGrid(spread(vectors), 8, 8);
  let [same, all] = [0, 0];
  cells.forEach((a, i) => cells.forEach((b, j) => { if (i !== j && Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1) { all++; if (kind(i) === kind(j)) same++; } }));
  expect(same / all).toBeGreaterThan(0.65);
});
