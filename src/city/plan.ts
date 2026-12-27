/** The city plan: a pure function of the catalogue. Districts are categories, streets
 * are subcategories, lots are processes. Blocks lie on a regular grid, in a ring
 * around the volcano, so that finding what stands at a point is arithmetic. */

import { emblemOf, isObsolete, THEMES, themeOf, type Emblem, type Theme } from './themes.ts';

export interface Entry {
  processId: string;
  activityName: string;
  productName: string;
  location: string;
  productAmount: number;
  unit: string;
  classification: Record<string, string>;
}

export interface District { name: string; theme: Theme; count: number; x: number; z: number; cells: number[]; obsolete: boolean }
export interface Street { name: string; district: number }
export interface Cell { i: number; j: number; x: number; z: number; district: number; lots: (Lot | null)[] }
export interface Lot {
  process: number; x: number; z: number;
  /** Which way the door looks: -1 north (towards -z), +1 south. */
  face: 1 | -1;
  width: number; depth: number;
  district: number; street: number; cell: number;
  emblem: Emblem; obsolete: boolean;
  /** Steady random number in [0, 1), the lot's own. */
  seed: number;
}
export interface City {
  cells: Cell[]; lots: Lot[]; districts: District[]; streets: Street[];
  /** Radius of the volcano's foot, and of the built-up area. */
  volcano: number; radius: number;
  cellAt(i: number, j: number): Cell | undefined;
}

export const LOT = 22;
export const PER_ROW = 5;
/** From one street's middle to the next. */
export const PITCH_X = 132;
export const PITCH_Z = 68;
export const ROAD = 14;
export const SIDEWALK = 4;

/** Generalised Hilbert curve over any rectangle (Jakub Cerveny): neighbours in the list stay neighbours in town. */
export function* gilbert(w: number, h: number): Generator<[number, number]> {
  yield* w >= h ? curve(0, 0, w, 0, 0, h) : curve(0, 0, 0, h, w, 0);
}
function* curve(x: number, y: number, ax: number, ay: number, bx: number, by: number): Generator<[number, number]> {
  const w = Math.abs(ax + ay), h = Math.abs(bx + by);
  const dax = Math.sign(ax), day = Math.sign(ay), dbx = Math.sign(bx), dby = Math.sign(by);
  if (h === 1) { for (let k = 0; k < w; k++) yield [x + k * dax, y + k * day]; return; }
  if (w === 1) { for (let k = 0; k < h; k++) yield [x + k * dbx, y + k * dby]; return; }
  let ax2 = Math.floor(ax / 2), ay2 = Math.floor(ay / 2), bx2 = Math.floor(bx / 2), by2 = Math.floor(by / 2);
  if (2 * w > 3 * h) {
    if (Math.abs(ax2 + ay2) % 2 && w > 2) { ax2 += dax; ay2 += day; }
    yield* curve(x, y, ax2, ay2, bx, by);
    yield* curve(x + ax2, y + ay2, ax - ax2, ay - ay2, bx, by);
  } else {
    if (Math.abs(bx2 + by2) % 2 && h > 2) { bx2 += dbx; by2 += dby; }
    yield* curve(x, y, bx2, by2, ax2, ay2);
    yield* curve(x + bx2, y + by2, ax, ay, bx - bx2, by - by2);
    yield* curve(x + (ax - dax) + (bx2 - dbx), y + (ay - day) + (by2 - dby), -bx2, -by2, -(ax - ax2), -(ay - ay2));
  }
}

/** FNV-1a then a final mix: the same id always gets the same building. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
}

const NONE = '?';
/** "4711:Retail sale" and "17100: Electrical energy" read better without their code. */
const label = (value: string): string => value.replace(/^[0-9]+[a-z]?\s*:\s*/, '').trim() || NONE;

const steps = (value: string | undefined): string[] => (value ?? '').split(/[\\/]/).map((s) => s.trim()).filter(Boolean);
/** How many districts of equal size would make a city as varied. Six of which one holds nearly everything count for one or two. */
function variety(counts: Iterable<number>): number {
  let all = 0, squares = 0;
  for (const n of counts) { all += n; squares += n * n; }
  return all && (all * all) / squares;
}
const VARIED = 8, DEEPEST = 6;

/** Where a process lives: its district, then its street. Databases do not share one way to classify:
 * among the systems that cover about as much, and the depths of their paths, the plan takes the one
 * with fewest districts that still makes a varied city. */
export function addresses(entries: readonly Entry[]): { district: string; street: string; path: string }[] {
  const covered = new Map<string, number>();
  for (const e of entries) for (const system of Object.keys(e.classification)) covered.set(system, (covered.get(system) ?? 0) + 1);
  const most = Math.max(...covered.values());
  const cuts = [...covered].filter(([, n]) => n >= entries.length / 2 && n > 0.9 * most).flatMap(([system]) => {
    const paths = entries.map((e) => steps(e.classification[system]).map((s) => s.toLowerCase()));
    return Array.from({ length: DEEPEST }, (_, k) => {
      const tally = new Map<string, number>();
      for (const p of paths) { const key = p.slice(0, k + 1).join('/'); tally.set(key, (tally.get(key) ?? 0) + 1); }
      return { system, depth: k + 1, size: tally.size, variety: variety(tally.values()) };
    });
  }).filter((c) => c.size > 1).sort((a, b) => a.size - b.size || a.depth - b.depth || a.system.localeCompare(b.system));
  const main = cuts.find((c) => c.variety >= VARIED) ?? cuts.sort((a, b) => b.variety - a.variety)[0];
  if (!main) return entries.map((e) => ({ district: NONE, street: e.location || NONE, path: '' }));
  const others = [...covered].filter(([system, n]) => system !== main.system && n >= entries.length / 2).sort(([, a], [, b]) => b - a).map(([system]) => system);
  const sub = others.find((name) => /^sub/i.test(name)) ?? others[0];

  // Two spellings that differ by case only are one district: the first one met names it.
  const spelled = new Map<string, string>(), names = new Set<string>();
  return entries.map((e) => {
    const all = steps(e.classification[main.system]), own = all.slice(0, main.depth), path = own.join(' / ').toLowerCase();
    if (!spelled.has(path)) {
      // As few steps as tell it from the districts already named.
      const longer = own.map((_, k) => own.slice(-k - 1).map(label).join(' / '));
      const name = longer.find((n) => !names.has(n)) ?? longer.at(-1) ?? NONE;
      names.add(name);
      spelled.set(path, name);
    }
    const rest = all.slice(main.depth).join(' / ');
    return { district: spelled.get(path)!, street: rest || label(sub === undefined ? '' : steps(e.classification[sub]).join(' / ')), path };
  });
}

const PER_CELL = 2 * PER_ROW;

export function planCity(entries: readonly Entry[]): City {
  const where = addresses(entries);
  // By path, not by name: "food / others" and "energy / others" are two districts.
  const byDistrict = new Map<string, { name: string; streets: Map<string, number[]> }>();
  where.forEach(({ district, street, path }, k) => {
    const { streets } = byDistrict.get(path) ?? byDistrict.set(path, { name: district, streets: new Map() }).get(path)!;
    const list = streets.get(street);
    if (list) list.push(k);
    else streets.set(street, [k]);
  });

  const ordered = [...byDistrict].map(([path, { name, streets }]) => ({
    name, streets, theme: themeOf(name, path, [...streets.keys()].join(' ')), obsolete: isObsolete(path),
    count: [...streets.values()].reduce((n, l) => n + l.length, 0),
  })).sort((a, b) => Number(a.obsolete) - Number(b.obsolete) || THEMES.indexOf(a.theme) - THEMES.indexOf(b.theme)
    || b.count - a.count || a.name.localeCompare(b.name));

  // Lots first, as a list of blocks: a street starts a new row, a district a new block.
  const districts: District[] = [], streets: Street[] = [];
  const blocks: { district: number; slots: ({ process: number; street: number } | null)[] }[] = [];
  for (const d of ordered) {
    const district = districts.length;
    districts.push({ name: d.name, theme: d.theme, count: d.count, x: 0, z: 0, cells: [], obsolete: d.obsolete });
    const slots: ({ process: number; street: number } | null)[] = [];
    for (const [name, list] of [...d.streets].sort(([a], [b]) => a.localeCompare(b))) {
      while (slots.length % PER_ROW) slots.push(null);
      const street = streets.push({ name, district }) - 1;
      for (const process of list.sort((a, b) => entries[a].productName.localeCompare(entries[b].productName))) slots.push({ process, street });
    }
    for (let k = 0; k < slots.length; k += PER_CELL) blocks.push({ district, slots: slots.slice(k, k + PER_CELL) });
  }

  const area = blocks.length * PITCH_X * PITCH_Z;
  const volcano = Math.min(620, Math.max(170, 0.42 * Math.sqrt(area / Math.PI)));
  const taken = ring(blocks.length, volcano + 90);

  const cells: Cell[] = [], lots: Lot[] = [];
  const grid = new Map<string, Cell>();
  blocks.forEach((block, c) => {
    const [i, j] = taken[c];
    const cell: Cell = { i, j, x: i * PITCH_X, z: j * PITCH_Z, district: block.district, lots: new Array(PER_CELL).fill(null) };
    cells.push(cell);
    grid.set(`${i},${j}`, cell);
    districts[block.district].cells.push(c);
    block.slots.forEach((slot, k) => {
      if (!slot) return;
      const e = entries[slot.process];
      const face = k < PER_ROW ? -1 : 1;
      const seed = hash(e.processId), other = hash(e.processId + '#');
      const street = streets[slot.street].name, d = districts[block.district];
      const lot: Lot = {
        process: slot.process, face, district: block.district, street: slot.street, cell: c, seed,
        x: cell.x + ((k % PER_ROW) - (PER_ROW - 1) / 2) * LOT, z: cell.z + face * (LOT / 2 + 0.5),
        width: 14.5 + 4.5 * seed, depth: 14 + 4 * other,
        emblem: emblemOf(`${e.productName} ${e.activityName}`, `${street} ${d.name}`, d.theme),
        obsolete: d.obsolete || isObsolete(e.productName) || isObsolete(e.activityName) || isObsolete(street),
      };
      cell.lots[k] = lot;
      lots.push(lot);
    });
  });
  for (const d of districts) {
    d.x = d.cells.reduce((s, c) => s + cells[c].x, 0) / d.cells.length;
    d.z = d.cells.reduce((s, c) => s + cells[c].z, 0) / d.cells.length;
  }
  const radius = Math.max(volcano + 200, ...cells.map((c) => Math.hypot(c.x, c.z))) + PITCH_X * 0.6;
  return { cells, lots, districts, streets, volcano, radius, cellAt: (i, j) => grid.get(`${i},${j}`) };
}

/** The n blocks nearest the volcano but clear of it, in an order that keeps districts in one piece. */
function ring(n: number, clear: number): [number, number][] {
  const reach = Math.ceil(Math.sqrt((n * PITCH_X * PITCH_Z) / Math.PI + clear * clear) / PITCH_Z) + 3;
  const all: { i: number; j: number; r: number }[] = [];
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
    const r = Math.hypot(i * PITCH_X, j * PITCH_Z);
    if (r >= clear) all.push({ i, j, r });
  }
  const near = all.sort((a, b) => a.r - b.r || a.i - b.i || a.j - b.j).slice(0, n);
  const kept = new Set(near.map(({ i, j }) => `${i},${j}`));
  // One step of the curve is two stacked blocks: about a square on the ground.
  const wide = 2 * reach + 2, out: [number, number][] = [];
  for (const [u, v] of gilbert(wide, wide)) for (const j of [2 * v - wide, 2 * v + 1 - wide]) {
    const i = u - reach;
    if (kept.has(`${i},${j}`)) out.push([i, j]);
  }
  return out;
}

export const cellIndex = (x: number, z: number): [number, number] => [Math.round(x / PITCH_X), Math.round(z / PITCH_Z)];

/** The lot whose ground holds this point, built or not. */
export function lotAt(city: City, x: number, z: number): Lot | null {
  const cell = city.cellAt(...cellIndex(x, z));
  if (!cell) return null;
  const col = Math.floor((x - cell.x) / LOT + PER_ROW / 2);
  const row = z < cell.z ? 0 : 1;
  if (col < 0 || col >= PER_ROW || Math.abs(z - cell.z) > LOT + 1) return null;
  return cell.lots[row * PER_ROW + col];
}

export const insideWalls = (lot: Lot, x: number, z: number, margin = 0): boolean =>
  Math.abs(x - lot.x) < lot.width / 2 + margin && Math.abs(z - lot.z) < lot.depth / 2 + margin;

/** On the pavement, right before the door. */
export const doorstep = (lot: Lot): { x: number; z: number } => ({ x: lot.x, z: lot.z + lot.face * (lot.depth / 2 + 3.5) });
