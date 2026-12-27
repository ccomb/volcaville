import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** One set of dials for every shader. */
export const dials = {
  uTime: { value: 0 },
  /** 0 by day, 1 by night. */
  uNight: { value: 0 },
  /** 0: the town. 1: everything grey but the scores. */
  uVision: { value: 0 },
  /** Buildings on their way from their former height (0) to the new one (1). */
  uMorph: { value: 1 },
};

const HEAT: [number, string][] = [[0, '#2f6690'], [0.35, '#3aa6a0'], [0.6, '#f0d35b'], [0.82, '#ec8a3a'], [1, '#cf302c']];
/** Low to high, the one colour scale of the game: buildings, doors, floor bands, map. */
export function heat(rank: number): THREE.Color {
  const at = Math.min(1, Math.max(0, rank));
  const k = Math.max(1, HEAT.findIndex(([stop]) => stop >= at));
  const [a, low] = HEAT[k - 1], [b, high] = HEAT[k];
  return new THREE.Color(low).lerp(new THREE.Color(high), (at - a) / (b - a));
}
export const HEAT_GLSL = /* glsl */ `
vec3 heat(float t) {
  const vec3 a = vec3(.028,.133,.279), b = vec3(.042,.381,.352), c = vec3(.871,.651,.105), d = vec3(.831,.254,.042), e = vec3(.624,.030,.025);
  t = clamp(t, 0., 1.);
  return t < .35 ? mix(a, b, t / .35) : t < .6 ? mix(b, c, (t - .35) / .25) : t < .82 ? mix(c, d, (t - .6) / .22) : mix(d, e, (t - .82) / .18);
}`;

export const NOISE_GLSL = /* glsl */ `
float hash1(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return .5 * vnoise(p) + .25 * vnoise(p * 2.03 + 7.1) + .125 * vnoise(p * 4.1 + 3.7) + .0625 * vnoise(p * 8.3 + 1.3); }`;

/** For the models of assets/models.py: the colour's alpha says plain (1), tinted (0.5) or glowing (0). */
export function painted(walking = false): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, dials);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aTint; varying vec3 vTint; uniform float uTime;`)
      .replace('#include <color_vertex>', 'vColor = color; vTint = aTint;');
    if (walking) shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      vec3 transformed = position;
      float step_ = uTime * 7. + instanceMatrix[3].x * .9 + instanceMatrix[3].z * .9;
      float swing = sin(step_) * sign(position.x) * (abs(position.x) > .2 ? -.5 : .55);
      float hip = abs(position.x) > .2 ? 1.4 : .86;
      if (position.y < hip && (position.y < .86 || abs(position.x) > .2)) transformed.z += (hip - position.y) * swing;
      transformed.y += abs(cos(step_)) * .04;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint; uniform float uNight; uniform float uVision;')
      .replace('#include <color_fragment>', `
        float glows = 1. - step(.25, vColor.a), tinted = step(.25, vColor.a) * (1. - step(.75, vColor.a));
        diffuseColor.rgb *= vColor.rgb * mix(vec3(1.), vTint, tinted);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))) * .5, uVision * .8);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * glows * (.12 + uNight * 2.2);');
  };
  material.customProgramCacheKey = () => `painted${walking}`;
  return material;
}

export type Models = Map<string, THREE.BufferGeometry>;
export async function loadModels(): Promise<Models> {
  const { scene } = await new GLTFLoader().loadAsync(new URL('../../assets/models.glb', import.meta.url).href);
  const models: Models = new Map();
  scene.traverse((o) => { if (o instanceof THREE.Mesh) models.set(o.name, o.geometry); });
  return models;
}

const PLAIN = new THREE.Color(1, 1, 1);
const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const where = new THREE.Vector3(), size = new THREE.Vector3();

/** Many copies of the models, listed anew each frame: begin, add, end. Only what is near is ever listed. */
export class Crowd {
  readonly group = new THREE.Group();
  private meshes = new Map<string, THREE.InstancedMesh>();
  private readonly material = painted();
  private readonly walking = painted(true);
  private models: Models;
  private capacity: number;
  private shadows: boolean;

  constructor(models: Models, capacity: number, shadows = true) {
    this.models = models;
    this.capacity = capacity;
    this.shadows = shadows;
  }

  begin(): void { for (const mesh of this.meshes.values()) mesh.count = 0; }

  add(model: string, x: number, y: number, z: number, yaw: number, scale = 1, tint: THREE.Color = PLAIN, tilt?: THREE.Quaternion): void {
    const mesh = this.meshes.get(model) ?? this.make(model);
    if (mesh.count >= this.capacity) return;
    turn.setFromAxisAngle(UP, yaw);
    if (tilt) turn.multiply(tilt);
    matrix.compose(where.set(x, y, z), turn, size.setScalar(scale));
    const k = mesh.count++;
    matrix.toArray(mesh.instanceMatrix.array as Float32Array, k * 16);
    tint.toArray((mesh.geometry.getAttribute('aTint') as THREE.InstancedBufferAttribute).array as Float32Array, k * 3);
  }

  end(): void {
    for (const mesh of this.meshes.values()) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      const tint = mesh.geometry.getAttribute('aTint') as THREE.InstancedBufferAttribute;
      for (const [attribute, n] of [[mesh.instanceMatrix, 16], [tint, 3]] as const) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, mesh.count * n);
        attribute.needsUpdate = true;
      }
    }
  }

  private make(model: string): THREE.InstancedMesh {
    const source = this.models.get(model);
    if (!source) throw new Error(`models.glb holds no "${model}"`);
    const geometry = source.clone();
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
    tint.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aTint', tint);
    const mesh = new THREE.InstancedMesh(geometry, model === 'person' ? this.walking : this.material, this.capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = this.shadows;
    mesh.receiveShadow = this.shadows;
    mesh.count = 0;
    this.meshes.set(model, mesh);
    this.group.add(mesh);
    return mesh;
  }
}
