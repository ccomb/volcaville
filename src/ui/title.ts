import { accept, pageOf, SPACE, type Category, type Database, type Terms } from '../engine.ts';
import { linked } from '../format.ts';
import { categoryName, current, speak, t, type Key, type Lang } from '../i18n.ts';
import { set, settings } from '../settings.ts';
import { h } from './dom.ts';

export type Trouble = 'noEngine' | 'noBase' | 'asleep' | 'account' | 'tooMany' | 'error';
const HINT: { [K in Trouble]?: Key } = { noEngine: 'noEngineHint', noBase: 'noBaseHint', asleep: 'asleepHint', account: 'accountHint' };
const away = (href: string, text: string): HTMLElement => h('a', { href, target: '_blank', rel: 'noopener' }, text);
/** What a publisher wrote, its web addresses made links. */
const written = (text: string): (HTMLElement | string)[] => linked(text).map((x) => (typeof x === 'string' ? x : away(x.href, x.href)));
/** Title screen, and pause menu once the visit has begun. */
export class Title {
  readonly root = h('div', { class: 'title' });
  bases: Database[] = [];
  categories: Category[] = [];
  base = '';
  category = '';
  /** The process whose building the visitor stands in, when paused there. */
  process: string | null = null;
  ready = false;
  begun = false;
  trouble: Trouble | null = null;
  /** Terms of use to accept before the city opens. */
  terms: Terms[] = [];
  private readonly on: { start(): void; category(id: string): void; language(): void; sound(on: boolean): void };

  constructor(on: Title['on']) { this.on = on; this.draw(); }

  draw(): void {
    const field = (label: string, value: string, options: [string, string][], change: (v: string) => void, wide = false): HTMLElement => {
      const select = h('select', {}, ...options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
      select.addEventListener('change', () => change(select.value));
      select.disabled = options.length === 0;
      return h('label', { class: wide ? 'wide' : undefined }, label, select);
    };
    // Another database or quality is another city: the page starts again with it.
    const restart = (change: Parameters<typeof set>[0]): void => { set(change); location.replace(location.pathname); };
    const base = this.bases.find((b) => b.name === this.base), licence = base?.licence;
    const link = licence?.url && /^https?:/.test(licence.url) ? licence.url : null;
    const rights = licence?.name ? [link ? away(link, licence.name) : licence.name] : licence?.text ? written(licence.text) : [];
    const n = (v: number): string => v.toLocaleString(current());
    this.root.replaceChildren(h('div', {},
      SPACE ? h('a', { class: 'back', href: pageOf(SPACE, this.base, this.process) }, t('backToVolca')) : null,
      h('h1', {}, 'Volcaville'), h('p', { class: 'tag' }, this.begun ? t('menu') : t('tagline')), this.begun ? null : h('p', { class: 'pitch' }, t('pitch')),
      this.trouble && this.alarm(this.trouble),
      h('div', { class: 'fields' },
        field(t('database'), this.base, this.bases.map((b) => [b.name, `${b.displayName} (${n(b.activityCount)} ${t('processes')})`]), (db) => restart({ db }), true),
        field(t('category'), this.category, this.categories.map((c) => [c.id, categoryName(c.name)]), (id) => { this.category = id; set({ category: id }); this.on.category(id); }, true),
        h('div', { class: 'wide three' }, field(t('language'), current(), [['fr', 'Français'], ['en', 'English']], (lang) => { speak(lang as Lang); set({ lang: lang as Lang }); this.draw(); this.on.language(); }),
        field(t('quality'), settings.quality, [['high', t('high')], ['low', t('low')]], (q) => restart({ quality: q as 'low' | 'high' })),
        field(t('sound'), settings.sound ? 'on' : 'off', [['on', t('on')], ['off', t('off')]], (s) => { set({ sound: s === 'on' }); this.on.sound(s === 'on'); }))),
      this.terms.length ? this.agreement() : h('div', { class: 'row' }, h('button', { class: 'main go', disabled: !this.ready, onclick: () => this.on.start() },
        this.begun ? t('resume') : this.ready || this.trouble ? t('enter') : t('loading'))),
      h('div', { class: 'credit' },
        SPACE === '/@volca/shared' ? h('p', {}, `${t('yours')} `, h('a', { href: '/signup' }, t('signUp'))) : null,
        base && rights.length ? h('p', {}, `${t('data')} ${base.displayName}. `, ...(licence?.name ? [`${t('licence')} `] : []), ...rights) : null,
        h('p', {}, away('https://www.volca.run', t('openVolca')))),
    ));
  }
  private alarm(trouble: Trouble): HTMLElement {
    const hint = HINT[trouble];
    return h('div', { class: 'trouble', role: 'alert' }, h('b', {}, t(trouble)), hint ? `${t(hint)} ` : null,
      h('div', { class: 'row' },
        SPACE && (trouble === 'asleep' || trouble === 'noBase') ? h('a', { href: `${SPACE}/` }, t('openSpace')) : null,
        SPACE && trouble === 'account' ? h('a', { href: `/login?next=${encodeURIComponent(location.pathname)}` }, t('signIn')) : null,
        h('button', { onclick: () => location.reload() }, t('retry'))));
  }
  private agreement(): HTMLElement {
    const go = h('button', { class: 'main', disabled: true, onclick: () => { accept(this.terms); location.reload(); } }, t('termsGo'));
    const box = h('input', { type: 'checkbox' });
    box.addEventListener('change', () => { go.disabled = !box.checked; });
    return h('div', { class: 'terms' },
      ...this.terms.flatMap((x) => [h('h2', {}, t('terms', { name: this.bases.find((b) => b.name === x.database)?.displayName ?? x.database })), h('p', {}, ...written(x.text)),
        x.usage ? h('p', {}, t(x.usage === 'anonymous' ? 'usageAnonymous' : 'usageOrganizations')) : null]),
      h('label', {}, box, t('termsAgree')), go);
  }
  show(on: boolean): void { this.root.hidden = !on; if (on) { this.draw(); this.root.querySelector<HTMLButtonElement>('.go')?.focus(); } }
}
