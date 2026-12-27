import * as THREE from 'three';
import { insideWalls, type City, type Lot } from '../city/plan.ts';
import type { Buildings } from './buildings.ts';
import { dials } from './shared.ts';

/** Breaks a text in at most `rows` lines no wider than `width`; the last one ends with an ellipsis if cut. */
export function wrap(measure: (s: string) => number, text: string, width: number, rows: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word;
    if (measure(longer) <= width || !line) { line = longer; continue; }
    out.push(line);
    line = word;
  }
  out.push(line);
  if (out.length > rows) { out.length = rows; out[rows - 1] += '…'; }
  return out.map((l) => {
    if (measure(l) <= width) return l;
    let cut = l.replace(/…$/, '');
    while (cut && measure(`${cut}…`) > width) cut = cut.slice(0, -1);
    return `${cut}…`;
  });
}

export class Board {
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  readonly pen: CanvasRenderingContext2D;
  constructor(w: number, h: number) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.pen = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }
}

export const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';

function drawName(board: Board, name: string, detail: string, ruin: boolean): void {
  const { pen, canvas: { width: w, height: h } } = board;
  pen.fillStyle = ruin ? '#4a3a2e' : '#14202b';
  pen.fillRect(0, 0, w, h);
  pen.fillStyle = ruin ? '#7a5b41' : '#2dd4bf';
  pen.fillRect(0, h - 7, w, 7);
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = ruin ? '#c9b79f' : '#ffffff';
  let size = 40;
  let lines: string[];
  do { pen.font = `600 ${size}px ${FONT}`; lines = wrap((s) => pen.measureText(s).width, name, w - 36, 2); size -= 4; } while (size > 24 && lines.some((l) => l.endsWith('…')));
  lines.forEach((l, k) => pen.fillText(l, w / 2, (h - 30) / 2 + (k - (lines.length - 1) / 2) * (size + 8)));
  pen.font = `500 19px ${FONT}`;
  pen.fillStyle = ruin ? '#a08a72' : '#9fd8d0';
  pen.fillText(detail, w / 2, h - 24);
  board.texture.needsUpdate = true;
}

function drawPlate(board: Board, street: string, district: string): void {
  const { pen, canvas: { width: w, height: h } } = board;
  pen.fillStyle = '#1f6b4f'; pen.fillRect(0, 0, w, h);
  pen.fillStyle = '#17407c'; pen.fillRect(9, 9, w - 18, h - 18);
  pen.textAlign = 'center'; pen.textBaseline = 'middle';
  pen.fillStyle = '#cfe0f5'; pen.font = `500 21px ${FONT}`;
  pen.fillText(wrap((s) => pen.measureText(s).width, district, w - 40, 1)[0], w / 2, 32);
  pen.fillStyle = '#ffffff'; pen.font = `700 34px ${FONT}`;
  const lines = wrap((s) => pen.measureText(s).width, street, w - 40, 2);
  lines.forEach((l, k) => pen.fillText(l, w / 2, h / 2 + 14 + (k - (lines.length - 1) / 2) * 38));
  board.texture.needsUpdate = true;
}

interface Slot { board: Board; object: THREE.Object3D; material: THREE.MeshBasicMaterial; key: number | null }

/** Name boards over the doors and street plates on the lamp posts, lent to whatever is near. */
export class Signs {
  readonly group = new THREE.Group();
  private readonly names: Slot[];
  private readonly plates: Slot[];
  private readonly city: City;
  private readonly buildings: Buildings;
  private readonly text: (lot: Lot) => [string, string];

  constructor(city: City, buildings: Buildings, text: (lot: Lot) => [string, string]) {
    this.city = city;
    this.buildings = buildings;
    this.text = text;
    const make = (w: number, h: number, faces: number): Slot => {
      const board = new Board(w, h);
      const material = new THREE.MeshBasicMaterial({ map: board.texture });
      const object = new THREE.Group();
      for (let k = 0; k < faces; k++) {
        const mesh = new THREE.Mesh(FLAT, material);
        if (faces > 1) mesh.rotation.y = Math.PI * k;
        mesh.position.z = faces > 1 ? 0.03 * (k ? -1 : 1) : 0;
        object.add(mesh);
      }
      object.visible = false;
      this.group.add(object);
      return { board, object, material, key: null };
    };
    this.names = Array.from({ length: 44 }, () => make(512, 150, 1));
    this.plates = Array.from({ length: 14 }, () => make(400, 150, 2));
  }

  update(eye: THREE.Vector3): void {
    const { city, buildings } = this;
    const near: { d: number; lot: Lot }[] = [], posts: { d: number; key: number; x: number; z: number; street: number }[] = [];
    for (const cell of nearCells(city, eye.x, eye.z, 95)) {
      for (const lot of cell.lots) {
        if (!lot) continue;
        const z = lot.z + lot.face * lot.depth / 2;
        const d = Math.hypot(lot.x - eye.x, z - eye.z, eye.y - 4);
        if (d < 95 && (eye.z - z) * lot.face > -1) near.push({ d, lot });
      }
      for (const row of [0, 5]) {
        const lot = cell.lots[row];
        if (!lot) continue;
        for (const x of [cell.x - 33, cell.x + 33]) {
          const z = cell.z + lot.face * 26.2;
          posts.push({ d: Math.hypot(x - eye.x, z - eye.z, eye.y - 3), key: lot.cell * 20 + row + (x > cell.x ? 1 : 0), x, z, street: lot.street });
        }
      }
    }
    let ink = 2; // canvases redrawn per frame, at most
    ink -= lend(this.names, near.sort((a, b) => a.d - b.d), ({ lot }) => lot.process, ink, (slot, { lot }) => {
      drawName(slot.board, ...this.text(lot), lot.obsolete);
      const w = lot.width * 0.62;
      slot.object.scale.set(w, (w * 150) / 512, 1);
      slot.object.rotation.y = lot.face > 0 ? 0 : Math.PI;
      slot.object.position.set(lot.x, 0, lot.z + lot.face * (lot.depth / 2 + 0.22));
    }, (slot, { lot }) => { slot.object.position.y = buildings.height(lot.process) < 5 ? 2.4 : 5.1; });
    lend(this.plates, posts.sort((a, b) => a.d - b.d), (p) => p.key, ink, (slot, p) => {
      const street = city.streets[p.street];
      drawPlate(slot.board, street.name, city.districts[street.district].name);
      slot.object.scale.set(3, 1.12, 1);
      slot.object.rotation.y = Math.PI / 2;
      const cell = city.cells[Math.floor(p.key / 20)];
      slot.object.position.set(p.x, 3.5, p.z - Math.sign(p.z - cell.z) * 1.6);
    });
    const glow = 0.92 - 0.25 * dials.uNight.value;
    for (const s of [...this.names, ...this.plates]) s.material.color.setScalar(glow);
  }
}

/** Keeps the slots already right, gives the others to the nearest newcomers. Returns how many were drawn. */
function lend<T>(slots: Slot[], wanted: T[], key: (t: T) => number, ink: number, draw: (s: Slot, t: T) => void, place?: (s: Slot, t: T) => void): number {
  const keep = new Map(wanted.slice(0, slots.length).map((t) => [key(t), t]));
  const free: Slot[] = [];
  for (const s of slots) {
    const mine = s.key === null ? undefined : keep.get(s.key);
    if (mine === undefined) { s.key = null; s.object.visible = false; free.push(s); continue; }
    keep.delete(s.key!);
    place?.(s, mine);
  }
  let drawn = 0;
  for (const [k, t] of keep) {
    const s = drawn < ink ? free.pop() : undefined;
    if (!s) break;
    s.key = k;
    draw(s, t);
    place?.(s, t);
    s.object.visible = true;
    drawn++;
  }
  return drawn;
}

const FLAT = new THREE.PlaneGeometry(1, 1);

export function* nearCells(city: City, x: number, z: number, reach: number): Generator<City['cells'][number]> {
  const i0 = Math.round((x - reach) / 132), i1 = Math.round((x + reach) / 132);
  const j0 = Math.round((z - reach) / 68), j1 = Math.round((z + reach) / 68);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const cell = city.cellAt(i, j);
    if (cell) yield cell;
  }
}

/** What the eye points at: the first building met along the look. */
export function aimedAt(city: City, height: (process: number) => number, eye: THREE.Vector3, look: THREE.Vector3, reach: number): { lot: Lot; distance: number } | null {
  for (let t = 0.5; t < reach; t += t < 40 ? 0.5 : 1.5) {
    const x = eye.x + look.x * t, y = eye.y + look.y * t, z = eye.z + look.z * t;
    if (y < 0) return null;
    for (const cell of nearCells(city, x, z, 1)) for (const lot of cell.lots)
      if (lot && insideWalls(lot, x, z) && y < Math.max(4, height(lot.process) + 9)) return { lot, distance: t };
  }
  return null;
}
