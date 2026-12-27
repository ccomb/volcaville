import * as THREE from 'three';
import { dials, NOISE_GLSL } from './shared.ts';

type Tone = { zenith: THREE.Color; horizon: THREE.Color; sun: THREE.Color; power: number };
const tone = (zenith: string, horizon: string, sun: string, power: number): Tone =>
  ({ zenith: new THREE.Color(zenith), horizon: new THREE.Color(horizon), sun: new THREE.Color(sun), power });
/** By height of the sun (its sine). */
const TONES: [number, Tone][] = [
  [-0.35, tone('#070d22', '#1c2a4a', '#8fabe6', 1.25)],
  [-0.12, tone('#101b3c', '#3f3f66', '#8fabe6', 0.8)],
  [0.0, tone('#2b4676', '#e08a5a', '#ff8a4a', 0.9)],
  [0.16, tone('#3d74b4', '#f3c79a', '#ffb869', 4.4)],
  [0.45, tone('#2f73bd', '#c3deee', '#fff0d8', 5.2)],
  [1.0, tone('#2a6cba', '#c9e2f2', '#fffaf0', 5.4)],
];

const DOME = /* glsl */ `
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uSunColour, uSun;
uniform float uTime, uNight, uDisc, uVision;
${NOISE_GLSL}
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.);
  vec3 col = mix(uHorizon, uZenith, pow(up, .55));
  float toSun = max(dot(d, uSun), 0.);
  float low = 1. - smoothstep(.0, .5, abs(uSun.y));
  col += uSunColour * (pow(toSun, 6.) * .16 * low + pow(toSun, 48.) * .22) * (1. - uNight);
  if (d.y > .0) {
    vec2 sky = d.xz / (d.y + .12);
    float veil = smoothstep(.0, .22, d.y);
    float c = fbm(sky * 1.1 + uTime * .004), c2 = fbm(sky * 1.1 + uTime * .004 + uSun.xz * .12);
    float cloud = smoothstep(.44, .74, c) * veil;
    vec3 lit = mix(uHorizon, uSunColour, .55) * (1.05 + 1.5 * clamp(c - c2, -.2, .3)) ;
    col = mix(col, mix(lit, uZenith * .6 + .02, uNight), cloud * mix(.85, .5, uNight));
    vec2 cell = floor(d.xz / (d.y + .35) * 210.);
    float star = step(.9965, hash1(cell)) * veil * (.5 + .5 * sin(uTime * 2. + hash1(cell + 3.) * 40.));
    col += star * uNight * (1. - cloud) * 1.3;
  }
  col += uDisc * (uSunColour * smoothstep(.9994, .9997, dot(d, uSun)) * 14. * (1. - uNight)
    + vec3(.85, .9, 1.) * smoothstep(.9993, .9996, dot(d, vec3(-uSun.x, -uSun.y, -uSun.z))) * 2.2 * uNight);
  col = mix(col, mix(vec3(.035, .07, .10), vec3(.008, .016, .03), pow(up, .5)), uVision * .94);
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const DARK = new THREE.Color(0.035, 0.07, 0.1);

export class Sky {
  /** Hours, 0 to 24. */
  hour = 16.3;
  readonly sun = new THREE.DirectionalLight();
  readonly ambient = new THREE.HemisphereLight();
  readonly direction = new THREE.Vector3();
  readonly horizon = new THREE.Color();
  readonly sunColour = new THREE.Color();
  private readonly uniforms;
  private readonly dome: THREE.Mesh;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly studio = new THREE.Scene();
  private scene: THREE.Scene;
  private baked = -99;
  private map: THREE.WebGLRenderTarget | null = null;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadowSize: number) {
    this.scene = scene;
    this.uniforms = {
      uTime: dials.uTime, uNight: dials.uNight, uVision: dials.uVision, uDisc: { value: 1 }, uSun: { value: this.direction },
      uZenith: { value: new THREE.Color() }, uHorizon: { value: this.horizon }, uSunColour: { value: this.sunColour },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
      fragmentShader: DOME,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), material);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.studio.add(new THREE.Mesh(this.dome.geometry, material));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.12;
    const box = this.sun.shadow.camera, reach = 170;
    box.left = box.bottom = -reach; box.right = box.top = reach; box.near = 1; box.far = 900;
    scene.add(this.dome, this.sun, this.sun.target, this.ambient);
    scene.fog = new THREE.FogExp2(0xffffff, 0.00017);
  }

  update(focus: THREE.Vector3): void {
    const a = ((this.hour - 6) / 12) * Math.PI; // up at 6, down at 18
    this.direction.set(Math.cos(a) * 0.86, Math.sin(a), -0.5 - 0.1 * Math.cos(a)).normalize();
    const up = this.direction.y;
    const k = Math.min(TONES.length - 1, Math.max(1, TONES.findIndex(([h]) => h >= up)));
    const [from, x] = TONES[k - 1], [to, y] = TONES[k];
    const t = Math.min(1, Math.max(0, (up - from) / (to - from)));
    this.uniforms.uZenith.value.lerpColors(x.zenith, y.zenith, t);
    this.horizon.lerpColors(x.horizon, y.horizon, t);
    this.sunColour.lerpColors(x.sun, y.sun, t);
    dials.uNight.value = 1 - THREE.MathUtils.smoothstep(up, -0.14, 0.06);

    // By night the same lamp is the moon, across the sky.
    const moon = up < -0.05;
    this.sun.color.copy(this.sunColour);
    this.sun.intensity = (x.power + (y.power - x.power) * t) * Math.min(1, Math.abs(up + 0.05) * 12 + 0.05);
    this.sun.position.copy(this.direction).multiplyScalar(moon ? -420 : 420).setY(Math.max(60, Math.abs(this.direction.y) * 420));
    // Shadows follow the walker by whole texels, or their edges would crawl.
    const texel = 340 / this.sun.shadow.mapSize.x * 8;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.add(this.sun.target.position);
    this.ambient.color.copy(this.uniforms.uZenith.value).lerp(this.horizon, 0.5);
    this.ambient.groundColor.set('#6d655c').multiplyScalar(1 - 0.8 * dials.uNight.value);
    const dim = 1 - 0.75 * dials.uVision.value;
    this.sun.intensity *= dim;
    this.ambient.intensity = (0.4 + 2.2 * dials.uNight.value) * dim;
    this.scene.environmentIntensity = (0.5 + 0.9 * dials.uNight.value) * dim;
    (this.scene.fog as THREE.FogExp2).color.copy(this.horizon).lerp(DARK, dials.uVision.value * 0.94);

    if (Math.abs(this.hour - this.baked) > 0.2) { // glass reflects the sky, taken again as the light changes
      this.baked = this.hour;
      this.uniforms.uDisc.value = 0;
      const next = this.pmrem.fromScene(this.studio, 0.02);
      this.uniforms.uDisc.value = 1;
      this.scene.environment = next.texture;
      this.map?.dispose();
      this.map = next;
    }
  }
}
