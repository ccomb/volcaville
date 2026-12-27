import * as THREE from 'three';
import type { City } from '../city/plan.ts';
import type { Point } from '../city/route.ts';
import { THEME_COLOURS } from '../city/themes.ts';
import { figure, percent, unitOf } from '../format.ts';
import { current, t, type Key } from '../i18n.ts';
import type { Case } from '../mission.ts';
import { h, key } from './dom.ts';
import { drawMini, type Plan } from './plan.ts';

/** What a card says of a process. */
export interface Facts {
  name: string; where: string; obsolete: boolean;
  score: number | null | undefined; scoreUnit: string;
  amount: number; unit: string; rank: number | null | undefined;
}

export function factsOf(f: Facts): HTMLElement[] {
  const lang = current(), out: HTMLElement[] = [];
  if (f.obsolete) out.push(h('span', { class: 'ruin' }, t('obsolete')));
  out.push(h('h2', {}, f.name), h('div', { class: 'where' }, f.where));
  if (f.score === undefined || f.score === null) out.push(h('div', { class: 'rank' }, t(f.score === null ? 'noScore' : 'waiting')));
  else {
    out.push(h('div', { class: 'score' }, `${figure(f.score, lang)} ${unitOf(f.scoreUnit)} `, h('small', {}, t('perUnit', { amount: figure(f.amount, lang), unit: unitOf(f.unit) }))));
    if (f.rank !== null && f.rank !== undefined) {
      out.push(h('div', { class: 'bar', style: `--at:${f.rank * 100}%` }), h('div', { class: 'rank' }, t('rank', { pct: percent(Math.floor(f.rank * 100), lang), unit: unitOf(f.unit) })));
    }
  }
  return out;
}

const hint = (letter: string, label: Key): HTMLElement => h('span', {}, key(letter), t(label));

export class Hud {
  readonly root = h('div', { class: 'hud', hidden: true });
  private readonly dot = h('div', { class: 'dot' });
  private readonly mini = h('canvas', { class: 'mini', width: 376, height: 376, 'aria-hidden': 'true' });
  private readonly counter = h('div', { class: 'count' });
  private readonly card = h('div', { class: 'card panel', hidden: true });
  private readonly place = h('div', { class: 'place gone' });
  private readonly note = h('div', { class: 'toast panel gone', role: 'status' });
  private readonly case = h('div', { class: 'case panel', hidden: true });
  private readonly hints = h('div', { class: 'hints' });
  readonly work = h('div', { class: 'work panel', hidden: true });
  readonly labels = h('div', { class: 'labels', 'aria-hidden': 'true' });
  readonly veil = h('div', { class: 'veil' });
  private readonly way = h('div', { class: 'way panel', hidden: true });
  private shown = '';
  private placed = '';
  private placeTimer = 0;
  private noteTimer = 0;

  constructor() { this.root.append(this.dot, this.mini, this.way, this.counter, this.card, this.place, this.case, this.hints); }
  get nodes(): HTMLElement[] { return [this.labels, this.root, this.work, this.note, this.veil]; }

  setHints(inside: boolean): void {
    this.hints.replaceChildren(...(inside
      ? [hint('X', 'kExit'), hint('R', 'kBack'), hint('L', 'ledger'), hint('H', 'help')]
      : [hint(t('kSpace'), 'fly'), hint('J', 'missionKey'), hint('F', 'kCar'), hint('T', 'kSearch'), hint('M', 'kMap'), hint('V', 'kVision'), hint('H', 'help')]));
    this.root.classList.toggle('in', inside);
    this.mini.hidden = this.counter.hidden = inside;
    if (inside) this.way.hidden = true;
  }

  /** The card under the crosshair, redrawn only when what it says changes. */
  aim(id: string | null, content: () => (HTMLElement | null)[]): void {
    const now = id ?? '';
    if (now === this.shown) return;
    this.shown = now;
    this.dot.classList.toggle('on', id !== null);
    this.card.hidden = id === null;
    if (id !== null) this.card.replaceChildren(...content().filter((e) => e !== null));
  }
  refresh(): void { this.shown = '\n'; }

  where(big: string, small: string): void {
    const now = `${big}|${small}`;
    if (now === this.placed) return;
    this.placed = now;
    this.place.replaceChildren(h('b', {}, big), h('span', {}, small));
    this.place.classList.remove('gone');
    clearTimeout(this.placeTimer);
    this.placeTimer = window.setTimeout(() => this.place.classList.add('gone'), 4200);
  }
  say(message: string, seconds = 3.2): void {
    this.note.textContent = message;
    this.note.classList.remove('gone');
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.note.classList.add('gone'), seconds * 1000);
  }
  count(visited: number, districts: number, all: number): void {
    this.counter.replaceChildren(h('b', {}, String(visited)), ` ${t('visited')}`, h('br'), h('b', {}, `${districts}/${all}`), ` ${t('found')}`);
  }
  progress(done: number, total: number): void {
    const n = (v: number): string => v.toLocaleString(current());
    this.work.hidden = done >= total;
    this.work.replaceChildren(t('scoring', { done: n(done), total: n(total) }), h('i', { style: `--done:${(100 * done) / total}%` }));
  }
  mission(c: Case | null, rootName: string): void {
    this.case.hidden = c === null;
    if (!c) return;
    const clue = c.left === undefined ? t('missionAt') : c.left === null ? t('lost') : c.left <= 1 ? t('near') : t('far', { n: c.left });
    this.case.replaceChildren(h('h3', {}, t('mission')), h('p', {}, rootName), h('p', { class: 'clue' }, clue),
      h('p', { class: 'note' }, `${t('doors')} ${c.doors}, ${t('best', { n: c.par })}`));
  }
  map(plan: Plan, at: Point, yaw: number, zoom: number, path: readonly Point[] | null, goal: Point | null): void {
    drawMini(this.mini, plan, at, yaw, zoom * 2, path, goal);
  }

  distance(metres: number | null): void {
    this.way.hidden = metres === null;
    if (metres !== null) this.way.textContent = `${(Math.round(metres / 10) * 10).toLocaleString(current())} m`;
  }

  /** District names over the city, seen from above: the largest first, never one over another. */
  name(city: City, camera: THREE.PerspectiveCamera, on: boolean, left = 0): void {
    this.labels.hidden = !on;
    if (!on) return;
    while (this.labels.children.length < city.districts.length) {
      const d = city.districts[this.labels.children.length];
      this.labels.append(h('span', {}, h('i', { style: `--c:${THEME_COLOURS[d.theme]}` }), d.name));
    }
    const taken: { x: number; y: number; w: number }[] = [], p = new THREE.Vector3();
    const order = city.districts.map((d, k) => ({ d, k })).sort((a, b) => b.d.count - a.d.count);
    for (const { d, k } of order) {
      const el = this.labels.children[k] as HTMLElement, far = Math.hypot(d.x - camera.position.x, d.z - camera.position.z);
      p.set(d.x, 40 + far * 0.06, d.z).project(camera);
      const x = ((p.x + 1) / 2) * innerWidth, y = ((1 - p.y) / 2) * innerHeight, w = Math.min(300, d.name.length * 7.4 + 38);
      const fits = p.z < 1 && x - w / 2 > left && x + w / 2 < innerWidth && !(x - w / 2 < 250 && y < 230) && y > 30 && y < innerHeight - 30 && far < 4200
        && !taken.some((s) => Math.abs(s.x - x) < (s.w + w) / 2 + 6 && Math.abs(s.y - y) < 32);
      el.hidden = !fits;
      if (!fits) continue;
      taken.push({ x, y, w });
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }
}
