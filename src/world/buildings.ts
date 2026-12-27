import * as THREE from 'three';
import { heightOf, SITE } from '../city/heights.ts';
import type { City, Lot } from '../city/plan.ts';
import type { Theme } from '../city/themes.ts';
import { dials, HEAT_GLSL, NOISE_GLSL } from './shared.ts';

type Kind = 'box' | 'steps' | 'twin' | 'saw' | 'barn' | 'round' | 'chamfer';
/** Where the giant object stands on each roof: extra height (m), scale, shift (share of the footprint). */
const ROOF: Record<Kind, { up: number; scale: number; dx: number; dz: number }> = {
  box: { up: 0, scale: 1, dx: 0, dz: 0 }, steps: { up: 0, scale: 0.62, dx: 0, dz: 0 }, twin: { up: 0, scale: 0.55, dx: -0.27, dz: 0 },
  saw: { up: 0, scale: 0.72, dx: 0, dz: 0.2 }, barn: { up: 3.2, scale: 0.78, dx: 0, dz: 0 },
  round: { up: 0, scale: 0.82, dx: 0, dz: 0 }, chamfer: { up: 0, scale: 0.92, dx: 0, dz: 0 },
};
/** Facades: 0 glass, 1 plaster, 2 sheet metal, 3 timber, 4 ribbon windows, 5 brick. */
const LOOKS: Record<Theme, { kinds: Kind[]; styles: number[]; walls: string[] }> = {
  energy: { kinds: ['box', 'chamfer', 'twin', 'box'], styles: [4, 1, 0], walls: ['#e6c779', '#efe3c4', '#d99c4a', '#c9cfd2'] },
  fuel: { kinds: ['round', 'box', 'saw'], styles: [2, 5, 1], walls: ['#8d4a3b', '#5d6266', '#b06a4c', '#cdbba6'] },
  metal: { kinds: ['saw', 'box', 'saw'], styles: [2, 5, 4], walls: ['#7f8f9d', '#5b6d80', '#a4532f', '#aab4ba'] },
  chemistry: { kinds: ['round', 'chamfer', 'box'], styles: [4, 0, 2], walls: ['#dfe8e6', '#7fbdb3', '#cfd9dd', '#94aec2'] },
  electronics: { kinds: ['chamfer', 'steps', 'box'], styles: [0, 0, 4], walls: ['#59677f', '#3f4d68', '#8c86b0', '#b7c2d4'] },
  construction: { kinds: ['box', 'steps', 'twin'], styles: [1, 5, 4], walls: ['#d2a679', '#c47f58', '#e3cfae', '#b9a893'] },
  transport: { kinds: ['box', 'saw', 'chamfer', 'twin'], styles: [4, 2, 1], walls: ['#e8e6df', '#8fb1cd', '#d9dde0', '#c98b57'] },
  wood: { kinds: ['barn', 'box', 'barn'], styles: [3, 3, 1], walls: ['#a8764a', '#7d5636', '#c79b6b', '#8f6a4a'] },
  farm: { kinds: ['barn', 'barn', 'box'], styles: [3, 3, 1], walls: ['#a63f34', '#e8dcc2', '#8c4a35', '#c5b07c'] },
  food: { kinds: ['barn', 'box', 'saw', 'steps'], styles: [1, 5, 3], walls: ['#e7b26a', '#f0dcb4', '#d9775b', '#c9d3a0'] },
  textile: { kinds: ['saw', 'box'], styles: [5, 1], walls: ['#c98a9b', '#e9c9c4', '#9b6b86', '#d8b48c'] },
  water: { kinds: ['round', 'chamfer', 'box'], styles: [4, 0, 1], walls: ['#8fc3d8', '#dcebf0', '#5f9dbd', '#c5d6d8'] },
  waste: { kinds: ['saw', 'box', 'box'], styles: [2, 5, 1], walls: ['#8a9560', '#6f7a52', '#b3ad8a', '#9b8f76'] },
  services: { kinds: ['steps', 'chamfer', 'twin', 'box'], styles: [0, 4, 1], walls: ['#c5cacc', '#a7b0b5', '#d8cfc0', '#8f9ba3'] },
};

type P = [number, number];
/** Shapes on a unit footprint. Up to y = 1 the walls stretch with the building; above, y counts metres. */
class Shape {
  private readonly at: number[] = [];
  private tri(...v: [number, number, number][]): void { for (const p of v) this.at.push(...p); }
  private quad(a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]): void {
    this.tri(a, b, c); this.tri(a, c, d);
  }
  /** Walls leaning from one outline (counter-clockwise seen from above) to another. */
  walls(low: P[], y0: number, high: P[], y1: number): this {
    low.forEach((p, k) => {
      const n = (k + 1) % low.length;
      this.quad([p[0], y0, p[1]], [low[n][0], y0, low[n][1]], [high[n][0], y1, high[n][1]], [high[k][0], y1, high[k][1]]);
    });
    return this;
  }
  top(o: P[], y: number): this {
    for (let k = 1; k + 1 < o.length; k++) this.tri([o[0][0], y, o[0][1]], [o[k][0], y, o[k][1]], [o[k + 1][0], y, o[k + 1][1]]);
    return this;
  }
  /** A block with a parapet around its roof. */
  block(o: P[], y0: number, y1: number, parapet = 0.9): this {
    const cx = o.reduce((s, p) => s + p[0], 0) / o.length, cz = o.reduce((s, p) => s + p[1], 0) / o.length;
    const inner = o.map(([x, z]): P => [cx + (x - cx) * 0.95, cz + (z - cz) * 0.95]);
    if (y1 < 1) return this.walls(o, y0, o, y1).top(o, y1); // terraces stretch: no parapet in metres there
    return this.walls(o, y0, o, y1).walls(o, y1, o, y1 + parapet).walls(o, y1 + parapet, inner, y1 + parapet).walls(inner, y1 + parapet, inner, y1).top(inner, y1);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    return g;
  }
}
const rect = (x0: number, z0: number, x1: number, z1: number): P[] => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
const square = (k: number): P[] => rect(-k / 2, -k / 2, k / 2, k / 2);
const polygon = (n: number): P[] => Array.from({ length: n }, (_, k): P => [0.5 * Math.cos((-2 * Math.PI * k) / n), 0.5 * Math.sin((-2 * Math.PI * k) / n)]);
const CUT = 0.17;
const SHAPES: Record<Kind, () => Shape> = {
  box: () => new Shape().block(square(1), 0, 1),
  steps: () => new Shape().block(square(1), 0, 0.58).block(square(0.8), 0.58, 0.85).block(square(0.6), 0.85, 1),
  twin: () => new Shape().block(square(1), 0, 0.22).block(rect(-0.5, -0.42, -0.04, 0.42), 0.22, 1).block(rect(0.08, -0.36, 0.5, 0.36), 0.22, 0.72),
  saw: () => {
    const s = new Shape().block(square(1), 0, 1, 0.5);
    for (let k = 0; k < 4; k++) {
      const x = -0.46 + k * 0.23, z0 = -0.47, z1 = -0.12;
      const low = rect(x, z0, x + 0.2, z1), high: P[] = [[x, z1], [x + 0.03, z1], [x + 0.03, z0], [x, z0]];
      s.walls(low, 1, high, 4).top(high, 4);
    }
    return s;
  },
  barn: () => new Shape().walls(square(1), 0, square(1), 1).walls(square(1), 1, square(1.07), 1).walls(square(1.07), 1, square(0.74), 1 + 3.2).top(square(0.74), 1 + 3.2),
  round: () => new Shape().block(polygon(28), 0, 1),
  chamfer: () => new Shape().block([[-0.5 + CUT, 0.5], [0.5 - CUT, 0.5], [0.5, 0.5 - CUT], [0.5, -0.5 + CUT], [0.5 - CUT, -0.5], [-0.5 + CUT, -0.5], [-0.5, -0.5 + CUT], [-0.5, 0.5 - CUT]], 0, 1),
};

const STRETCH_PARS = /* glsl */ `
attribute vec4 aBase; attribute vec2 aHigh; uniform float uMorph;
vec3 stretched(vec3 p) {
  float h = mix(aHigh.x, aHigh.y, uMorph);
  // Terraces start above the door and its sign, however low the building.
  float y = p.y >= 1. ? h + p.y - 1. : p.y > 0. ? max(p.y * h, min(h, 6.4)) : 0.;
  return vec3(p.x * aBase.x, y, p.z * aBase.y);
}`;

const FACADE_PARS = /* glsl */ `
varying vec3 vLocal, vWorld, vWall; flat varying vec4 vBase; flat varying vec4 vLook;
uniform float uNight, uVision, uTime;
${NOISE_GLSL}
${HEAT_GLSL}
float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }
/** A room behind the glass, drawn by following the eye into a box: no geometry, real depth. */
vec3 room(vec2 f, vec3 eye, float seed) {
  vec3 p = vec3(f, 0.), k = max((1. - p) / eye, -p / eye);
  float t = min(k.x, min(k.y, k.z));
  vec3 q = p + eye * t;
  vec3 wall = mix(vec3(.62, .50, .36), vec3(.42, .52, .58), step(.5, fract(seed * 7.3)));
  wall = mix(wall, vec3(.66, .64, .58), step(.7, fract(seed * 3.1)));
  float shade = t == k.z ? 1. : t == k.y ? (q.y > .5 ? 1.15 : .42) : .74;
  float stuff = t == k.z ? step(q.y, .22 + .4 * hash1(vec2(floor(q.x * 4.), seed * 40.))) : 0.;
  return wall * shade * mix(1., .35, stuff) * (1. - .35 * q.z);
}`;

const FACADE = /* glsl */ `
  float w = vBase.x, d = vBase.y, seed = vBase.z, style = vBase.w;
  float rank = vLook.x, ruin = vLook.y, face = vLook.z, H = vLook.w, y = vLocal.y;
  vec3 nl = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 col = vWall, light = vec3(0.);
  float rough = .88, metal = 0.;
  float dirt = fbm(vec2(vLocal.x + vLocal.z, y) * .35 + seed * 50.);
  if (nl.y > .3) {
    col = nl.y > .95 ? mix(vec3(.36, .35, .33), vec3(.5, .47, .43), fract(seed * 9.)) : mix(vWall * .45, vec3(.22, .09, .07), .5);
    col *= .75 + .5 * dirt;
    if (nl.y <= .95) col *= .85 + .15 * step(.5, fract(y * 1.6));
  } else {
    float radial = ROUND;
    vec2 flatN = normalize(nl.xz + 1e-5), T = vec2(-flatN.y, flatN.x);
    float W = radial > .5 ? 3.14159 * .5 * (w + d) : abs(nl.x) > .5 ? d : w;
    float u = radial > .5 ? atan(vLocal.z / d, vLocal.x / w) * .25 * (w + d) + W * .5 : dot(vLocal.xz, T) + W * .5;
    float colW = style < .5 ? 1.7 : style < 1.5 ? 2.9 : style < 2.5 ? 4.6 : style < 3.5 ? 3.3 : style < 4.5 ? 6.2 : 3.6;
    colW = W / max(1., floor(W / colW + .5));
    vec4 hole = style < .5 ? vec4(.04, .96, .08, .97) : style < 1.5 ? vec4(.25, .75, .24, .80) : style < 2.5 ? vec4(.12, .88, .60, .84)
      : style < 3.5 ? vec4(.30, .70, .30, .76) : style < 4.5 ? vec4(-.2, 1.2, .30, .78) : vec4(.17, .83, .20, .84);
    // Wall
    if (style > 1.5 && style < 2.5) { col *= .86 + .14 * smoothstep(.2, .8, abs(fract(u * 2.2) - .5) * 2.); metal = .35; rough = .5; }
    if (style > 2.5 && style < 3.5) col *= .80 + .2 * smoothstep(.0, .12, fract(u * 3.2)) - .08 * hash1(vec2(floor(u * 3.2), seed));
    if (style > 4.5) {
      vec2 brick = vec2(u * 4. + .5 * mod(floor(y * 9.), 2.), y * 9.), fw = fwidth(brick);
      float joint = max(step(.93, fract(brick.x)), step(.86, fract(brick.y)));
      col = mix(col, col * mix(.72 + .4 * hash1(floor(brick)), 1.35, joint), 1. - smoothstep(.3, .9, max(fw.x, fw.y)));
    }
    col *= .82 + .3 * dirt;
    col *= mix(.62, 1., smoothstep(0., 5., y)); // the ground's own shade
    // Openings
    float ground = 4.4, usable = H - ground - .7, storeys = max(1., floor(usable / 3.5));
    vec2 cell = vec2(u / colW, (y - ground) / (usable / storeys)), size = vec2(colW, 3.5), id = floor(cell), f = fract(cell);
    bool door = nl.z * face > .9 && abs(vLocal.x) < 1.9 && y < 3.5 && radial < .5 || radial > .5 && vLocal.z * face > 0. && abs(vLocal.x) < 1.9 && y < 3.5;
    float glass = 0., average = (min(hole.y, 1.) - max(hole.x, 0.)) * (hole.w - hole.z);
    if (y > ground && usable > 2.6 && id.y < storeys) {
      vec2 fw = fwidth(cell) * .7;
      float sharp = band(f.x, hole.x, hole.y, fw.x) * band(f.y, hole.z, hole.w, fw.y);
      if (style > 4.5) sharp *= 1. - .85 * max(band(fract(f.x * 3.), -.05, .05, fw.x * 3.), band(fract(f.y * 3.), -.05, .06, fw.y * 3.));
      glass = mix(sharp, average, smoothstep(.22, .55, max(fw.x, fw.y)));
      col *= 1. - .25 * band(f.y, hole.z - .1, hole.z, fw.y) * step(.5, style);
    } else if (y < ground && style != 2. && style != 3.) {
      cell = vec2(u / 3.6, y / 3.6); size = vec2(3.6); id = vec2(floor(cell.x), -1.); f = fract(cell);
      vec2 fw = fwidth(cell) * .7;
      glass = band(f.x, .07, .93, fw.x) * band(cell.y, .14, .86, fw.y);
      col = mix(col, vWall * .35, band(y, 3.3, 4.1, .05));
    }
    if (door) {
      vec2 m = vec2(abs(vLocal.x), y);
      float frame = max(smoothstep(1.62, 1.68, m.x), smoothstep(3.2, 3.26, m.y));
      float leaf = max(1. - smoothstep(.03, .06, m.x), smoothstep(1.5, 1.56, m.x));
      col = mix(vec3(.05, .07, .08), vec3(.10, .55, .50), frame);
      light += mix(vec3(.55, .42, .26) * (.35 + .9 * uNight) * (1. - .8 * leaf), vec3(.06, .62, .55) * (.9 + 1.6 * uNight), frame);
      if (ruin > .5) { col = vec3(.16, .10, .06); light *= .12; }
      glass = 0.; rough = .3;
    }
    if (glass > .004) {
      float h = hash1(id + seed * 91.7), h2 = hash1(id.yx + seed * 33.1);
      if (ruin > .5) {
        col = mix(col, h < .45 ? vec3(.17, .11, .07) * (.7 + .4 * step(.5, fract(f.y * 5.))) : vec3(.02), glass);
      } else {
        vec3 eye = normalize(vWorld - cameraPosition), N = vec3(flatN.x, 0., flatN.y);
        vec3 into = vec3(dot(eye.xz, T) / size.x, eye.y / size.y, max(.02, -dot(eye, N)) / 5.);
        into += vec3(1e-4) * sign(into);
        float detail = 1. - smoothstep(.12, .4, max(fwidth(cell.x), fwidth(cell.y)));
        vec3 inside = detail > .01 ? mix(vec3(.4, .36, .3), room(clamp(f, .001, .999), into, h), detail) : vec3(.4, .36, .3);
        inside = mix(inside, vec3(.72, .67, .58), step(f.y, 1.) * step(.62 + .3 * h2, f.y) * step(.35, h) * detail);
        float lit = step(h2, y < ground ? .8 : .42) * uNight;
        vec3 lamp = mix(vec3(1., .72, .42), vec3(.82, .92, 1.), step(.8, h));
        col = mix(col, vec3(.10, .13, .15) + .12 * vWall, glass);
        light += glass * inside * (lamp * lit * 1.35 + .16 * (1. - uNight));
        rough = mix(rough, .06, glass);
        metal = mix(metal, .62, glass);
      }
    }
    if (ruin > .5) col *= mix(vec3(.62, .55, .48), vec3(.42, .27, .17), smoothstep(.42, .62, dirt + .25 * vnoise(vec2(u * .9, y * .12))));
  }
  if (uVision > .001) {
    vec3 hot = rank < 0. ? vec3(.05, .06, .07) : heat(rank);
    float line = max(step(.94, fract(y / 7.)), 0.) * (1. - smoothstep(.1, .5, fwidth(y / 7.)));
    float rim = pow(1. - abs(dot(normalize(cameraPosition - vWorld), nl)), 2.);
    col = mix(col, hot * .28, uVision);
    light = mix(light, hot * (.16 + .55 * line + .5 * rim + .25 * smoothstep(H - 3., H, y)), uVision);
    rough = mix(rough, .7, uVision); metal *= 1. - uVision;
  }
  diffuseColor.rgb = col;`;

const patchVertex = (shader: { vertexShader: string; uniforms: Record<string, unknown> }, full: boolean): void => {
  Object.assign(shader.uniforms, dials);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${STRETCH_PARS}${full
    ? 'attribute vec4 aLook; attribute vec3 aWall; varying vec3 vLocal, vWorld, vWall; flat varying vec4 vBase; flat varying vec4 vLook;' : ''}`)
    .replace('#include <begin_vertex>', `vec3 transformed = stretched(position);${full
      ? 'vLocal = transformed; vWorld = (instanceMatrix * vec4(transformed, 1.)).xyz; vWall = aWall; vBase = aBase; vLook = vec4(aLook.xyz, mix(aHigh.x, aHigh.y, uMorph));' : ''}`);
};

function facade(round: boolean): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ flatShading: true });
  material.onBeforeCompile = (shader) => {
    patchVertex(shader, true);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${FACADE_PARS}`)
      .replace('#include <color_fragment>', FACADE.replace('ROUND', round ? '1.' : '0.'))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += light;');
  };
  material.customProgramCacheKey = () => `facade${round}`;
  return material;
}

const SECTOR = 900;
const pick = <T>(list: readonly T[], u: number): T => list[Math.min(list.length - 1, Math.floor(u * list.length))];

export class Buildings {
  readonly group = new THREE.Group();
  /** By process: share of same-unit processes scoring lower; null without a score; undefined until told. */
  ranks: (number | null | undefined)[];
  private readonly from: Float32Array;
  private readonly to: Float32Array;
  private readonly kinds: Kind[] = [];
  private readonly batches: { lots: Lot[]; high: THREE.InstancedBufferAttribute; look: THREE.InstancedBufferAttribute }[] = [];
  private progress = 1;

  constructor(city: City) {
    const n = city.lots.length;
    this.ranks = new Array(n).fill(undefined);
    this.from = new Float32Array(n).fill(SITE);
    this.to = new Float32Array(n).fill(SITE);
    const shapes = new Map<Kind, THREE.BufferGeometry>();
    const materials = [facade(false), facade(true)];
    const depth = new THREE.MeshDepthMaterial();
    depth.onBeforeCompile = (shader) => patchVertex(shader, false);

    const sectors = new Map<string, Lot[]>();
    for (const lot of city.lots) {
      const kind = pick(LOOKS[city.districts[lot.district].theme].kinds, lot.seed);
      this.kinds[lot.process] = kind;
      const key = `${kind}|${Math.floor(lot.x / SECTOR)}|${Math.floor(lot.z / SECTOR)}`;
      const list = sectors.get(key);
      if (list) list.push(lot);
      else sectors.set(key, [lot]);
    }
    const place = new THREE.Matrix4(), tint = new THREE.Color();
    for (const [key, lots] of sectors) {
      const kind = key.split('|')[0] as Kind;
      const shape = shapes.get(kind) ?? SHAPES[kind]().geometry();
      shapes.set(kind, shape);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', shape.getAttribute('position'));
      const base = new Float32Array(lots.length * 4), wall = new Float32Array(lots.length * 3);
      const high = new THREE.InstancedBufferAttribute(new Float32Array(lots.length * 2), 2);
      const look = new THREE.InstancedBufferAttribute(new Float32Array(lots.length * 4), 4);
      const mesh = new THREE.InstancedMesh(geometry, materials[kind === 'round' ? 1 : 0], lots.length);
      const box = new THREE.Box3();
      lots.forEach((lot, k) => {
        const { styles, walls } = LOOKS[city.districts[lot.district].theme];
        const other = (lot.seed * 37.7) % 1, third = (lot.seed * 91.3) % 1;
        base.set([lot.width, lot.depth, lot.seed, pick(styles, other)], k * 4);
        tint.set(pick(walls, third)).offsetHSL(0, 0, (other - 0.5) * 0.08).toArray(wall, k * 3);
        high.setXY(k, SITE, SITE);
        look.setXYZW(k, -1, lot.obsolete ? 1 : 0, lot.face, 0);
        mesh.setMatrixAt(k, place.makeTranslation(lot.x, 0, lot.z));
        box.expandByPoint(new THREE.Vector3(lot.x - 12, 0, lot.z - 12)).expandByPoint(new THREE.Vector3(lot.x + 12, 145, lot.z + 12));
      });
      geometry.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 4));
      geometry.setAttribute('aWall', new THREE.InstancedBufferAttribute(wall, 3));
      geometry.setAttribute('aHigh', high);
      geometry.setAttribute('aLook', look);
      mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.customDepthMaterial = depth;
      this.batches.push({ lots, high, look });
      this.group.add(mesh);
    }
  }

  height(process: number): number {
    return this.from[process] + (this.to[process] - this.from[process]) * dials.uMorph.value;
  }
  /** Where the roof object stands, and how big. */
  roof(lot: Lot): { x: number; y: number; z: number; scale: number } {
    const r = ROOF[this.kinds[lot.process]];
    return { x: lot.x + r.dx * lot.width, y: this.height(lot.process) + r.up, z: lot.z + r.dz * lot.depth, scale: r.scale };
  }

  /** New ranks: every building starts from where it is and grows, or shrinks, to its new height. */
  setRanks(ranks: (number | null | undefined)[]): void {
    for (let k = 0; k < ranks.length; k++) {
      this.from[k] = this.height(k);
      this.to[k] = heightOf(ranks[k] ?? null);
    }
    this.ranks = [...ranks];
    for (const { lots, high, look } of this.batches) {
      lots.forEach((lot, k) => {
        high.setXY(k, this.from[lot.process], this.to[lot.process]);
        look.setX(k, ranks[lot.process] ?? -1);
      });
      high.needsUpdate = look.needsUpdate = true;
    }
    this.progress = 0;
    dials.uMorph.value = 0;
  }

  /** True while heights are changing. */
  update(dt: number): boolean {
    if (this.progress >= 1) return false;
    this.progress = Math.min(1, this.progress + dt / 1.8);
    dials.uMorph.value = 1 - (1 - this.progress) ** 3;
    return true;
  }
}
