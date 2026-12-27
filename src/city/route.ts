/** The way by the streets, for the satnav. Crossroads are block corners; a stretch of
 * street exists when a block stands on either side of it. */

import { cellIndex, PITCH_X, PITCH_Z, type City, type Lot } from './plan.ts';

export type Point = { x: number; z: number };

const corner = (i: number, j: number): Point => ({ x: (i - 0.5) * PITCH_X, z: (j - 0.5) * PITCH_Z });

/** Crossroads reachable from crossroads (i, j) along one block side. */
export function neighbours(city: City, i: number, j: number): [number, number][] {
  const at = (a: number, b: number): boolean => city.cellAt(a, b) !== undefined;
  const out: [number, number][] = [];
  if (at(i, j) || at(i, j - 1)) out.push([i + 1, j]);
  if (at(i - 1, j) || at(i - 1, j - 1)) out.push([i - 1, j]);
  if (at(i, j) || at(i - 1, j)) out.push([i, j + 1]);
  if (at(i, j - 1) || at(i - 1, j - 1)) out.push([i, j - 1]);
  return out;
}

const length = (a: Point, b: Point): number => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);

/** Shortest way from a point to a lot's door, as the corners to turn at. */
export function routeTo(city: City, from: Point, lot: Lot): Point[] {
  const cell = city.cells[lot.cell];
  const goal: Point = { x: lot.x, z: cell.z + (lot.face * PITCH_Z) / 2 };
  const row = lot.face < 0 ? cell.j : cell.j + 1;
  const ends = new Map([[`${cell.i},${row}`, 0], [`${cell.i + 1},${row}`, 0]]);

  type Node = { i: number; j: number; cost: number; back: Node | null };
  const [ci, cj] = cellIndex(from.x, from.z);
  const best = new Map<string, number>();
  const open: Node[] = [];
  const push = (n: Node): void => {
    const key = `${n.i},${n.j}`;
    if ((best.get(key) ?? Infinity) <= n.cost) return;
    best.set(key, n.cost);
    open.push(n);
  };
  // From a block, step out to the nearest of its streets; that street leads to its two ends.
  const block = city.cellAt(ci, cj);
  let kerb: Point | null = null;
  if (block) {
    const dx = from.x - block.x, dz = from.z - block.z, a = dx < 0 ? ci : ci + 1, b = dz < 0 ? cj : cj + 1;
    const across = PITCH_X / 2 - Math.abs(dx) < PITCH_Z / 2 - Math.abs(dz);
    kerb = across ? { x: corner(a, b).x, z: from.z } : { x: from.x, z: corner(a, b).z };
    if (kerb.z === goal.z && ci === cell.i) return [from, kerb, goal];
    for (const [i, j] of across ? [[a, cj], [a, cj + 1]] : [[ci, b], [ci + 1, b]])
      push({ i, j, cost: length(from, corner(i, j)), back: null });
  }
  // Off the grid (volcano, beach), the four corners around may lead nowhere: widen until a street answers.
  for (let reach = 0; reach < 40 && open.length === 0; reach++)
    for (let i = ci - reach; i <= ci + 1 + reach; i++) for (let j = cj - reach; j <= cj + 1 + reach; j++)
      if (neighbours(city, i, j).length) push({ i, j, cost: length(from, corner(i, j)), back: null });

  const guess = (n: Node): number => n.cost + length(corner(n.i, n.j), goal);
  while (open.length) {
    let at = 0;
    for (let k = 1; k < open.length; k++) if (guess(open[k]) < guess(open[at])) at = k;
    const node = open.splice(at, 1)[0];
    if (ends.has(`${node.i},${node.j}`)) {
      const path: Point[] = [goal];
      for (let n: Node | null = node; n; n = n.back) path.push(corner(n.i, n.j));
      return tidy([from, ...(kerb ? [kerb] : []), ...path.reverse()]);
    }
    if (node.cost > best.get(`${node.i},${node.j}`)!) continue;
    for (const [i, j] of neighbours(city, node.i, node.j))
      push({ i, j, cost: node.cost + length(corner(node.i, node.j), corner(i, j)), back: node });
  }
  return [from, goal];
}

/** Drops the corners passed straight through. */
const tidy = (p: Point[]): Point[] =>
  p.filter((q, k) => k === 0 || k === p.length - 1
    || !((p[k - 1].x === q.x && q.x === p[k + 1].x) || (p[k - 1].z === q.z && q.z === p[k + 1].z)));

export const distanceAlong = (path: readonly Point[]): number =>
  path.slice(1).reduce((sum, p, k) => sum + Math.hypot(p.x - path[k].x, p.z - path[k].z), 0);
