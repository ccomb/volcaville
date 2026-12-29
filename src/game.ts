import * as THREE from 'three';
import { ranks, type Score } from './city/heights.ts';
import { cellIndex, doorstep, lotAt, PITCH_X, PITCH_Z, type City, type Lot } from './city/plan.ts';
import { distanceAlong, routeTo, type Point } from './city/route.ts';
import { doorsBetween, EngineError, scores, visit, type Catalogue, type Category, type Visit } from './engine.ts';
import { Sound } from './audio.ts';
import { t } from './i18n.ts';
import { Input } from './input.ts';
import { arrange, Hall, hallLight, type Portal } from './interior.ts';
import { candidates, openCase, type Case } from './mission.ts';
import { stepCar, stepFoot, type Block, type Car, type Ground, type Walker } from './player.ts';
import { keep, recall, settings } from './settings.ts';
import type { Stage } from './stage.ts';
import { h, key } from './ui/dom.ts';
import { factsOf, Hud, type Facts } from './ui/hud.ts';
import { Panels, type Reach } from './ui/panels.ts';
import { BigMap, Plan } from './ui/plan.ts';
import type { Title } from './ui/title.ts';
import { carPaint } from './world/life.ts';
import { dials, type Models } from './world/shared.ts';
import { aimedAt, nearCells } from './world/signs.ts';
import { SEA } from './world/terrain.ts';
import type { Tie } from './world/trails.ts';
import { World } from './world/world.ts';

type Place = { at: 'title' } | { at: 'street' } | { at: 'hall'; hall: Hall; lot: Lot };
interface Parts { stage: Stage; models: Models; base: string; book: Catalogue; city: City; categories: Category[]; category: Category; title: Title; ui: HTMLElement }

const EYE = 1.68;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const why = (e: unknown): string => t(e instanceof EngineError && e.status === 429 ? 'tooMany' : 'error');
const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export class Game {
  readonly sound = new Sound();
  place: Place = { at: 'title' };
  walker: Walker;
  car: Car | null = null;
  driving = false;
  yaw = 0;
  pitch = 0;
  category: Category;
  case: Case | null = null;
  scores: Score[];
  private readonly scored = new Map<Category, Score[]>();
  readonly world: World;
  private readonly p: Parts;
  private readonly input: Input;
  private readonly hud = new Hud();
  private readonly panels: Panels;
  private readonly plan: Plan;
  private readonly big: BigMap;
  private readonly ground: Ground;
  private readonly lots: Lot[] = [];
  private readonly numbers: Map<string, number>;
  private readonly units: string[];
  private readonly env: THREE.Texture;
  private readonly visits = new Map<string, Promise<Visit>>();
  private readonly seen: { visited: string[]; districts: string[] };
  private listen: (process: number) => void = () => undefined;
  private haystack: string[] | null = null;
  /** Processes gone through since the street, the present one last. */
  private trail: string[] = [];
  private goal: Lot | null = null;
  private path: Point[] | null = null;
  private pathAge = 0;
  private roof: Lot | null = null;
  private vision = false;
  private skip = 0;
  private busy = false;
  private zoom = 0.6;
  private bob = 0;
  private looked = 0;
  private onSummit = false;
  private flight: { from: THREE.Vector3; turn: THREE.Quaternion; t: number } | null = null;
  private last = performance.now();
  private stop = new AbortController();

  constructor(parts: Parts) {
    this.p = parts;
    const { stage, models, book, city, category, title, ui } = parts;
    this.category = category;
    this.scores = new Array(book.entries.length).fill(undefined);
    this.units = book.entries.map((e) => e.unit);
    this.numbers = new Map(book.entries.map((e, k) => [e.processId, k]));
    for (const lot of city.lots) this.lots[lot.process] = lot;
    this.world = new World(stage.renderer, models, city, (lot) => {
      const e = book.entries[lot.process];
      return [e.productName || e.activityName, [e.location, e.unit].filter(Boolean).join(' · ')];
    }, stage.high ? 4096 : 2048);
    this.env = hallLight(stage.renderer);
    this.plan = new Plan(city, this.world.terrain);
    this.plan.paint(this.world.buildings.ranks);
    this.big = new BigMap(this.plan, city, (lot) => this.listen(lot.process));
    this.seen = recall(`volcaville:${parts.base}`, { visited: [], districts: [] });
    this.sound.on = settings.sound;

    const { terrain, buildings } = this.world;
    this.ground = {
      height: (x, z) => Math.max(terrain.height(x, z), SEA - 0.9),
      *blocks(x, z): Generator<Block> {
        for (const cell of nearCells(city, x, z, 12)) for (const l of cell.lots)
          if (l) yield { x0: l.x - l.width / 2, x1: l.x + l.width / 2, z0: l.z - l.depth / 2, z1: l.z + l.depth / 2, top: buildings.height(l.process) };
      },
    };
    const start = this.startingPoint();
    this.walker = { ...start, y: 0, vx: 0, vy: 0, vz: 0, grounded: true, aloft: 0 };
    this.yaw = Math.atan2(start.x, start.z); // towards the volcano
    this.pitch = 0.1;

    this.input = new Input(stage.renderer.domElement, (a) => this.act(a));
    ui.append(...this.hud.nodes);
    if (this.input.touch) { ui.classList.add('touch'); this.hud.root.append(this.thumbs()); }
    this.panels = new Panels(ui, (open) => {
      this.input.active = !open && this.place.at !== 'title';
      if (open) { this.input.release(); this.input.unlock(); } else if (this.place.at !== 'title') this.input.lock();
    });
    document.addEventListener('pointerlockchange', () => {
      const ours = this.input.letting;
      this.input.letting = false;
      if (!ours && !document.pointerLockElement && !this.panels.busy && this.place.at !== 'title') this.pause();
    });
    title.root.style.zIndex = '1';
    this.relabel();
    void this.score();
    stage.renderer.setAnimationLoop(() => this.frame());
  }

  /** A pavement with the volcano at the end of the street. */
  private startingPoint(): Point {
    const { city } = this.p;
    const row = city.cells.filter((c) => (c.i === 0 || c.i === 1) && c.j > 0).sort((a, b) => a.j - b.j);
    const cell = row[Math.min(5, row.length - 1)] ?? city.cells[0];
    return { x: cell.x + (cell.i === 0 ? 1 : -1) * (PITCH_X / 2 - 9.2), z: cell.z + 20 };
  }

  // ---- Scores ----

  setCategory(id: string): void {
    const next = this.p.categories.find((c) => c.id === id);
    if (!next || next === this.category) return;
    this.category = next;
    this.case = null;
    this.hud.mission(null, '');
    this.world.arcs.clear();
    void this.score();
    const at = this.paused ?? this.place; // the category is chosen in the pause menu
    if (at.at === 'hall') this.furnish(at.hall.visit, at.lot, false);
  }

  private async score(): Promise<void> {
    this.stop.abort();
    const { signal } = (this.stop = new AbortController());
    const { category, p: { base, book } } = this, total = book.entries.length;
    let shown = 0;
    const show = (done: number, list: Score[]): void => {
      if (signal.aborted) return;
      this.scores = list;
      this.hud.progress(done, total);
      // Each growth of the city lasts about two seconds: let it end before the next.
      if (done < total && performance.now() - shown < 2300) return;
      shown = performance.now();
      const next = ranks(this.units, list);
      this.world.buildings.setRanks(next);
      this.plan.paint(next);
      this.hud.refresh();
    };
    const known = this.scored.get(category);
    if (known) return show(total, known);
    try {
      this.scored.set(category, await scores(base, book, category, show, signal));
    } catch (e) {
      if (signal.aborted) return;
      console.error(e);
      this.hud.work.hidden = true;
      this.hud.say(why(e), 6);
    }
  }

  private facts(process: number): Facts {
    const { book, city } = this.p, e = book.entries[process], lot = this.lots[process];
    return {
      name: e.productName || e.activityName, where: [e.location, city.districts[lot.district].name, city.streets[lot.street].name].filter((s) => s && s !== '?').join(' · '),
      obsolete: lot.obsolete, score: this.scores[process], scoreUnit: this.category.unit, amount: Math.abs(e.productAmount), unit: e.unit, rank: this.world.buildings.ranks[process],
    };
  }
  private nameOf(id: string): string {
    const e = this.p.book.entries[this.numbers.get(id) ?? -1];
    return e ? e.productName || e.activityName : id;
  }
  private visitOf(id: string): Promise<Visit> {
    const known = this.visits.get(id);
    if (known) return known;
    const asked = visit(this.p.base, id, this.category.collection);
    this.visits.set(id, asked);
    asked.catch(() => this.visits.delete(id));
    if (this.visits.size > 24) this.visits.delete(this.visits.keys().next().value!);
    return asked;
  }

  // ---- Title, pause, words ----

  start(): void {
    const { title, stage } = this.p;
    this.sound.start();
    title.show(false);
    this.hud.root.hidden = false;
    if (!title.begun) {
      title.begun = true;
      if (!calm) this.flight = { from: stage.camera.position.clone(), turn: stage.camera.quaternion.clone(), t: 0 };
      this.hud.say(t(this.input.touch ? 'tMove' : 'tFly'), 6);
    }
    this.place = this.paused ?? { at: 'street' };
    this.paused = null;
    this.input.active = true;
    this.input.lock();
    stage.renderer.domElement.focus();
  }
  private paused: Place | null = null;
  /** The process whose building the visitor is in, paused or not. */
  get process(): string | null {
    const at = this.paused ?? this.place;
    return at.at === 'hall' ? at.hall.visit.processId : null;
  }
  private pause(): void {
    if (this.place.at === 'title') return;
    this.paused = this.place;
    this.input.active = false;
    this.input.release();
    this.input.unlock();
    this.p.title.show(true);
    this.hud.root.hidden = true;
    this.place = { at: 'title' };
  }
  relabel(): void {
    this.hud.setHints((this.paused ?? this.place).at === 'hall');
    this.hud.count(this.seen.visited.length, this.seen.districts.length, this.p.city.districts.length);
    this.hud.refresh();
    if (this.case) this.hud.mission(this.case, this.nameOf(this.case.root));
    if (this.paused?.at === 'hall') { const { hall, lot } = this.paused; this.furnish(hall.visit, lot, false); }
  }
  private thumbs(): HTMLElement {
    const button = (sign: string, action: string, label: string): HTMLElement => h('button', { 'aria-label': label, onclick: () => this.act(action) }, sign);
    const up = h('button', { 'aria-label': t('kJump') }, '⬆');
    up.addEventListener('pointerdown', () => this.input.press('up', true));
    for (const end of ['pointerup', 'pointercancel', 'pointerleave']) up.addEventListener(end, () => this.input.press('up', false));
    const only = (place: string, ...of: HTMLElement[]): HTMLElement[] => { for (const b of of) b.classList.add(place); return of; };
    return h('div', { class: 'thumbs' }, button('☰', 'escape', t('menu')),
      ...only('outside', button('🔎', 't', t('search')), button('🗺️', 'm', t('map')), button('🔥', 'j', t('mission')), button('🚗', 'f', t('kCar')), button('👁️', 'v', t('kVision')), button('🔗', 'c', t('kArcs'))),
      ...only('inside', button('🏙️', 'x', t('kExit')), button('↩', 'r', t('kBack')), button('📋', 'l', t('kLedger'))),
      button('🚪', 'e', t('kEnter')), up);
  }

  // ---- Actions ----

  /** Wider on an upright phone, or the doors on both sides would be out of sight. */
  private get fov(): number { return this.p.stage.camera.aspect < 1 ? 86 : 70; }

  private readonly reach: Reach = {
    facts: (k) => this.facts(k),
    guide: (k) => this.guide(this.lots[k]),
    teleport: (k) => { this.leaveHall(); this.stand(this.lots[k]); },
    enter: (k) => void this.enter(this.p.book.entries[k].processId, 'street'),
  };

  act(action: string): void {
    if (this.panels.busy) return; // the panel has the keys, Escape included
    if (this.place.at === 'title') { if (action === 'escape' && this.p.title.begun) this.start(); return; }
    if (this.busy) return;
    const { place } = this;
    switch (action) {
      case 'escape': this.pause(); return;
      case 'h': case '?': this.panels.help(); return;
      case 't': this.panels.search((words) => this.find(words), this.reach); return;
      case 'm': this.panels.map(this.big, (listen) => { this.listen = listen; }, this.reach, () => this.big.open(place.at === 'hall' ? place.lot : this.here(), this.yaw, this.path)); return;
      case 'j': void this.investigate(); return;
    }
    if (place.at === 'hall') {
      const door = place.hall.aimed(this.p.stage.camera.position, this.look());
      switch (action) {
        case 'e': case 'enter': case 'click': if (door) this.through(door); break;
        case 'x': this.leave(); break;
        case 'l': case 'tab': this.panels.ledger(place.hall.visit, this.category, (id) => void this.enter(id, 'door')); break;
        case 'r': case 'backspace': this.back(); break;
      }
      return;
    }
    switch (action) {
      case 'e': case 'enter': case 'click': { const lot = this.aimed(); if (lot && !this.driving) void this.enter(this.p.book.entries[lot.process].processId, 'street'); break; }
      case 'f': this.wheel(); break;
      case 'v': this.vision = !this.vision; this.hud.say(t(this.vision ? 'visionOn' : 'visionOff')); this.sound.play('tick'); break;
      case 'c': void this.link(); break;
      case 'n': this.skip += 3; this.hud.say(t('night'), 1.6); break;
    }
  }

  private find(words: string): { hits: number[]; total: number } {
    this.haystack ??= this.p.book.entries.map((e) => plain(`${e.productName} ${e.activityName} ${e.location}`));
    const wanted = plain(words).split(/\s+/).filter(Boolean), hits: { k: number; at: number; long: number }[] = [];
    this.haystack.forEach((text, k) => { if (wanted.every((w) => text.includes(w))) hits.push({ k, at: text.indexOf(wanted[0]), long: text.length }); });
    hits.sort((a, b) => a.at - b.at || a.long - b.long);
    return { hits: hits.slice(0, 60).map(({ k }) => k), total: hits.length };
  }

  private guide(lot: Lot | null): void {
    this.goal = lot;
    this.pathAge = 9;
    if (!lot) this.path = null;
    this.world.satnav.show(null, lot && { x: lot.x, z: lot.z });
    if (lot) { this.leaveHall(true); this.hud.say(t('routeTo', { name: this.facts(lot.process).name })); }
  }

  private async link(): Promise<void> {
    const { arcs } = this.world, lot = this.aimed();
    if (arcs.group.children.length && !lot) { arcs.clear(); return; }
    if (!lot) { this.hud.say(t('arcsFail')); return; }
    const top = (l: Lot): THREE.Vector3 => new THREE.Vector3(l.x, this.world.buildings.height(l.process) + 6, l.z);
    try {
      const v = await this.visitOf(this.p.book.entries[lot.process].processId);
      const ties = new Map<Lot, Tie>();
      const add = (id: string | null, kind: Tie['kind'], share: number): void => {
        const other = this.lots[this.numbers.get(id ?? '') ?? -1];
        if (other && other !== lot) ties.set(other, { to: top(other), kind, share: share + (ties.get(other)?.share ?? 0) });
      };
      for (const c of v.consumers) add(c.processId, 'consumer', 0.004);
      for (const l of arrange(v, this.category).doors) add(l.processId, 'supplier', Math.abs(l.shares.get(this.category.id)?.share ?? 0) / 100);
      const all = [...ties.values()];
      arcs.show(top(lot), all);
      this.hud.say(t('arcsOn', { n: all.filter((x) => x.kind === 'supplier').length, m: all.filter((x) => x.kind === 'consumer').length }));
      this.sound.play('found');
    } catch (e) { this.hud.say(why(e)); }
  }

  private wheel(): void {
    const w = this.walker;
    if (this.driving && this.car) {
      const { x, z, yaw } = this.car;
      this.driving = false;
      this.walker = { ...w, x: x + Math.cos(yaw) * 2, y: this.car.y, z: z - Math.sin(yaw) * 2, vx: 0, vy: 0, vz: 0, grounded: true, aloft: 0 };
      this.car = { ...this.car, speed: 0 };
      this.hud.say(t('carOut'), 1.4);
      return;
    }
    if (w.y > this.ground.height(w.x, w.z) + 1) { this.hud.say(t('carNo')); return; }
    const near = this.car && Math.hypot(this.car.x - w.x, this.car.z - w.z) < 9;
    if (!near) this.car = { ...this.kerb(w), y: w.y, speed: 0, steer: 0 };
    this.driving = true;
    this.yaw = this.car!.yaw + Math.PI;
    this.pitch = -0.14;
    this.hud.say(t('carIn'), 1.4);
    this.sound.play('tick');
  }

  /** In the lane along the block one stands by, facing the way traffic goes; elsewhere, right here. */
  private kerb({ x, z }: Point): { x: number; z: number; yaw: number } {
    const cell = this.p.city.cellAt(...cellIndex(x, z));
    if (!cell) return { x, z, yaw: this.yaw + Math.PI };
    const qx = x - cell.x, qz = z - cell.z, sx = Math.sign(qx) || 1, sz = Math.sign(qz) || 1;
    return PITCH_Z / 2 - Math.abs(qz) < PITCH_X / 2 - Math.abs(qx)
      ? { x: Math.max(cell.x - 56, Math.min(cell.x + 56, x)), z: cell.z + sz * (PITCH_Z / 2 - 3.4), yaw: (-sz * Math.PI) / 2 }
      : { x: cell.x + sx * (PITCH_X / 2 - 3.4), z, yaw: sx > 0 ? 0 : Math.PI };
  }

  // ---- In and out of buildings ----

  private through(door: Portal): void {
    if (door.kind === 'exit') this.leave();
    else void this.enter(door.processId, 'door');
  }
  private back(): void {
    this.trail.pop();
    const before = this.trail.at(-1);
    if (before === undefined) this.leave();
    else void this.enter(before, 'back');
  }

  async enter(id: string, how: 'street' | 'door' | 'back'): Promise<void> {
    if (this.busy) return;
    const lot = this.lots[this.numbers.get(id) ?? -1];
    if (!lot) { this.hud.say(t('noDoor')); return; }
    this.busy = true;
    this.sound.play('door');
    this.hud.veil.textContent = this.nameOf(id);
    this.hud.veil.classList.add('on');
    try {
      const [v] = await Promise.all([this.visitOf(id), new Promise((r) => setTimeout(r, 260))]);
      if (how === 'street') this.trail = [];
      if (how !== 'back') this.trail.push(id);
      this.driving = false;
      this.furnish(v, lot, true);
      if (this.paused) this.p.title.show(true); // opened during a pause: the way back leads there
      this.discover(lot);
      if (this.goal === lot) this.guide(null);
      if (this.case && !this.case.solved) void this.follow(id, how);
    } catch (e) {
      console.error(e);
      this.hud.say(why(e), 5);
    } finally {
      this.hud.veil.classList.remove('on');
      this.busy = false;
    }
  }

  /** Builds the hall of a process; `arrive`: the visitor stands at its entrance. */
  private furnish(v: Visit, lot: Lot, arrive: boolean): void {
    const { book, city, models } = this.p, old = this.paused ?? this.place;
    const hall = new Hall(models, this.env, v, this.category, {
      theme: city.districts[lot.district].theme, emblem: lot.emblem, tint: carPaint(lot.seed), rank: this.world.buildings.ranks[lot.process] ?? null,
      themeOf: (id) => { const l = this.lots[this.numbers.get(id) ?? -1]; return l ? city.districts[l.district].theme : 'services'; },
    });
    if (old.at === 'hall') old.hall.dispose();
    const next: Place = { at: 'hall', hall, lot };
    if (this.paused) this.paused = next; else this.place = next;
    if (arrive) {
      this.walker = { x: 0, y: 0, z: 2.4, vx: 0, vy: 0, vz: 0, grounded: true, aloft: 0 };
      this.yaw = Math.PI;
      this.pitch = 0.06;
      const e = book.entries[lot.process];
      this.hud.where(city.districts[lot.district].name, e.location);
    }
    this.hud.setHints(true);
  }

  private stand(lot: Lot): void {
    const at = doorstep(lot);
    this.walker = { x: at.x, y: 0, z: at.z + lot.face * 1.5, vx: 0, vy: 0, vz: 0, grounded: true, aloft: 0 };
    this.driving = false;
    this.yaw = lot.face > 0 ? 0 : Math.PI; // facing the door
    this.pitch = 0.12;
  }
  private leaveHall(keepPlace = false): void {
    if (this.place.at !== 'hall') return;
    const { hall, lot } = this.place;
    this.place = { at: 'street' };
    this.trail = [];
    hall.dispose();
    this.hud.setHints(false);
    if (keepPlace) { this.stand(lot); this.yaw += Math.PI; }
  }
  private leave(): void { this.sound.play('door'); this.leaveHall(true); }

  private discover(lot: Lot): void {
    const { city, book, base } = this.p, id = book.entries[lot.process].processId;
    if (!this.seen.visited.includes(id)) this.seen.visited.push(id);
    this.district(city.districts[lot.district].name);
    keep(`volcaville:${base}`, this.seen);
    this.hud.count(this.seen.visited.length, this.seen.districts.length, city.districts.length);
  }
  private district(name: string): void {
    const { city, base } = this.p;
    if (this.seen.districts.includes(name)) return;
    this.seen.districts.push(name);
    keep(`volcaville:${base}`, this.seen);
    this.hud.count(this.seen.visited.length, this.seen.districts.length, city.districts.length);
    this.sound.play('found');
  }

  // ---- Investigation ----

  private async investigate(): Promise<void> {
    const { base, book, city } = this.p;
    const show = (c: Case): void => this.panels.brief(c, this.nameOf(c.root), () => {
      this.hud.mission(c, this.nameOf(c.root));
      if (c.left === undefined) this.guide(this.lots[this.numbers.get(c.root)!]);
    }, () => { this.case = null; this.hud.mission(null, ''); this.guide(null); this.hud.say(t('dropped')); });
    if (this.case && !this.case.solved) { show(this.case); return; }
    this.hud.say(t('missionWait'), 20);
    this.busy = true;
    const { category } = this;
    const found = await openCase(base, book.entries, category, candidates(city, this.scores, this.world.buildings.ranks, Math.random)).catch((e: unknown) => { console.error(e); return why(e); });
    this.busy = false;
    if (category !== this.category) return; // changed meanwhile: that case is about something else
    if (found === null || typeof found === 'string') { this.hud.say(found ?? t('missionNone'), 5); return; }
    this.hud.say(t('mission'), 0.1);
    this.sound.play('case');
    this.case = found;
    show(found);
  }

  private async follow(id: string, how: 'street' | 'door' | 'back'): Promise<void> {
    const c = this.case!;
    if (how === 'door' && c.left !== undefined) c.doors++;
    if (c.left === undefined && id !== c.root) return; // the case opens at its own address
    if (id === c.culprit) {
      c.solved = true;
      c.doors = Math.max(1, c.doors);
      this.hud.mission(null, '');
      this.sound.play('win');
      setTimeout(() => this.panels.solved(c, this.nameOf(c.root), () => { this.case = null; void this.investigate(); }), 900);
      return;
    }
    const left = await doorsBetween(this.p.base, id, c.culprit).catch(() => null);
    if (this.case !== c || this.trail.at(-1) !== id) return;
    c.left = left;
    this.hud.mission(c, this.nameOf(c.root));
  }

  // ---- One image ----

  private look(): THREE.Vector3 { return this.p.stage.camera.getWorldDirection(new THREE.Vector3()); }
  private here(): Point { return this.driving && this.car ? { x: this.car.x, z: this.car.z } : { x: this.walker.x, z: this.walker.z }; }
  private aimed(): Lot | null {
    if (this.driving) return null;
    return aimedAt(this.p.city, (k) => this.world.buildings.height(k), this.p.stage.camera.position, this.look(), 260)?.lot ?? null;
  }

  private frame(): void {
    const now = performance.now(), real = (now - this.last) / 1000, dt = Math.min(0.1, real);
    this.last = now;
    if (document.hidden) return;
    dials.uTime.value += dt;
    dials.uVision.value += ((this.vision && this.place.at !== 'title' ? 1 : 0) - dials.uVision.value) * Math.min(1, dt * 5);
    const { stage } = this.p;
    if (this.place.at !== 'title') {
      const { dx, dy } = this.input.look(), k = this.input.touch ? 0.0032 : 0.0021;
      this.yaw -= dx * k;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * k));
      this.looked = dx || dy ? 0 : this.looked + dt;
    }
    if (this.place.at === 'hall') { this.inHall(this.place.hall, dt); if (this.place.at === 'hall') stage.render(this.place.hall.scene, real); return; }
    this.sky(dt);
    if (this.place.at === 'title') this.orbit(); else this.inStreet(dt);
    stage.camera.updateMatrixWorld();
    const walking = this.place.at === 'street';
    const me = this.driving && this.car ? new THREE.Vector3(this.car.x, this.car.y, this.car.z) : new THREE.Vector3(this.walker.x, this.walker.y, this.walker.z);
    this.world.life.mine = this.car;
    this.world.update(dt, stage.camera, walking ? me : null, stage.high ? 760 : 420);
    this.hud.name(this.p.city, stage.camera, !this.flight && (walking ? stage.camera.position.y > 90 : true), walking ? 0 : Math.min(620, innerWidth * 0.46));
    stage.render(this.world.scene, real);
  }

  private sky(dt: number): void {
    const { sky } = this.world, night = sky.hour > 19.5 || sky.hour < 5;
    const jump = Math.min(this.skip, dt * 1.6); // N makes hours pass in seconds
    this.skip -= jump;
    if (this.p.title.begun) sky.hour = (sky.hour + jump + (dt * (night ? 4 : 1)) / 150) % 24; // an hour lasts two and a half minutes, less at night
  }

  /** Behind the title: slowly round the volcano, the city on the right of the words. */
  private orbit(): void {
    const { camera } = this.p.stage, { radius, volcano } = this.p.city, a = 0.9 + (calm ? 0 : dials.uTime.value * 0.022);
    const r = Math.min(radius * 0.8, volcano + 900);
    camera.position.set(Math.sin(a) * r, 250 + volcano * 0.25, Math.cos(a) * r);
    const side = innerWidth > 860 ? 0.34 : 0;
    camera.lookAt(0, volcano * 0.2, 0);
    camera.rotateY(side);
  }

  private inStreet(dt: number): void {
    const { stage, city } = this.p, { camera } = stage, { terrain, buildings } = this.world;
    const intent = this.input.intent();
    const steps = Math.ceil(dt / 0.034);
    let speed: number;
    if (this.driving && this.car) {
      for (let k = 0; k < steps; k++) {
        const { car, bump } = stepCar(this.car, intent, dt / steps, this.ground, this.world.life.cars);
        if (bump > 7) this.sound.play('bump');
        this.car = car;
      }
      const c = this.car;
      speed = Math.abs(c.speed);
      const behind = c.yaw + Math.PI;
      if (this.looked > 0.9 && speed > 1.5) {
        const off = Math.atan2(Math.sin(behind - this.yaw), Math.cos(behind - this.yaw));
        this.yaw += off * Math.min(1, dt * 3.2);
        this.pitch += (-0.13 - this.pitch) * Math.min(1, dt * 2);
      }
      camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      const back = this.look().multiplyScalar(-1), focus = new THREE.Vector3(c.x, c.y + 1.7, c.z);
      let far = 7.4 + speed * 0.05;
      for (let d = 1; d < far; d += 0.5) {
        const x = focus.x + back.x * d, y = focus.y + back.y * d, z = focus.z + back.z * d;
        if ([...this.ground.blocks(x, z)].some((b) => x > b.x0 - 0.4 && x < b.x1 + 0.4 && z > b.z0 - 0.4 && z < b.z1 + 0.4 && y < b.top + 1)) { far = Math.max(1.5, d - 0.6); break; }
      }
      camera.position.copy(focus).addScaledVector(back, far);
      camera.position.y = Math.max(camera.position.y, this.ground.height(camera.position.x, camera.position.z) + 0.6);
      this.walker = { ...this.walker, x: c.x, y: c.y, z: c.z };
    } else {
      // On a roof that is growing, one goes up with it.
      if (this.roof && this.walker.grounded) this.walker = { ...this.walker, y: buildings.height(this.roof.process) };
      for (let k = 0; k < steps; k++) this.walker = stepFoot(this.walker, intent, this.yaw, dt / steps, this.ground, true);
      const w = this.walker, under = w.grounded ? lotAt(city, w.x, w.z) : null;
      this.roof = under && Math.abs(buildings.height(under.process) - w.y) < 0.05 && w.y > 0.3 ? under : null;
      speed = Math.hypot(w.vx, w.vz);
      this.limits();
      this.bob += w.grounded ? speed * dt : 0;
      const sway = calm || !w.grounded ? 0 : Math.min(1, speed / 6) * 0.045;
      camera.position.set(this.walker.x, this.walker.y + EYE + Math.sin(this.bob * 1.55) * sway, this.walker.z);
      camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    }
    const jets = !this.driving && !this.walker.grounded && intent.up;
    if (!calm) {
      const fov = this.fov + Math.min(16, Math.max(0, speed - 9) * 0.5);
      if (Math.abs(fov - camera.fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 5); camera.updateProjectionMatrix(); }
    }
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / 2.6);
      const e = f.t * f.t * (3 - 2 * f.t);
      camera.position.lerpVectors(f.from, camera.position.clone(), e);
      camera.quaternion.copy(f.turn.clone().slerp(camera.quaternion.clone(), e));
      if (f.t >= 1) this.flight = null;
    }

    const at = this.here(), w = this.walker;
    const [ci, cj] = cellIndex(at.x, at.z), cell = city.cellAt(ci, cj);
    if (cell && w.y < 60) {
      const row = at.z < cell.z ? 0 : 5, lot = cell.lots.slice(row, row + 5).find((l) => l) ?? cell.lots.find((l) => l)!;
      this.hud.where(city.districts[cell.district].name, city.streets[lot.street].name === '?' ? '' : city.streets[lot.street].name);
      if (!this.flight) this.district(city.districts[cell.district].name);
    } else if (!cell) this.hud.where(Math.hypot(at.x, at.z) < terrain.volcano + 40 ? t('volcano') : t('beach'), '');

    const target = this.aimed();
    this.hud.aim(target ? String(target.process) : null, () => [...factsOf(this.facts(target!.process)),
      h('div', { class: 'keys' }, h('span', {}, key('E'), t('aimEnter')), h('span', {}, key('C'), t('aimWays')))]);

    if (this.goal) {
      this.pathAge += dt;
      const door = doorstep(this.goal);
      if (Math.hypot(at.x - door.x, at.z - door.z) < 13) { this.hud.say(t('arrived')); this.sound.play('found'); this.guide(null); }
      else if (this.pathAge > 1) {
        this.pathAge = 0;
        this.path = routeTo(city, at, this.goal);
        // From the sea, the first stretch would hang over the swimmer's head.
        this.world.satnav.show(w.y < -0.5 ? this.path.slice(1) : this.path, this.goal);
      }
    }
    const wide = this.driving || w.y > 25 ? 0.36 : 0.62;
    this.zoom += (wide - this.zoom) * Math.min(1, dt * 2);
    this.hud.map(this.plan, at, this.yaw, this.zoom, this.path, this.goal);
    this.hud.distance(this.path && distanceAlong(this.path));
    const toLava = Math.hypot(Math.hypot(at.x, at.z), w.y - this.world.terrain.lava);
    this.sound.update({ height: w.y, speed, jets, car: this.driving ? this.car!.speed : null, walking: !this.driving && w.grounded && speed > 1, lava: Math.max(0, 1 - toLava / 420), inside: false }, dt);
  }

  /** The sea stops the walker, the lava throws them out. */
  private limits(): void {
    const { terrain } = this.world, w = this.walker, r = Math.hypot(w.x, w.z), end = terrain.radius + 420;
    if (r > end) this.walker = { ...w, x: (w.x / r) * end, z: (w.z / r) * end };
    if (r < terrain.rim * 0.95 && w.y < terrain.lava + 1.2) {
      this.walker = { ...w, y: terrain.lava + 1.3, vy: 46, vx: w.vx * 2, grounded: false, aloft: 0 };
      this.hud.say(t('lava'));
      this.sound.play('bump');
    }
    const summit = w.grounded && r < terrain.rim * 1.25 && r > terrain.rim * 0.8;
    if (summit && !this.onSummit) { this.hud.say(t('summit'), 5); this.sound.play('found'); }
    this.onSummit = summit;
  }

  private inHall(hall: Hall, dt: number): void {
    const { camera } = this.p.stage, intent = this.input.intent();
    this.walker = stepFoot(this.walker, intent, this.yaw, dt, hall.ground, false);
    const w = this.walker, speed = Math.hypot(w.vx, w.vz);
    this.bob += w.grounded ? speed * dt : 0;
    camera.position.set(w.x, w.y + EYE + (calm ? 0 : Math.sin(this.bob * 1.55) * Math.min(1, speed / 6) * 0.04), w.z);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    if (Math.abs(camera.fov - this.fov) > 0.05) { camera.fov = this.fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
    hall.update(dt);
    this.hud.labels.hidden = true;
    this.sound.update({ height: 0, speed, jets: false, car: null, walking: w.grounded && speed > 1, lava: 0, inside: true }, dt);
    if (this.busy) return;
    const door = hall.aimed(camera.position, this.look());
    this.hud.aim(door ? `${door.kind}:${door.processId}` : null, () => {
      const keys = h('div', { class: 'keys' }, h('span', {}, key('E'), t(door!.kind === 'exit' ? 'kExit' : 'goThrough')));
      const k = this.numbers.get(door!.processId);
      return door!.kind === 'exit' ? [h('h2', {}, t('exit')), keys] : [...(k === undefined ? [h('h2', {}, door!.name)] : factsOf(this.facts(k))), keys];
    });
    const crossed = hall.crossing(w.x, w.z);
    if (crossed) this.through(crossed);
  }
}
