import * as THREE from 'three';
import { hash, PITCH_X, PITCH_Z, type City } from '../city/plan.ts';
import type { Buildings } from './buildings.ts';
import { lap, onLap } from './loop.ts';
import { Crowd, dials, type Models } from './shared.ts';
import type { Terrain } from './terrain.ts';

const paint = (...list: string[]): THREE.Color[] => list.map((c) => new THREE.Color(c));
const CARS = paint('#c8372d', '#e8e8e6', '#2f4d7a', '#1d2024', '#8f9599', '#e2a72e', '#3f7d63', '#f1efe6', '#6d2330', '#52b3b8');
const CLOTHES = paint('#c8553d', '#3d6b8f', '#e0b04a', '#4c7a5a', '#8a4f7d', '#d9d4c7', '#2f3542', '#e58b6b');
export const carPaint = (seed: number): THREE.Color => CARS[Math.floor(seed * CARS.length) % CARS.length];

const LANE = { hx: PITCH_X / 2 - 3.4, hz: PITCH_Z / 2 - 3.4, r: 5 };
const PATH = { hx: PITCH_X / 2 - 9.6, hz: PITCH_Z / 2 - 9.6, r: 1.2 };
const LANE_LAP = lap(LANE.hx, LANE.hz, LANE.r), PATH_LAP = lap(PATH.hx, PATH.hz, PATH.r);

export interface Body { x: number; z: number; yaw: number }

/** Everything small and numerous: what stands or moves in the streets around the eye. */
export class Life {
  readonly crowd: Crowd;
  /** Cars met this frame, for the player to bump into. */
  cars: Body[] = [];
  /** The player's own car, wherever it was left. */
  mine: (Body & { y: number }) | null = null;
  private readonly city: City;
  private readonly buildings: Buildings;
  private readonly seeds: number[];
  private readonly lanes = new Map<number, { covered: number; speed: number }>();
  private readonly frustum = new THREE.Frustum();
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 85);
  private readonly spin = new THREE.Quaternion();
  private readonly wild: { x: number; y: number; z: number; seed: number }[] = [];

  constructor(models: Models, city: City, buildings: Buildings, terrain: Terrain) {
    this.crowd = new Crowd(models, 2600);
    this.city = city;
    this.buildings = buildings;
    this.seeds = city.cells.map((c) => hash(`${c.i},${c.j}`));
    // Pines on the volcano's lower slopes, poplars by the beach.
    for (let k = 0; k < 2600; k++) {
      const a = hash(`a${k}`) * Math.PI * 2, u = hash(`r${k}`), seed = hash(`s${k}`);
      const r = k % 3 ? terrain.volcano * (0.62 + 0.42 * u) : terrain.radius + 40 * u - 10;
      const x = r * Math.cos(a), z = r * Math.sin(a);
      if (!city.cellAt(Math.round(x / PITCH_X), Math.round(z / PITCH_Z)) && terrain.height(x, z) > -0.3)
        this.wild.push({ x, y: terrain.height(x, z), z, seed });
    }
  }

  update(dt: number, camera: THREE.PerspectiveCamera, walker: THREE.Vector3 | null, reach: number): void {
    const { crowd, city, buildings } = this, eye = camera.position, night = dials.uNight.value;
    this.frustum.setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
    this.cars = [];
    crowd.begin();
    if (this.mine) crowd.add('car', this.mine.x, this.mine.y + 0.02, this.mine.z, this.mine.yaw, 1, TEAL);
    const ci = Math.round(eye.x / PITCH_X), cj = Math.round(eye.z / PITCH_Z);
    const ri = Math.ceil(reach / PITCH_X), rj = Math.ceil(reach / PITCH_Z);
    for (let i = ci - ri; i <= ci + ri; i++) for (let j = cj - rj; j <= cj + rj; j++) {
      const cell = city.cellAt(i, j);
      if (!cell) continue;
      const far = Math.hypot(cell.x - eye.x, cell.z - eye.z);
      this.ball.center.set(cell.x, 30, cell.z);
      if (far > reach || (far > 150 && !this.frustum.intersectsSphere(this.ball))) continue;
      const c = city.cells.indexOf(cell, cell.lots.find((l) => l)?.cell ?? 0), seed = this.seeds[c];

      for (const lot of cell.lots) {
        if (!lot) continue;
        const at = buildings.roof(lot);
        if (buildings.height(lot.process) < 2) {
          if ((lot.seed * 13) % 1 < 0.3) crowd.add('crane', at.x, 0, at.z, lot.seed * 6.3, 1.1);
          continue;
        }
        const yaw = lot.face > 0 ? 0 : Math.PI;
        crowd.add(lot.emblem, at.x, at.y, at.z, yaw, at.scale, carPaint(lot.seed));
        if (lot.emblem === 'turbine') {
          this.spin.setFromAxisAngle(AHEAD, dials.uTime.value * (0.7 + lot.seed) + lot.seed * 9);
          crowd.add('rotor', at.x, at.y + 15.8 * at.scale, at.z + lot.face * 1.25 * at.scale, yaw, at.scale, undefined, this.spin);
        }
      }
      if (far > reach * 0.62) continue;
      cell.lots.forEach((lot, k) => {
        const face = k < 5 ? -1 : 1, x = cell.x + ((k % 5) - 2) * 22, z = cell.z + face * 11.5;
        if (!lot) {
          const s = (seed * (k + 3) * 7.3) % 1;
          crowd.add(s > 0.5 ? 'tree_round' : 'tree_poplar', x - 6, 0, z + 4 * s, s * 6, 1 + s * 0.7);
          crowd.add('tree_round', x + 6.5, 0, z - 5 * s, s * 9, 0.9 + s);
          crowd.add('bench', x + 3, 0, z + 3 * face, face > 0 ? 0 : Math.PI);
        }
      });
      for (const side of [-1, 1]) {
        for (const x of [-33, 33]) crowd.add('lamp', cell.x + x, 0, cell.z + side * 26.2, side > 0 ? 0 : Math.PI, 1.1);
        crowd.add('lamp', cell.x + side * 58.2, 0, cell.z, side * Math.PI / 2, 1.1);
        for (const x of [-55, -11, 11, 55]) {
          const s = (seed * (x + 71) * (side + 3)) % 1;
          crowd.add(s < 0.75 ? 'tree_round' : 'tree_poplar', cell.x + x, 0, cell.z + side * 25.9, s * 6.3, 0.8 + 0.35 * s);
        }
        for (const x of [-44, -22, 0, 22, 44]) { // parked
          const s = (seed * (x + 57) * (side + 4.1)) % 1;
          if (s < 0.34) crowd.add(s < 0.05 ? 'truck' : 'car', cell.x + x + s * 9, 0.02, cell.z + side * 28.15, side > 0 ? -Math.PI / 2 : Math.PI / 2, 1, carPaint((s * 31) % 1));
        }
      }
      if (far < 420) this.drive(c, seed, dt, walker);
      if (far < 230) {
        const people = Math.round((night > 0.5 ? 3 : 7) * (0.4 + seed));
        for (let k = 0; k < people; k++) {
          const s = (seed * (k + 1) * 17.7) % 1, way = k % 2 ? 1 : -1;
          const p = onLap(PATH.hx - (k % 3) * 0.7, PATH.hz - (k % 3) * 0.7, PATH.r, s * PATH_LAP + way * dials.uTime.value * (1.1 + 0.5 * s));
          const dx = cell.x + p.x - eye.x, dz = cell.z + p.z - eye.z, near = Math.hypot(dx, dz);
          const aside = eye.y < 3 && near < 1.6 ? 1.6 / Math.max(near, 0.01) : 1; // nobody walks through the visitor
          crowd.add('person', eye.x + dx * aside, 0, eye.z + dz * aside, way > 0 ? p.yaw : p.yaw + Math.PI, 0.94 + 0.12 * s, CLOTHES[Math.floor(s * 97) % CLOTHES.length]);
        }
      }
    }
    for (const t of this.wild) {
      const far = Math.hypot(t.x - eye.x, t.z - eye.z);
      if (far > reach * 1.3) continue;
      this.ball.center.set(t.x, t.y, t.z);
      if (far < 90 || this.frustum.intersectsSphere(this.ball)) crowd.add(t.y > 1 ? 'tree_pine' : 'tree_poplar', t.x, t.y - 0.2, t.z, t.seed * 6, 0.9 + t.seed);
    }
    crowd.end();
  }

  private drive(c: number, seed: number, dt: number, walker: THREE.Vector3 | null): void {
    const cell = this.city.cells[c];
    const lane = this.lanes.get(c) ?? { covered: seed * LANE_LAP, speed: 8 };
    this.lanes.set(c, lane);
    const count = Math.floor(seed * 3.6);
    let clear = true;
    for (let k = 0; k < count; k++) {
      const p = onLap(LANE.hx, LANE.hz, LANE.r, lane.covered + (k * LANE_LAP) / count);
      const x = cell.x + p.x, z = cell.z + p.z, s = (seed * (k + 2) * 29.3) % 1;
      this.crowd.add(s < 0.2 ? 'truck' : 'car', x, 0.02, z, p.yaw, 1, carPaint(s));
      this.cars.push({ x, z, yaw: p.yaw });
      if (walker && walker.y < 3) { // someone in the way: the whole round waits, politely
        const dx = walker.x - x, dz = walker.z - z, ahead = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
        if (ahead > 0 && ahead < 13 && Math.abs(dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw)) < 2.4) clear = false;
      }
    }
    lane.speed += Math.min(4 * dt, Math.max(-22 * dt, (clear ? 7 + 4 * seed : 0) - lane.speed));
    lane.covered += lane.speed * dt;
  }
}
const AHEAD = new THREE.Vector3(0, 0, 1);
const TEAL = new THREE.Color('#2ec4b0');
