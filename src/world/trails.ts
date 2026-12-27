import * as THREE from 'three';
import type { Point } from '../city/route.ts';
import { dials, heat } from './shared.ts';

const TRAIL_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

/** The satnav's line on the road, and the column of light over the building it leads to. */
export class Satnav {
  readonly group = new THREE.Group();
  private readonly line: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly column: THREE.Mesh;

  constructor() {
    this.line = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: { ...dials }, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: TRAIL_VERTEX,
      fragmentShader: `varying vec2 vUv; uniform float uTime; void main() {
        float v = fract((vUv.y - abs(vUv.x) * 1.6) / 5. - uTime * 1.4);
        float a = smoothstep(.5, .56, v) * (1. - smoothstep(.9, .96, v)) * .85 + .22;
        gl_FragColor = vec4(vec3(.05, .8, .68), a * (1. - smoothstep(.85, 1., abs(vUv.x))));${OUT}}`,
    }));
    this.line.frustumCulled = false;
    this.line.renderOrder = 2;
    this.column = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 1, 24, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      uniforms: { ...dials }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: TRAIL_VERTEX,
      fragmentShader: `varying vec2 vUv; uniform float uTime; void main() {
        gl_FragColor = vec4(vec3(.1, 1., .85), (1. - vUv.y) * (.34 + .12 * sin(vUv.y * 40. - uTime * 5.)));${OUT}}`,
    }));
    this.column.scale.y = 420;
    this.column.frustumCulled = false;
    this.group.add(this.line, this.column);
    this.group.visible = false;
  }

  show(path: readonly Point[] | null, goal: Point | null): void {
    this.group.visible = goal !== null;
    if (!goal) return;
    this.column.position.set(goal.x, 0, goal.z);
    const at: number[] = [], uv: number[] = [];
    let along = 0;
    (path ?? []).slice(1).forEach((b, k) => {
      const a = path![k], d = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = (-(b.z - a.z) / d) * 1.1, nz = ((b.x - a.x) / d) * 1.1;
      const corners: [number, number, number, number][] = [[a.x - nx, a.z - nz, -1, along], [a.x + nx, a.z + nz, 1, along], [b.x + nx, b.z + nz, 1, along + d], [b.x - nx, b.z - nz, -1, along + d]];
      for (const c of [0, 1, 2, 0, 2, 3]) { const [x, z, u, v] = corners[c]; at.push(x, 0.09, z); uv.push(u, v); }
      along += d;
    });
    this.line.geometry.dispose();
    this.line.geometry = new THREE.BufferGeometry();
    this.line.geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    this.line.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  }
}

export interface Tie { to: THREE.Vector3; kind: 'supplier' | 'consumer'; /** Share of the score, 0 to 1. */ share: number }

/** Arcs over the roofs, from a building to its suppliers (warm, flowing in) and consumers (blue, flowing out). */
export class Arcs {
  readonly group = new THREE.Group();

  clear(): void {
    for (const o of this.group.children) { (o as THREE.Mesh).geometry.dispose(); ((o as THREE.Mesh).material as THREE.Material).dispose(); }
    this.group.clear();
  }

  show(from: THREE.Vector3, ties: readonly Tie[]): void {
    this.clear();
    for (const { to, kind, share } of ties) {
      const middle = from.clone().add(to).multiplyScalar(0.5);
      middle.y = Math.max(from.y, to.y) + 25 + from.distanceTo(to) * 0.3;
      const [start, end] = kind === 'supplier' ? [to, from] : [from, to];
      const curve = new THREE.QuadraticBezierCurve3(start, middle, end), length = curve.getLength();
      const colour = kind === 'supplier' ? heat(0.35 + 0.65 * Math.sqrt(Math.max(0, share))) : new THREE.Color(0.25, 0.55, 1);
      const material = new THREE.ShaderMaterial({
        uniforms: { ...dials, uColour: { value: colour }, uLength: { value: length } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: TRAIL_VERTEX,
        fragmentShader: `varying vec2 vUv; uniform float uTime, uLength; uniform vec3 uColour; void main() {
          float v = fract(vUv.x * uLength / 34. - uTime * .9);
          gl_FragColor = vec4(uColour * (1. + 1.8 * pow(v, 6.)), .3 + .7 * pow(v, 4.));${OUT}}`,
      });
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.6 + 2.8 * Math.sqrt(Math.max(0, share)), 6), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      this.group.add(mesh);
    }
  }
}
