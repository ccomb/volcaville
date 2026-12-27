import * as THREE from 'three';
import { dials, NOISE_GLSL } from './shared.ts';

export interface Chimney { x: number; y: number; z: number; size: number; rise: number; life: number; dark: number; puffs: number }

/** Puffs live in the shader: where one is depends only on the time and on its chimney. */
export class Smoke {
  readonly mesh: THREE.InstancedMesh;
  private readonly from: THREE.InstancedBufferAttribute;
  private readonly kind: THREE.InstancedBufferAttribute;
  private readonly max: number;
  readonly light = { value: new THREE.Color() };

  constructor(max: number) {
    this.max = max;
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.from = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    geometry.setAttribute('aFrom', this.from);
    geometry.setAttribute('aKind', this.kind);
    const material = new THREE.ShaderMaterial({
      uniforms: { ...dials, uLight: this.light }, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aFrom, aKind; uniform float uTime; varying vec2 vUv; varying vec3 vAge;
        void main() {
          float age = fract(uTime / aKind.z + aFrom.w), turn = floor(uTime / aKind.z + aFrom.w) + aFrom.w * 77.;
          vec3 p = aFrom.xyz + vec3(age * age * .9 + .06 * sin(turn * 3.), age, age * age * .35 + .06 * cos(turn * 5.)) * aKind.y;
          float size = aKind.x * (.3 + 1.9 * age), a = turn + age * .6;
          vec4 v = viewMatrix * vec4(p, 1.);
          v.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * size;
          vUv = uv - .5; vAge = vec3(age, turn, aKind.w);
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vAge; uniform vec3 uLight; uniform float uNight; ${NOISE_GLSL}
        void main() {
          float n = fbm(vUv * 4. + vAge.y), d = length(vUv) * 2.;
          float a = smoothstep(1., .25, d + (n - .45) * .9) * smoothstep(0., .08, vAge.x) * pow(1. - vAge.x, 1.4) * .5;
          if (a < .004) discard;
          vec3 col = uLight * mix(vec3(.85), vec3(.2, .19, .18), vAge.z) * (.75 + .6 * n);
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.count = 0;
  }

  set(chimneys: Iterable<Chimney>): void {
    let n = 0;
    for (const c of chimneys) for (let k = 0; k < c.puffs && n < this.max; k++, n++) {
      this.from.setXYZW(n, c.x, c.y, c.z, k / c.puffs + ((c.x * 0.37 + c.z * 0.11) % 1));
      this.kind.setXYZW(n, c.size, c.rise, c.life, c.dark);
    }
    this.mesh.count = n;
    this.from.needsUpdate = this.kind.needsUpdate = true;
  }
}
