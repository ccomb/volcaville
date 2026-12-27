import { LOT, PITCH_X, PITCH_Z, type City, type Lot } from '../city/plan.ts';
import { THEME_COLOURS } from '../city/themes.ts';
import type { Point } from '../city/route.ts';
import { heat } from '../world/shared.ts';
import type { Terrain } from '../world/terrain.ts';
import { FONT } from '../world/signs.ts';
import { h } from './dom.ts';

/** The whole island painted once, then used by the small map and the large one. */
export class Plan {
  readonly canvas = document.createElement('canvas');
  /** Metres to pixels, and the half-width of the picture in metres. */
  readonly scale: number;
  readonly reach: number;
  private readonly city: City;
  private readonly terrain: Terrain;

  constructor(city: City, terrain: Terrain) {
    this.city = city;
    this.terrain = terrain;
    this.reach = city.radius + 160;
    this.scale = Math.min(1, 1500 / this.reach);
    this.canvas.width = this.canvas.height = Math.ceil(2 * this.reach * this.scale);
  }

  paint(ranks: readonly (number | null | undefined)[]): void {
    const pen = this.canvas.getContext('2d')!, { city, terrain, scale, reach } = this;
    pen.setTransform(scale, 0, 0, scale, reach * scale, reach * scale);
    pen.clearRect(-reach, -reach, 2 * reach, 2 * reach);
    const disc = (r: number, fill: string | CanvasGradient): void => { pen.fillStyle = fill; pen.beginPath(); pen.arc(0, 0, r, 0, 7); pen.fill(); };
    disc(city.radius + 95, '#d8c08e');
    disc(city.radius + 45, '#7e9a5a');
    const rock = pen.createRadialGradient(0, 0, terrain.rim, 0, 0, terrain.volcano);
    rock.addColorStop(0, '#4a3732'); rock.addColorStop(0.45, '#6d5548'); rock.addColorStop(1, '#7e9a5a');
    disc(terrain.volcano, rock);
    disc(terrain.rim, '#ff6b2c');
    for (const cell of city.cells) {
      const x = cell.x - PITCH_X / 2, z = cell.z - PITCH_Z / 2;
      pen.fillStyle = '#39434d';
      pen.fillRect(x - 0.5, z - 0.5, PITCH_X + 1, PITCH_Z + 1);
    }
    for (const cell of city.cells) {
      pen.fillStyle = `${THEME_COLOURS[city.districts[cell.district].theme]}`;
      pen.globalAlpha = 0.5;
      pen.fillRect(cell.x - PITCH_X / 2 + 7, cell.z - PITCH_Z / 2 + 7, PITCH_X - 14, PITCH_Z - 14);
      pen.globalAlpha = 1;
    }
    for (const lot of city.lots) {
      const rank = ranks[lot.process];
      pen.fillStyle = rank === null || rank === undefined ? '#8a949c' : `#${heat(rank).getHexString()}`;
      pen.fillRect(lot.x - lot.width / 2, lot.z - lot.depth / 2, lot.width, lot.depth);
    }
  }
}

const line = (pen: CanvasRenderingContext2D, path: readonly Point[], width: number): void => {
  pen.lineWidth = width; pen.strokeStyle = '#2dd4bf'; pen.lineJoin = pen.lineCap = 'round';
  pen.beginPath();
  path.forEach((p, k) => (k ? pen.lineTo(p.x, p.z) : pen.moveTo(p.x, p.z)));
  pen.stroke();
};
const arrow = (pen: CanvasRenderingContext2D, size: number): void => {
  pen.beginPath(); pen.moveTo(0, -size); pen.lineTo(size * 0.72, size * 0.8); pen.lineTo(0, size * 0.42); pen.lineTo(-size * 0.72, size * 0.8); pen.closePath();
  pen.fillStyle = '#ffffff'; pen.fill(); pen.lineWidth = size * 0.2; pen.strokeStyle = '#0f766e'; pen.stroke();
};

/** Round map at the corner of the screen, turning with the walker. */
export function drawMini(canvas: HTMLCanvasElement, plan: Plan, at: Point, yaw: number, zoom: number, path: readonly Point[] | null, goal: Point | null): void {
  const pen = canvas.getContext('2d')!, w = canvas.width, c = w / 2;
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.fillStyle = '#2f6f8f'; pen.fillRect(0, 0, w, w);
  pen.translate(c, c); pen.rotate(yaw); pen.scale(zoom, zoom); pen.translate(-at.x, -at.z);
  const r = (c / zoom) * 1.05, x0 = Math.max(-plan.reach, at.x - r), z0 = Math.max(-plan.reach, at.z - r);
  const x1 = Math.min(plan.reach, at.x + r), z1 = Math.min(plan.reach, at.z + r), s = plan.scale;
  if (x1 > x0 && z1 > z0) pen.drawImage(plan.canvas, (x0 + plan.reach) * s, (z0 + plan.reach) * s, (x1 - x0) * s, (z1 - z0) * s, x0, z0, x1 - x0, z1 - z0);
  if (path) line(pen, path, 6 / zoom);
  pen.setTransform(1, 0, 0, 1, c, c);
  const mark = (dx: number, dz: number, draw: (x: number, y: number) => void): void => {
    const x = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) * zoom, y = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) * zoom;
    const k = Math.min(1, (c - 14) / (Math.hypot(x, y) || 1));
    draw(x * k, y * k);
  };
  if (goal) mark(goal.x - at.x, goal.z - at.z, (x, y) => { pen.fillStyle = '#2dd4bf'; pen.strokeStyle = '#06312c'; pen.lineWidth = 3; pen.beginPath(); pen.arc(x, y, 8, 0, 7); pen.fill(); pen.stroke(); });
  mark(0, -1e6, (x, y) => { pen.fillStyle = '#fff'; pen.font = `800 20px ${FONT}`; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillText('N', x, y); });
  arrow(pen, 13);
}

/** The large map: drag, zoom, click a building. */
export class BigMap {
  readonly canvas = h('canvas', { class: 'bigmap' });
  private readonly plan: Plan;
  private readonly city: City;
  private view = { x: 0, z: 0, zoom: 0.2 };
  private chosen: Lot | null = null;
  private here: { at: Point; yaw: number } = { at: { x: 0, z: 0 }, yaw: 0 };
  private path: readonly Point[] | null = null;

  constructor(plan: Plan, city: City, pick: (lot: Lot) => void) {
    this.plan = plan;
    this.city = city;
    const fingers = new Map<number, { x: number; y: number }>();
    let far = 0;
    const { canvas } = this;
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); if (fingers.size === 1) far = 0; else far = 99; });
    canvas.addEventListener('pointermove', (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const others = [...fingers].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
      if (others.length) { // two fingers: zoom around the still one
        const o = others[0], before = Math.hypot(f.x - o.x, f.y - o.y), after = Math.hypot(e.offsetX - o.x, e.offsetY - o.y);
        if (before > 5) this.zoomAt(o.x, o.y, after / before);
      } else {
        this.view.x -= (e.offsetX - f.x) / this.view.zoom; this.view.z -= (e.offsetY - f.y) / this.view.zoom;
        far += Math.abs(e.offsetX - f.x) + Math.abs(e.offsetY - f.y);
      }
      fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      this.draw();
    });
    canvas.addEventListener('pointerup', (e) => {
      fingers.delete(e.pointerId);
      if (far > 6) return;
      const lot = this.nearest(this.view.x + (e.offsetX - canvas.clientWidth / 2) / this.view.zoom, this.view.z + (e.offsetY - canvas.clientHeight / 2) / this.view.zoom);
      if (lot) { this.choose(lot); pick(lot); }
    });
    canvas.addEventListener('pointercancel', (e) => fingers.delete(e.pointerId));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0014)); this.draw(); }, { passive: false });
  }

  private zoomAt(px: number, py: number, by: number): void {
    const { view, canvas } = this, dx = px - canvas.clientWidth / 2, dy = py - canvas.clientHeight / 2;
    const next = Math.min(5, Math.max(0.06, view.zoom * by));
    view.x += dx / view.zoom - dx / next; view.z += dy / view.zoom - dy / next;
    view.zoom = next;
  }
  private nearest(x: number, z: number): Lot | null {
    let best: Lot | null = null, least = (LOT * 1.6) ** 2;
    for (const lot of this.city.lots) { const d = (lot.x - x) ** 2 + (lot.z - z) ** 2; if (d < least) { least = d; best = lot; } }
    return best;
  }

  open(at: Point, yaw: number, path: readonly Point[] | null): void {
    this.here = { at, yaw }; this.path = path; this.chosen = null;
    this.view = { x: at.x, z: at.z, zoom: Math.max(0.35, Math.min(innerWidth, innerHeight) / (2 * this.plan.reach)) };
    this.draw();
  }
  choose(lot: Lot): void { this.chosen = lot; this.draw(); }

  draw(): void {
    const { canvas, view, plan, city } = this, dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, hi = canvas.clientHeight;
    if (!w) return;
    canvas.width = w * dpr; canvas.height = hi * dpr;
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#1d4a62'; pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * (w / 2 - view.x * view.zoom), dpr * (hi / 2 - view.z * view.zoom));
    pen.drawImage(plan.canvas, -plan.reach, -plan.reach, 2 * plan.reach, 2 * plan.reach);
    if (this.path) line(pen, this.path, 4 / view.zoom);
    if (this.chosen) { pen.strokeStyle = '#ffffff'; pen.lineWidth = 3 / view.zoom; const l = this.chosen; pen.strokeRect(l.x - l.width / 2 - 2, l.z - l.depth / 2 - 2, l.width + 4, l.depth + 4); }
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    const shown: { x: number; y: number; w: number }[] = [];
    pen.textAlign = 'center'; pen.textBaseline = 'middle';
    for (const d of [...city.districts].sort((a, b) => b.count - a.count)) {
      const x = w / 2 + (d.x - view.x) * view.zoom, y = hi / 2 + (d.z - view.z) * view.zoom;
      if (x < -80 || y < -20 || x > w + 80 || y > hi + 20) continue;
      pen.font = `600 13px ${FONT}`;
      const wide = pen.measureText(d.name).width;
      if (shown.some((s) => Math.abs(s.x - x) < (s.w + wide) / 2 + 10 && Math.abs(s.y - y) < 20)) continue;
      shown.push({ x, y, w: wide });
      pen.lineWidth = 4; pen.strokeStyle = 'rgba(12,20,28,.85)'; pen.strokeText(d.name, x, y);
      pen.fillStyle = '#ffffff'; pen.fillText(d.name, x, y);
    }
    pen.setTransform(dpr, 0, 0, dpr, dpr * (w / 2 + (this.here.at.x - view.x) * view.zoom), dpr * (hi / 2 + (this.here.at.z - view.z) * view.zoom));
    pen.rotate(-this.here.yaw);
    arrow(pen, 11);
  }
}
