import type { Line, Visit, Category } from '../engine.ts';
import { figure, percent, unitOf } from '../format.ts';
import { categoryName, current, t, type Key } from '../i18n.ts';
import type { Case } from '../mission.ts';
import { h, key } from './dom.ts';
import { factsOf, type Facts } from './hud.ts';
import type { BigMap } from './plan.ts';

/** What can be done with a building found on the map or by searching. */
export interface Reach { facts(process: number): Facts; guide(process: number): void; teleport(process: number): void; enter(process: number): void }

export class Panels {
  /** The one panel open, if any. */
  private open: HTMLDialogElement | null = null;
  private readonly host: HTMLElement;
  private readonly changed: (open: boolean) => void;

  constructor(host: HTMLElement, changed: (open: boolean) => void) { this.host = host; this.changed = changed; }
  get busy(): boolean { return this.open !== null; }

  private show(name: string, ...kids: HTMLElement[]): HTMLDialogElement {
    this.close(false);
    const box = h('dialog', { class: name }, ...kids);
    box.addEventListener('close', () => { box.remove(); if (this.open === box) { this.open = null; this.changed(false); } });
    this.host.append(box);
    this.open = box;
    this.changed(true);
    box.showModal();
    return box;
  }
  close(tell = true): void {
    const box = this.open;
    if (!box) return;
    if (!tell) this.open = null;
    box.close();
  }
  private shut(): HTMLButtonElement { return h('button', { onclick: () => this.close() }, t('close')); }
  private header(title: string): HTMLElement { return h('header', {}, h('h1', {}, title), this.shut()); }

  private pick(reach: Reach, process: number): HTMLElement[] {
    const act = (label: Key, run: (process: number) => void, main = false): HTMLElement =>
      h('button', { class: main ? 'main' : undefined, onclick: () => { this.close(); run(process); } }, t(label));
    return [...factsOf(reach.facts(process)), h('div', { class: 'actions' }, act('guide', reach.guide, true), act('teleport', reach.teleport), act('visitIt', reach.enter))];
  }

  map(big: BigMap, choose: (listen: (process: number) => void) => void, reach: Reach, redraw: () => void): void {
    const card = h('div', { class: 'pick panel', hidden: true });
    this.show('atlas', big.canvas, h('div', { class: 'top' }, h('div', { class: 'panel' }, h('h1', {}, t('map')), h('div', { class: 'note' }, t('mapHint'))), this.shut()), card);
    choose((process) => { card.hidden = false; card.replaceChildren(...this.pick(reach, process)); });
    redraw();
  }

  search(find: (words: string) => { hits: number[]; total: number }, reach: Reach): void {
    const list = h('div', { class: 'list' }), note = h('div', { class: 'note' }), card = h('div', { class: 'pick panel', hidden: true });
    const input = h('input', { type: 'search', placeholder: t('searchHint'), 'aria-label': t('search'), autocomplete: 'off', spellcheck: 'false' });
    const choose = (process: number, row: HTMLElement): void => {
      for (const r of list.children) r.setAttribute('aria-pressed', String(r === row));
      card.hidden = false;
      card.replaceChildren(...this.pick(reach, process));
    };
    const run = (): void => {
      const words = input.value.trim(), { hits, total } = words ? find(words) : { hits: [], total: 0 };
      card.hidden = true;
      note.textContent = !words ? '' : !total ? t('nothingFound') : total > hits.length ? t('firstResults', { n: hits.length, total: total.toLocaleString(current()) }) : t(total === 1 ? 'oneResult' : 'results', { n: total });
      list.replaceChildren(...hits.map((process) => {
        const f = reach.facts(process);
        const row: HTMLElement = h('button', { 'aria-pressed': 'false', onclick: () => choose(process, row) }, h('span', {}, f.name),
          h('b', {}, typeof f.score === 'number' ? `${figure(f.score, current())} ${unitOf(f.scoreUnit)}` : ''),
          h('small', {}, f.where), h('small', {}, typeof f.score === 'number' ? `/ ${figure(f.amount, current())} ${unitOf(f.unit)}` : ''));
        return row;
      }));
    };
    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') (list.firstElementChild as HTMLElement | null)?.click(); });
    this.show('find', this.header(t('search')), input, note, h('div', { style: 'overflow:auto;display:grid;gap:12px;align-content:start' }, card, list));
    input.focus();
  }

  ledger(visit: Visit, category: Category, go: (processId: string) => void): void {
    const lang = current(), share = (l: Line): number => l.shares.get(category.id)?.share ?? 0;
    const lines = [...visit.lines].sort((a, b) => Math.abs(share(b)) - Math.abs(share(a)));
    const row = (l: Line): HTMLElement => {
      const id = l.processId;
      return h('tr', {}, h('td', { class: 'n' }, share(l) ? percent(share(l), lang) : ''), h('td', { class: 'kind' }, t(l.kind)),
        h('td', {}, id === null ? l.name : h('button', { title: t('goThrough'), onclick: () => { this.close(); go(id); } }, l.name)),
        h('td', { class: 'n' }, `${figure(l.amount, lang)} ${unitOf(l.unit)}`), h('td', {}, l.place));
    };
    this.show('ledger', this.header(visit.name), h('p', { class: 'note' }, `${categoryName(category.name)}, ${t('perUnit', { amount: figure(visit.amount, lang), unit: unitOf(visit.unit) })}`),
      h('table', {}, h('thead', {}, h('tr', {}, ...(['share', 'kind', 'name', 'amount', 'place'] as const).map((k) => h('th', {}, t(k))))),
        h('tbody', {}, ...lines.map(row))));
  }

  help(): void {
    const rows: [string[], Key][] = [
      [['Z Q S D', 'W A S D'], 'kMove'], [[t('kMouse')], 'kLook'], [[t('kShift')], 'kRun'], [[t('kSpace')], 'kJump'], [['E'], 'kEnter'], [['X'], 'kExit'], [['R'], 'kBack'],
      [['F'], 'kCar'], [['J'], 'kMission'], [['T'], 'kSearch'], [['M'], 'kMap'], [['C'], 'kArcs'], [['V'], 'kVision'], [['L'], 'kLedger'], [['N'], 'kTime'], [['H'], 'kHelp'],
    ];
    this.show('guide', this.header(t('help')), h('dl', { class: 'sheet' }, ...rows.flatMap(([keys, label]) => [h('dt', {}, ...keys.map(key)), h('dd', {}, t(label))])), h('p', { class: 'note' }, t('sizeNote')));
  }

  brief(c: Case, name: string, go: () => void, drop: () => void): void {
    this.show('brief', h('h1', {}, t('mission')),
      h('p', {}, t('brief', { name, score: figure(c.total, current()), unit: unitOf(c.unit), pct: percent(c.share, current()) })),
      h('div', { class: 'actions' }, h('button', { class: 'main', autofocus: true, onclick: () => { this.close(); go(); } }, t('briefGo')), h('button', { onclick: () => { this.close(); drop(); } }, t('giveUp'))));
  }
  solved(c: Case, root: string, again: () => void): void {
    this.show('brief', h('h1', {}, `${t('solved')} ${'★'.repeat(c.doors <= c.par ? 3 : c.doors <= c.par + 3 ? 2 : 1)}`),
      h('p', {}, t('solvedText', { name: c.culpritName, root, pct: percent(c.share, current()), doors: c.doors, par: c.par })),
      h('div', { class: 'actions' }, h('button', { class: 'main', autofocus: true, onclick: () => { this.close(); again(); } }, t('again')), h('button', { onclick: () => this.close() }, t('stay'))));
  }
}
