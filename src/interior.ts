import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Emblem, Theme } from './city/themes.ts';
import { THEME_COLOURS } from './city/themes.ts';
import type { Category, Line, Visit } from './engine.ts';
import { figure, percent, unitOf } from './format.ts';
import { categoryName, current, t } from './i18n.ts';
import type { Block, Ground } from './player.ts';
import { dials, heat, painted, type Models, NOISE_GLSL } from './world/shared.ts';
import { Board, FONT, wrap } from './world/signs.ts';

/** Half the hall's width; where the score's pedestal stands; distance between two doors. */
const HALF = 12, HEART = 11, PITCH = 6.4, FIRST = 20, TOP = 9.5;
const MOST_DOORS = 12, MOST_VATS = 9;

export interface Portal { kind: 'supplier' | 'consumer' | 'exit'; processId: string; name: string; x: number; z: number; yaw: number; share: number | null }

const shareOf = (line: Line, category: Category): number => line.shares.get(category.id)?.share ?? 0;

/** Which lines become doors, which become vats: heaviest first. */
export function arrange(visit: Visit, category: Category): { doors: Line[]; vats: Line[]; rest: number; onSite: number } {
  const heavier = (a: Line, b: Line): number => Math.abs(shareOf(b, category)) - Math.abs(shareOf(a, category));
  const direct = (l: Line): boolean => l.kind === 'emission' || l.kind === 'resource';
  const all = visit.lines.filter((l) => !direct(l) && l.processId !== null).sort(heavier);
  const onSite = visit.lines.filter(direct);
  const sum = (lines: Line[]): number => lines.reduce((s, l) => s + shareOf(l, category), 0);
  return {
    doors: all.slice(0, MOST_DOORS), vats: onSite.filter((l) => shareOf(l, category) !== 0).sort(heavier).slice(0, MOST_VATS),
    rest: sum(all.slice(MOST_DOORS)) + sum(visit.lines.filter((l) => !direct(l) && l.processId === null)), onSite: sum(onSite),
  };
}

/** Inside a building: one process, its score in the middle, where it comes from all around. */
export class Hall {
  readonly scene = new THREE.Scene();
  readonly portals: Portal[] = [];
  readonly ground: Ground;
  readonly visit: Visit;
  private readonly blocks: Block[] = [];
  private readonly trash: { dispose(): void }[] = [];
  private readonly heart = new THREE.Group();
  private readonly length: number;

  constructor(models: Models, env: THREE.Texture, visit: Visit, category: Category, look: { theme: Theme; emblem: Emblem; tint: THREE.Color; rank: number | null; themeOf(id: string): Theme }) {
    this.visit = visit;
    const plan = arrange(visit, category);
    const consumers = visit.consumers.slice(0, 5);
    this.length = FIRST + Math.max(3, plan.doors.length, plan.vats.length) * PITCH + 8;
    const colour = new THREE.Color(THEME_COLOURS[look.theme]);
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.5;
    this.scene.background = new THREE.Color('#0b1117');
    this.scene.fog = new THREE.Fog('#0b1117', 40, 130);
    this.room(colour);
    this.score(models, visit, category, look, plan.onSite);

    // Bands on the floor share a trunk that ends at the pedestal: its full width is the whole score.
    const total = Math.max(100, plan.doors.concat(plan.vats).reduce((s, l) => s + Math.abs(shareOf(l, category)), Math.abs(plan.rest)));
    const TRUNK = 5.4, wide = (share: number): number => (Math.abs(share) / total) * TRUNK;
    let left = -TRUNK / 2, right = TRUNK / 2;
    plan.doors.forEach((line, k) => {
      const share = shareOf(line, category), z = FIRST + k * PITCH;
      this.door('supplier', line.processId!, line.name, -HALF + 0.9, z, Math.PI / 2 + 0.5, share, look.themeOf(line.processId!), k,
        [`${figure(line.amount, current())} ${unitOf(line.unit)}`, line.place].filter(Boolean).join(' · '));
      const w = wide(share);
      if (w > 0.004) this.band(-HALF + 2.2, z, left + w / 2, Math.max(0.05, w), share);
      left += w;
    });
    plan.vats.forEach((line, k) => {
      const share = shareOf(line, category), z = FIRST + k * PITCH;
      this.vat(line, z, share, k);
      const w = wide(share);
      if (w > 0.004) this.band(HALF - 2.6, z, right - w / 2, Math.max(0.05, w), share);
      right -= w;
    });
    const rest = wide(plan.rest);
    if (rest > 0.02) {
      this.band(null, this.length - 5, left + rest / 2, rest, plan.rest);
      this.board(4.4, 1.3, left + rest / 2, 0.75, this.length - 5.4, Math.PI, (b) => text(b, [[percent(plan.rest, current()), 74, '#ffffff', 800], [t('others'), 36, '#9fd8d0', 600]]));
    }
    if (!plan.vats.length) this.board(6, 2.2, HALF - 0.9, 3, FIRST + 2, -Math.PI / 2 - 0.4, (b) => text(b, [[t('onSite'), 48, '#ffffff', 700], [t('nothingOnSite'), 32, '#9fb4c4', 400]]));

    const n = visit.consumerCount;
    this.board(13, 1.7, 0, 7.4, this.length - 0.3, Math.PI, (b) => text(b, [[n > 1 ? t('usedBy', { n: n.toLocaleString(current()) }) : n === 1 ? t('usedByOne') : t('usedByNone'), 62, '#bcd6ff', 600]]), 1024);
    consumers.forEach((c, k) => this.door('consumer', c.processId, c.name, (k - (consumers.length - 1) / 2) * 4.7, this.length - 0.6, Math.PI, null, look.themeOf(c.processId), k, c.location, 4.3));

    this.door('exit', visit.processId, t('exit'), 0, 0.3, 0, null, look.theme, 0, '');
    this.ground = { height: () => 0, blocks: () => this.blocks };
  }

  private keep<T extends { dispose(): void }>(thing: T): T { this.trash.push(thing); return thing; }
  private solid(x0: number, x1: number, z0: number, z1: number, top = 99): void { this.blocks.push({ x0, x1, z0, z1, top }); }

  private room(colour: THREE.Color): void {
    const L = this.length;
    this.solid(-HALF - 9, -HALF, -9, L + 9); this.solid(HALF, HALF + 9, -9, L + 9);
    this.solid(-HALF, HALF, -9, 0); this.solid(-HALF, HALF, L, L + 9);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0): void => {
      const mesh = new THREE.Mesh(this.keep(geometry), material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      this.scene.add(mesh);
    };
    const floor = this.keep(new THREE.MeshStandardMaterial({ color: '#2b3138', roughness: 0.5, metalness: 0.2 }));
    floor.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vF;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF = uv * vec2(24., ' + L.toFixed(1) + ');');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vF;${NOISE_GLSL}`).replace('#include <color_fragment>', `
        float grain = fbm(vF * 1.3); vec2 slab = abs(fract(vF / 3.) - .5);
        diffuseColor.rgb *= .8 + .5 * grain; diffuseColor.rgb *= 1. - .5 * smoothstep(.492, .498, max(slab.x, slab.y));`);
    };
    const wall = this.keep(new THREE.MeshStandardMaterial({ color: colour.clone().lerp(new THREE.Color('#2a333c'), 0.55), roughness: 0.85 }));
    const dark = this.keep(new THREE.MeshStandardMaterial({ color: '#1a2027', roughness: 0.7, metalness: 0.3 }));
    const strip = this.keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.35, 1.12) }));
    const accent = this.keep(new THREE.MeshBasicMaterial({ color: colour.clone().multiplyScalar(1.6) }));
    add(new THREE.PlaneGeometry(2 * HALF, L), floor, 0, 0, L / 2, -Math.PI / 2);
    add(new THREE.PlaneGeometry(2 * HALF, L), dark, 0, TOP, L / 2, Math.PI / 2);
    add(new THREE.PlaneGeometry(L, TOP), wall, -HALF, TOP / 2, L / 2, 0, Math.PI / 2);
    add(new THREE.PlaneGeometry(L, TOP), wall, HALF, TOP / 2, L / 2, 0, -Math.PI / 2);
    add(new THREE.PlaneGeometry(2 * HALF, TOP), wall, 0, TOP / 2, 0);
    add(new THREE.PlaneGeometry(2 * HALF, TOP), wall, 0, TOP / 2, L, 0, Math.PI);
    for (let z = FIRST - PITCH / 2; z < L - 3; z += PITCH) {
      for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.5, TOP, 0.7), dark, s * (HALF - 0.25), TOP / 2, z);
      add(new THREE.BoxGeometry(2 * HALF, 0.5, 0.5), dark, 0, TOP - 0.25, z);
      for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.22, 0.06, PITCH - 1.4), strip, s * 5, TOP - 0.1, z + PITCH / 2);
    }
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.22, 0.06, FIRST - 6), strip, s * 5, TOP - 0.1, FIRST / 2 - 1);
      add(new THREE.BoxGeometry(0.06, 0.12, L), accent, s * (HALF - 0.04), 0.1, L / 2);
      add(new THREE.BoxGeometry(0.06, 0.08, L), accent, s * (HALF - 0.04), TOP - 1.2, L / 2);
    }
    this.scene.add(new THREE.HemisphereLight('#dfe9f2', '#3a3632', 0.9));
    for (let z = 5, k = 0; z < L && k < 5; z += Math.max(18, L / 5), k++) {
      const lamp = new THREE.PointLight('#ffe6c4', 70, 40, 1.7);
      lamp.position.set(0, TOP - 1.4, z);
      this.scene.add(lamp);
    }
  }

  /** The pedestal, what the process makes, and its score overhead. */
  private score(models: Models, visit: Visit, category: Category, look: { emblem: Emblem; tint: THREE.Color; rank: number | null }, onSite: number): void {
    const lang = current(), own = visit.scores.find((s) => s.id === category.id);
    const hot = look.rank === null ? new THREE.Color('#5c6a76') : heat(look.rank);
    const base = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(3.1, 3.4, 0.7, 48)), this.keep(new THREE.MeshStandardMaterial({ color: '#20282f', roughness: 0.35, metalness: 0.5 })));
    const ring = new THREE.Mesh(this.keep(new THREE.TorusGeometry(3.12, 0.07, 8, 64)), this.keep(new THREE.MeshBasicMaterial({ color: hot.clone().multiplyScalar(2.2) })));
    ring.rotation.x = Math.PI / 2;
    base.position.set(0, 0.35, HEART);
    ring.position.set(0, 0.72, HEART);
    this.scene.add(base, ring);
    this.solid(-3.2, 3.2, HEART - 3.2, HEART + 3.2, 0.7);

    const show = (name: string, y = 0, z = 0): THREE.Mesh => {
      const geometry = this.keep(models.get(name)!.clone()), count = geometry.getAttribute('position').count;
      geometry.setAttribute('aTint', new THREE.Float32BufferAttribute(new Float32Array(count * 3).map((_, k) => look.tint.toArray()[k % 3]), 3));
      const mesh = new THREE.Mesh(geometry, this.keep(painted()));
      mesh.position.set(0, y, z);
      this.heart.add(mesh);
      return mesh;
    };
    show(look.emblem);
    if (look.emblem === 'turbine') show('rotor', 15.8, 1.25);
    const box = new THREE.Box3().setFromObject(this.heart), size = box.getSize(new THREE.Vector3());
    this.heart.scale.setScalar(Math.min(4.4 / size.y, 5.2 / Math.hypot(size.x, size.z)));
    this.heart.position.set(0, 0.72, HEART);
    this.scene.add(this.heart);
    const spot = new THREE.SpotLight('#fff4e0', 75, 22, 0.6, 0.6, 1.8);
    spot.position.set(-4, TOP - 0.4, HEART - 6);
    spot.target = this.heart;
    this.scene.add(spot);

    this.board(13, 3.35, 0, 7.45, HEART + 3.4, Math.PI, (b) => text(b, [
      [visit.name, 50, '#ffffff', 700],
      [own ? `${figure(own.score, lang)} ${unitOf(own.unit)}` : t('noScore'), 92, `#${hot.clone().lerp(new THREE.Color('#fff'), 0.3).getHexString()}`, 800],
      [`${categoryName(category.name)}, ${t('perUnit', { amount: figure(visit.amount, lang), unit: unitOf(visit.unit) })} · ${visit.location}`, 34, '#9fd8d0', 600],
    ]), 1280);
    this.board(6.4, 4.6, -HALF + 1.2, 3.6, 7, Math.PI / 2 + 0.55, (b) => {
      const { pen, canvas: { width: w } } = b;
      pen.textAlign = 'left'; pen.textBaseline = 'top';
      pen.font = `600 40px ${FONT}`; pen.fillStyle = '#ffffff';
      pen.fillText(t('about'), 34, 30);
      pen.font = `400 27px ${FONT}`; pen.fillStyle = '#c6d3dd';
      wrap((s) => pen.measureText(s).width, visit.text || t('noText'), w - 68, 15).forEach((l, k) => pen.fillText(l, 34, 96 + k * 38));
    }, 1000);
    this.board(6.4, 4.6, HALF - 1.2, 3.6, 7, -Math.PI / 2 - 0.55, (b) => {
      const { pen, canvas: { width: w, height: h } } = b;
      pen.textBaseline = 'top';
      pen.font = `600 40px ${FONT}`; pen.fillStyle = '#ffffff'; pen.textAlign = 'left';
      pen.fillText(t('allScores'), 34, 30);
      const rows = visit.scores.filter((s) => !/[-_](Fossil|Biogenic|Land use and|organics|inorganics)/.test(s.name)).slice(0, 18), step = Math.min(38, (h - 110) / rows.length);
      rows.forEach((s, k) => {
        const mine = s.id === category.id, y = 96 + k * step;
        pen.font = `${mine ? 600 : 400} 25px ${FONT}`; pen.fillStyle = mine ? '#2dd4bf' : '#c6d3dd';
        pen.textAlign = 'left'; pen.fillText(wrap((x) => pen.measureText(x).width, categoryName(s.name), w * 0.6, 1)[0], 34, y);
        pen.textAlign = 'right'; pen.fillText(`${figure(s.score, lang)} ${unitOf(s.unit)}`, w - 34, y);
      });
    }, 1000);
    if (onSite && own) this.board(5, 1.05, HALF - 0.75, 6.9, FIRST - 3.2, -Math.PI / 2, (b) => text(b, [[`${t('onSite')} : ${percent(onSite, lang)} ${t('ofScore')}`.replace(' :', lang === 'fr' ? '\u{a0}:' : ':'), 44, '#ffffff', 600]]));
    this.board(5, 1.05, -HALF + 0.75, 6.9, FIRST - 3.2, Math.PI / 2, (b) => text(b, [[t('suppliers'), 48, '#ffffff', 600]]));
  }

  /** A lit board, `w` by `h` metres, drawn by the caller. */
  private board(w: number, h: number, x: number, y: number, z: number, yaw: number, draw: (b: Board) => void, pixels = 640): THREE.Mesh {
    const board = new Board(pixels, Math.round((pixels * h) / w));
    const { pen } = board;
    pen.fillStyle = '#111a22';
    pen.fillRect(0, 0, board.canvas.width, board.canvas.height);
    draw(board);
    this.keep(board.texture);
    const mesh = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(w, h)), this.keep(new THREE.MeshBasicMaterial({ map: board.texture, fog: false })));
    const back = new THREE.Mesh(this.keep(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.1)), this.keep(new THREE.MeshStandardMaterial({ color: '#0c1319', roughness: 0.6 })));
    back.position.z = -0.07;
    mesh.add(back);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    this.scene.add(mesh);
    return mesh;
  }

  private door(kind: Portal['kind'], processId: string, name: string, x: number, z: number, yaw: number, share: number | null, theme: Theme, k: number, detail: string, boardWidth = 4.7): void {
    const lang = current(), wide = 2.5, high = 3;
    const colour = kind === 'exit' ? new THREE.Color('#bfe9ff') : kind === 'consumer' ? new THREE.Color('#4f8dff')
      : heat(0.12 + 0.88 * Math.sqrt(Math.min(1, Math.abs(share ?? 0) / 100)));
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = yaw;
    const frame = this.keep(new THREE.MeshStandardMaterial({ color: '#39444e', roughness: 0.4, metalness: 0.6 }));
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(this.keep(new THREE.BoxGeometry(0.28, high + 0.3, 0.6)), frame);
      post.position.set(s * (wide / 2 + 0.14), (high + 0.3) / 2, 0);
      group.add(post);
    }
    const lintel = new THREE.Mesh(this.keep(new THREE.BoxGeometry(wide + 0.56, 0.3, 0.6)), frame);
    lintel.position.y = high + 0.15;
    const veil = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(wide, high)), this.keep(new THREE.ShaderMaterial({
      uniforms: { ...dials, uColour: { value: colour }, uFar: { value: new THREE.Color(THEME_COLOURS[theme]) }, uSeed: { value: k * 1.7 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vE; void main() { vUv = uv; vec4 v = modelViewMatrix * vec4(position, 1.); vE = (inverse(modelViewMatrix) * vec4(0., 0., 0., 1.)).xyz - position; gl_Position = projectionMatrix * v; }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vE; uniform float uTime, uSeed; uniform vec3 uColour, uFar; ${NOISE_GLSL}
        void main() {
          vec2 p = (vUv - .5) * vec2(2.5, 3.), e = vE.xy / max(vE.z, .4); float glow = 0.; vec3 col = vec3(0.);
          for (int k = 1; k <= 5; k++) { // frames seen one behind the other: a corridor to the next building
            float d = float(k) * .9; vec2 q = (p + e * -d * .55) ; q /= 1. + d * .28;
            vec2 b = abs(q) - vec2(1.25, 1.5);
            glow += exp(-24. * abs(max(b.x, b.y) + .16 * float(k))) / (1. + .5 * float(k));
          }
          float mist = fbm(p * 1.2 + vec2(0., -uTime * .35) + uSeed);
          col = mix(uFar * .16, uColour * .55, mist) + uColour * glow * 1.5;
          float rim = max(smoothstep(1.02, 1.25, abs(p.x)), smoothstep(1.25, 1.5, abs(p.y)));
          gl_FragColor = vec4(col + uColour * rim * (1.1 + .5 * sin(uTime * 2.5 + uSeed)), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    veil.position.y = high / 2;
    group.add(lintel, veil);
    this.scene.add(group);
    // The board leans over the door, and faces who comes from the entrance.
    if (kind === 'exit') this.board(3.4, 0.8, x, high + 0.95, z + 0.25, yaw, (b) => text(b, [[name, 74, '#ffffff', 700]]));
    else {
      const nx = Math.sin(yaw), nz = Math.cos(yaw), h = boardWidth * 0.42;
      this.board(boardWidth, h, x + nx * 0.36, high + 0.5 + h / 2, z + nz * 0.36, yaw, (b) => {
        const { pen, canvas: { width: W, height: H } } = b;
        if (share !== null) {
          pen.fillStyle = `#${colour.getHexString()}`;
          pen.fillRect(0, H - 14, Math.max(4, W * Math.min(1, Math.abs(share) / 100)), 14);
        }
        text(b, [
          ...(share === null ? [] : [[`${share < 0 ? '−' : ''}${percent(Math.abs(share), lang)}`, 74, '#ffffff', 800] as Row]),
          [name, 38, '#ffffff', 600], [detail, 27, '#9fd8d0', 400],
        ]);
      });
    }
    this.portals.push({ kind, processId, name, x, z, yaw, share });
  }

  /** Tank of what is emitted or taken on the spot, filled to its share of the score. */
  private vat(line: Line, z: number, share: number, k: number): void {
    const colour = new THREE.Color(line.kind === 'resource' ? '#58b368' : /water|\beau\b/i.test(line.place) ? '#3f8fd6' : /soil|sol\b/i.test(line.place) ? '#a4703c' : '#e39a4f');
    const x = HALF - 2, high = 3.2, group = new THREE.Group();
    group.position.set(x, 0, z);
    const metal = this.keep(new THREE.MeshStandardMaterial({ color: '#6d7a85', roughness: 0.35, metalness: 0.8 }));
    for (const y of [0.18, high + 0.42]) {
      const cap = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(1.32, 1.4, 0.36, 32)), metal);
      cap.position.y = y;
      group.add(cap);
    }
    const level = Math.max(0.02, Math.min(1, Math.abs(share) / 100));
    const liquid = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(1.14, 1.14, high * level, 32)), this.keep(new THREE.ShaderMaterial({
      uniforms: { ...dials, uColour: { value: colour }, uSeed: { value: k * 3.1 } },
      vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 vP; uniform float uTime, uSeed; uniform vec3 uColour; ${NOISE_GLSL}
        void main() { float n = fbm(vec2(atan(vP.z, vP.x) * 2.2, vP.y * 1.4 - uTime * .7) + uSeed);
          gl_FragColor = vec4(uColour * (.35 + 1.5 * n * n * 2.), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    liquid.position.y = 0.36 + (high * level) / 2;
    const glass = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(1.24, 1.24, high, 32, 1, true)), this.keep(new THREE.MeshStandardMaterial({ color: '#bfe3ea', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })));
    glass.position.y = 0.36 + high / 2;
    group.add(liquid, glass);
    this.scene.add(group);
    this.solid(x - 1.35, x + 1.35, z - 1.35, z + 1.35);
    const yaw = -Math.PI / 2 - 0.5;
    this.board(4.7, 1.97, x + 0.6, 4.95, z, yaw, (b) => text(b, [
      [percent(share, current()), 74, '#ffffff', 800], [line.name, 38, '#ffffff', 600],
      [[`${figure(line.amount, current())} ${unitOf(line.unit)}`, line.place].filter(Boolean).join(' · '), 27, '#9fd8d0', 400],
    ]));
  }

  /** A ribbon of flow on the floor: from a wall, a turn, then up the trunk to the pedestal. */
  private band(from: number | null, z: number, lane: number, w: number, share: number): void {
    const path: { x: number; z: number; nx: number; nz: number }[] = [], end = HEART + 3.3;
    if (from !== null) {
      const s = Math.sign(lane - from), r = Math.max(1.6, w / 2 + 0.4);
      path.push({ x: from, z, nx: 0, nz: 1 });
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * (Math.PI / 2);
        path.push({ x: lane - s * r + s * r * Math.sin(a), z: z - r + r * Math.cos(a), nx: s * Math.sin(a), nz: Math.cos(a) });
      }
      path.push({ x: lane, z: end, nx: s, nz: 0 });
    } else path.push({ x: lane, z, nx: 1, nz: 0 }, { x: lane, z: end, nx: 1, nz: 0 });
    const at: number[] = [], uv: number[] = [], index: number[] = [];
    let along = 0;
    path.forEach((p, k) => {
      if (k) along += Math.hypot(p.x - path[k - 1].x, p.z - path[k - 1].z);
      for (const e of [-1, 1]) { at.push(p.x + (p.nx * w * e) / 2, 0.02, p.z + (p.nz * w * e) / 2); uv.push(e, along); }
      if (k) index.push(2 * k - 2, 2 * k - 1, 2 * k, 2 * k, 2 * k - 1, 2 * k + 1);
    });
    const geometry = this.keep(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const colour = share < 0 ? new THREE.Color('#4f8dff') : heat(0.12 + 0.88 * Math.sqrt(Math.min(1, share / 100)));
    const mesh = new THREE.Mesh(geometry, this.keep(new THREE.ShaderMaterial({
      uniforms: { ...dials, uColour: { value: colour }, uWide: { value: w } }, side: THREE.DoubleSide, transparent: true,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime, uWide; uniform vec3 uColour; ${NOISE_GLSL}
        void main() {
          float edge = smoothstep(1., 1. - min(.9, .09 / uWide), abs(vUv.x));
          float run = vnoise(vec2(vUv.x * uWide * 2.4, vUv.y * .8 - uTime * 2.6)), dash = smoothstep(.75, 1., fract(vUv.y / 4. - uTime * .65));
          gl_FragColor = vec4(uColour * (.42 + .5 * run + .7 * dash), .92 * mix(.35, 1., edge));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    mesh.renderOrder = 1;
    this.scene.add(mesh);
  }

  update(dt: number): void { this.heart.rotation.y += dt * 0.35; }

  /** The door being walked through, if any. */
  crossing(x: number, z: number): Portal | null {
    return this.portals.find((p) => {
      const dx = x - p.x, dz = z - p.z, out = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw), side = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
      return out < 0.75 && out > -0.9 && Math.abs(side) < 1.2;
    }) ?? null;
  }
  /** The door looked at, close enough to read. */
  aimed(eye: THREE.Vector3, look: THREE.Vector3): Portal | null {
    let best: { p: Portal; d: number } | null = null;
    for (const p of this.portals) {
      const nx = Math.sin(p.yaw), nz = Math.cos(p.yaw), slope = look.x * nx + look.z * nz;
      if (slope > -0.05) continue;
      const d = ((p.x - eye.x) * nx + (p.z - eye.z) * nz) / slope;
      const hx = eye.x + look.x * d - p.x, hz = eye.z + look.z * d - p.z, y = eye.y + look.y * d;
      if (d > 0 && d < 24 && Math.abs(hx * nz - hz * nx) < 2.3 && y > 0 && y < 5.6 && (!best || d < best.d)) best = { p, d };
    }
    return best?.p ?? null;
  }

  dispose(): void { for (const thing of this.trash) thing.dispose(); }
}

type Row = [content: string, size: number, colour: string, weight: number];
/** Centred lines; the longest-winded shrink, then wrap, then are cut. */
function text(board: Board, rows: Row[]): void {
  const { pen, canvas: { width: w, height: h } } = board;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  const laid: { line: string; size: number; colour: string; weight: number }[] = [];
  for (const [content, size, colour, weight] of rows) {
    if (!content) continue;
    pen.font = `${weight} ${size}px ${FONT}`;
    const fit = pen.measureText(content).width <= w - 40 ? size : Math.max(size * 0.78, 22);
    pen.font = `${weight} ${fit}px ${FONT}`;
    for (const line of wrap((s) => pen.measureText(s).width, content, w - 40, 2)) laid.push({ line, size: fit, colour, weight });
  }
  const high = laid.reduce((s, l) => s + l.size * 1.2, 0), k = Math.min(1, (h - 16) / high);
  let y = (h - high * k) / 2;
  for (const { line, size, colour, weight } of laid) {
    pen.font = `${weight} ${size * k}px ${FONT}`;
    pen.fillStyle = colour;
    pen.fillText(line, w / 2, y + size * k * 0.6);
    y += size * 1.2 * k;
  }
}

/** Soft studio reflections for the halls. */
export function hallLight(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  return pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
}
