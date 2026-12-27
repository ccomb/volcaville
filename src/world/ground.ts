import * as THREE from 'three';
import { PER_ROW, PITCH_X, PITCH_Z, type City } from '../city/plan.ts';
import type { Theme } from '../city/themes.ts';
import { dials, NOISE_GLSL } from './shared.ts';
import { SEA, type Terrain } from './terrain.ts';

const SOIL: Partial<Record<Theme, number>> = { farm: 2, wood: 2, food: 1, waste: 1, water: 2, construction: 1 };

/** One texel per block: is it built, on what soil, which of its lots are taken. The shader draws every
 * street, kerb and crossing from it, so roads cost no geometry. */
function blockMap(city: City): { map: THREE.DataTexture; min: THREE.Vector2; size: THREE.Vector2 } {
  const is = city.cells.map((c) => c.i), js = city.cells.map((c) => c.j);
  const i0 = Math.min(0, ...is), j0 = Math.min(0, ...js);
  const w = Math.max(0, ...is) - i0 + 1, h = Math.max(0, ...js) - j0 + 1;
  const data = new Uint8Array(w * h * 4);
  for (const c of city.cells) {
    const at = ((c.j - j0) * w + (c.i - i0)) * 4;
    const taken = c.lots.reduce((bits, lot, k) => (lot ? bits | (1 << k) : bits), 0);
    data.set([255, SOIL[city.districts[c.district].theme] ?? 0, taken & 31, taken >> PER_ROW], at);
  }
  const map = new THREE.DataTexture(data, w, h);
  map.needsUpdate = true;
  return { map, min: new THREE.Vector2(i0, j0), size: new THREE.Vector2(w, h) };
}

const GROUND = /* glsl */ `
varying vec3 vAt;
uniform sampler2D uCells; uniform vec2 uCellMin, uCellSize;
uniform float uVolcano, uRadius, uSummit, uNight, uVision, uTime;
${NOISE_GLSL}
const vec2 PITCH = vec2(${PITCH_X.toFixed(1)}, ${PITCH_Z.toFixed(1)});
vec4 block(vec2 c) {
  vec2 q = c - uCellMin;
  return any(lessThan(q, vec2(0.))) || any(greaterThanEqual(q, uCellSize)) ? vec4(0.) : floor(texelFetch(uCells, ivec2(q + .5), 0) * 255. + .5);
}
float stroke(float d, float half_, float w) { return 1. - smoothstep(half_ - w, half_ + w, abs(d)); }
`;
const GROUND_COLOUR = /* glsl */ `
  vec2 p = vAt.xz;
  float r = length(p), px = length(fwidth(p)) * .55;
  float far = smoothstep(.25, 1.2, px);
  float n = fbm(p * .021), fine = mix(vnoise(p * 1.7), .5, far), mid = vnoise(p * .23);
  vec3 grass = mix(vec3(.075, .13, .032), vec3(.19, .24, .07), n * 1.35) * (.72 + .3 * fine + .25 * mid);
  vec3 col = grass, light = vec3(0.);
  float rough = .96;
  float beach = smoothstep(uRadius + 18., uRadius + 62., r + 45. * (n - .5));
  col = mix(col, vec3(.60, .47, .30) * (.8 + .25 * fine + .15 * mid) * (vAt.y < -.8 ? .55 : 1.), beach);
  if (r < uVolcano) {
    float t = vAt.y / uSummit, steep = 1. - normalize(cross(dFdx(vAt), dFdy(vAt))).y;
    vec3 rock = mix(vec3(.055, .045, .045), vec3(.19, .13, .10), n * 1.2) * (.7 + .5 * mid);
    col = mix(col, rock, smoothstep(.24, .42, t + (n - .45) * .55 + steep * .25));
    float seam = 1. - abs(2. * vnoise(vec2(atan(p.y, p.x) * 9., r * .012 + 3.)) - 1.);
    float flow = smoothstep(.93, 1., seam) * smoothstep(.5, .95, t);
    light += vec3(3.2, .55, .06) * flow * (.55 + .45 * vnoise(vec2(r * .09 + uTime * .5, 1.))) * (.45 + uNight);
  }
  vec2 c = floor(p / PITCH + .5), q = p - c * PITCH, s = sign(q), d = PITCH * .5 - abs(q);
  vec4 here = block(c), sideX = block(c + vec2(s.x, 0.)), sideZ = block(c + vec2(0., s.y)), corner = block(c + s);
  bool inV = d.x < 7., inH = d.y < 7.;
  float road = (inV && inH ? max(max(here.r, sideX.r), max(sideZ.r, corner.r)) : inV ? max(here.r, sideX.r) : inH ? max(here.r, sideZ.r) : 0.) / 255.;
  if (road > .5) {
    col = vec3(.052, .054, .058) * (.82 + .35 * fine + .35 * n);
    rough = .62 + .3 * mid;
    float white = 0.;
    if (!inH) {
      white = stroke(d.x, .08, px) * step(.45, fract(p.y / 7.)) * step(12., d.y) + stroke(d.x - 6.3, .07, px);
      white += step(7.8, d.y) * step(d.y, 11.) * step(d.x, 6.) * stroke(fract(d.x / 1.25) - .5, .24, px / 1.25);
    } else if (!inV) {
      white = stroke(d.y, .08, px) * step(.45, fract(p.x / 7.)) * step(12., d.x) + stroke(d.y - 6.3, .07, px);
      white += step(7.8, d.x) * step(d.x, 11.) * step(d.y, 6.) * stroke(fract(d.y / 1.25) - .5, .24, px / 1.25);
    }
    col = mix(col, vec3(.62), clamp(white, 0., 1.) * .75 * (.7 + .3 * fine));
  } else if (here.r > .5) {
    float edge = min(d.x, d.y);
    if (edge < 11.) {
      vec2 tile = abs(fract(p * .8) - .5);
      col = vec3(.30, .285, .265) * (.86 + .2 * fine) * (1. - .22 * smoothstep(.44, .5, max(tile.x, tile.y)) * (1. - far));
      col = mix(col, vec3(.46, .45, .43), step(edge, 7.35));
      rough = .85;
    } else {
      float lot = floor(q.x / 22. + 2.5);
      float row = q.y < 0. ? here.b : here.a;
      bool taken = mod(floor(row / exp2(lot)), 2.) > .5 && abs(q.x) < 55.;
      if (taken) col = here.g < .5 ? vec3(.15, .15, .155) * (.8 + .4 * fine) : here.g < 1.5 ? vec3(.27, .235, .19) * (.75 + .5 * fine) : grass * 1.1;
      else col = mix(grass * 1.25, vec3(.42, .36, .26), stroke(q.x - (lot - 2.) * 22. - 5. * sin(q.y * .22), .9, .25));
    }
  }
  if (max(road, here.r) > .5 && uNight > .01) { // street lamps stand where the plan says: their light needs no lamp here
    vec2 a = abs(q);
    float pool = exp(-dot(a - vec2(33., 28.), a - vec2(33., 28.)) / 52.) + exp(-dot(a - vec2(60., 0.), a - vec2(60., 0.)) / 52.);
    light += col * vec3(1., .66, .34) * pool * 7. * uNight * step(.5, here.r);
  }
  float grey = dot(col, vec3(.3, .6, .1));
  col = mix(col, vec3(.35, .5, .6) * grey * .55, uVision * .88);
  diffuseColor.rgb = col;`;

export function makeGround(city: City, terrain: Terrain): THREE.Mesh {
  const { volcano, radius, rim } = terrain, turns = 288;
  const stops = [
    ...Array.from({ length: 9 }, (_, k) => (k / 8) * rim),
    ...Array.from({ length: 84 }, (_, k) => rim + ((k + 1) / 84) * (volcano - rim)),
    radius,
    ...Array.from({ length: 34 }, (_, k) => radius + 10 + k * 10),
    radius + 900,
  ];
  const at: number[] = [], index: number[] = [];
  for (const r of stops) for (let k = 0; k <= turns; k++) {
    const a = (k / turns) * Math.PI * 2, x = r * Math.cos(a), z = r * Math.sin(a);
    at.push(x, terrain.height(x, z), z);
  }
  for (let i = 0; i + 1 < stops.length; i++) for (let k = 0; k < turns; k++) {
    const a = i * (turns + 1) + k, b = a + turns + 1;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();

  const { map, min, size } = blockMap(city);
  const material = new THREE.MeshStandardMaterial({ roughness: 1 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, dials, {
      uCells: { value: map }, uCellMin: { value: min }, uCellSize: { value: size },
      uVolcano: { value: volcano }, uRadius: { value: radius }, uSummit: { value: terrain.summit },
    });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${GROUND}`)
      .replace('#include <color_fragment>', GROUND_COLOUR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += light;');
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

export function makeSea(terrain: Terrain, sky: { direction: THREE.Vector3; horizon: THREE.Color; sunColour: THREE.Color }, fog: THREE.FogExp2): THREE.Mesh {
  const geometry = new THREE.RingGeometry(terrain.radius * 0.98, 14000, 96, 12);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...dials, uSun: { value: sky.direction }, uHorizon: { value: sky.horizon }, uSunColour: { value: sky.sunColour },
      uFog: { value: fog }, uShore: { value: terrain.radius } },
    vertexShader: 'varying vec3 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      varying vec3 vAt; uniform float uTime, uNight, uVision, uShore; uniform vec3 uSun, uHorizon, uSunColour;
      uniform struct { vec3 color; float density; } uFog;
      ${NOISE_GLSL}
      float wave(vec2 p) { return vnoise(p * .11 + uTime * .22) + .5 * vnoise(p * .31 - uTime * .31) + .22 * vnoise(p * .9 + uTime * .5); }
      void main() {
        vec3 v = cameraPosition - vAt; float dist = length(v); v /= dist;
        float e = .6 + dist * .004, calm = 1. / (1. + dist * .0035);
        float a = wave(vAt.xz), bx = wave(vAt.xz + vec2(e, 0.)), bz = wave(vAt.xz + vec2(0., e));
        vec3 n = normalize(vec3((a - bx) * 1.1 * calm, e, (a - bz) * 1.1 * calm));
        float fresnel = .03 + .97 * pow(1. - max(dot(n, v), 0.), 5.);
        vec3 deep = mix(vec3(.012, .09, .13), vec3(.004, .012, .028), uNight);
        float shore = 1. - smoothstep(uShore + 90., uShore + 330., length(vAt.xz));
        deep = mix(deep, vec3(.05, .28, .29) * (1. - .85 * uNight), shore * .75);
        vec3 col = mix(deep, uHorizon * .85, fresnel);
        vec3 h = normalize(v + (uSun.y > -.05 ? uSun : -uSun));
        col += uSunColour * pow(max(dot(n, h), 0.), 260.) * mix(3.5, .6, uNight);
        col = mix(col, vec3(dot(col, vec3(.33))) * .5, uVision * .8);
        float f = 1. - exp(-uFog.density * uFog.density * dist * dist);
        gl_FragColor = vec4(mix(col, uFog.color, f), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = SEA;
  mesh.frustumCulled = false;
  return mesh;
}

export function makeLava(terrain: Terrain): THREE.Mesh {
  const geometry = new THREE.CircleGeometry(terrain.rim * 0.93, 48);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...dials },
    vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */ `
      varying vec2 vP; uniform float uTime; ${NOISE_GLSL}
      void main() {
        vec2 p = vP * .07; p += .8 * vec2(fbm(p + uTime * .06), fbm(p.yx - uTime * .05));
        float crust = smoothstep(.36, .62, fbm(p * 1.6 + uTime * .02));
        gl_FragColor = vec4(mix(vec3(6., 1.5, .18), vec3(.35, .05, .015), crust), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = terrain.lava;
  return mesh;
}
