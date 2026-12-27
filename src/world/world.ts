import * as THREE from 'three';
import type { City, Lot } from '../city/plan.ts';
import { Buildings } from './buildings.ts';
import { makeGround, makeLava, makeSea } from './ground.ts';
import { Life } from './life.ts';
import { dials, type Models } from './shared.ts';
import { Signs } from './signs.ts';
import { Sky } from './sky.ts';
import { Smoke, type Chimney } from './smoke.ts';
import { terrainOf, type Terrain } from './terrain.ts';
import { Arcs, Satnav } from './trails.ts';

/** The island: everything out of doors. */
export class World {
  readonly scene = new THREE.Scene();
  readonly city: City;
  readonly terrain: Terrain;
  readonly sky: Sky;
  readonly buildings: Buildings;
  readonly life: Life;
  readonly satnav = new Satnav();
  readonly arcs = new Arcs();
  private readonly signs: Signs;
  private readonly smoke = new Smoke(900);
  private smokeAge = 9;

  constructor(renderer: THREE.WebGLRenderer, models: Models, city: City, text: (lot: Lot) => [string, string], shadowSize: number) {
    this.city = city;
    this.terrain = terrainOf(city.volcano, city.radius);
    this.sky = new Sky(renderer, this.scene, shadowSize);
    this.buildings = new Buildings(city);
    this.life = new Life(models, city, this.buildings, this.terrain);
    this.signs = new Signs(city, this.buildings, text);
    this.scene.add(
      makeGround(city, this.terrain), makeSea(this.terrain, this.sky, this.scene.fog as THREE.FogExp2), makeLava(this.terrain),
      this.buildings.group, this.life.crowd.group, this.signs.group, this.smoke.mesh, this.satnav.group, this.arcs.group,
    );
    const glow = new THREE.PointLight('#ff6a2a', 9000, this.terrain.volcano * 0.6, 1.6);
    glow.position.y = this.terrain.lava + 14;
    this.scene.add(glow);
  }

  /** `walker`: someone cars must stop for. */
  update(dt: number, camera: THREE.PerspectiveCamera, walker: THREE.Vector3 | null, reach: number): void {
    this.sky.update(camera.position);
    this.buildings.update(dt);
    this.life.update(dt, camera, walker, reach);
    this.signs.update(camera.position);
    this.smoke.light.value.copy(this.sky.horizon).lerp(this.sky.sunColour, 0.35).multiplyScalar(1 - 0.72 * dials.uNight.value);
    this.smokeAge += dt;
    if (this.smokeAge > 0.6) { this.smokeAge = 0; this.smoke.set(this.chimneys(camera.position)); }
  }

  /** The volcano, then the nearest of the heaviest processes. */
  private *chimneys(eye: THREE.Vector3): Generator<Chimney> {
    const { rim, lava } = this.terrain;
    yield { x: 0, y: lava, z: 0, size: rim * 1.15, rise: rim * 7, life: 46, dark: 0.55, puffs: 70 };
    const { ranks } = this.buildings;
    const heavy = this.city.lots.filter((l) => (ranks[l.process] ?? 0) > 0.975 && !l.obsolete)
      .map((lot) => ({ lot, d: Math.hypot(lot.x - eye.x, lot.z - eye.z) })).filter(({ d }) => d < 1500).sort((a, b) => a.d - b.d).slice(0, 60);
    for (const { lot } of heavy) {
      const at = this.buildings.roof(lot);
      yield { x: at.x + 4, y: at.y + 2, z: at.z - 4, size: 15, rise: 62, life: 13, dark: 0.75, puffs: 15 };
    }
  }
}
