import './ui/style.css';
import { planCity } from './city/plan.ts';
import { catalogue, categories, databases, EngineError, latest, SPACE } from './engine.ts';
import { Game } from './game.ts';
import { current, speak } from './i18n.ts';
import { settings } from './settings.ts';
import { Stage } from './stage.ts';
import { Title, type Trouble } from './ui/title.ts';
import { loadModels } from './world/shared.ts';

speak(settings.lang ?? current());
const ui = document.querySelector<HTMLElement>('#ui')!;
let game: Game | null = null;
const title = new Title({
  start: () => game?.start(),
  category: (id) => game?.setCategory(id),
  language: () => game?.relabel(),
  sound: (on) => game?.sound.toggle(on),
  process: () => game?.process ?? null,
});
ui.append(title.root);

async function boot(): Promise<void> {
  const [bases, cats] = await Promise.all([databases(), categories()]);
  title.bases = bases;
  title.categories = cats;
  const asked = new URLSearchParams(location.search).get('db') ?? settings.db;
  const base = bases.find((b) => b.name === asked) ?? latest(bases);
  const category = cats.find((c) => c.id === settings.category) ?? cats[0];
  if (!base || !category) { title.trouble = 'noBase'; title.draw(); return; }
  title.base = base.name;
  title.category = category.id;
  title.draw();
  const [book, models] = await Promise.all([catalogue(base.name), loadModels(), document.fonts.load('600 20px Inter'), document.fonts.load('800 20px Inter')]);
  const stage = new Stage(document.querySelector<HTMLCanvasElement>('#view')!, settings.quality === 'high');
  game = new Game({ stage, models, base: base.name, book, city: planCity(book.entries), categories: cats, category, title, ui });
  title.ready = true;
  title.draw();
  Object.assign(window, { volcaville: game }); // for the end-to-end test, and the curious
}
const troubleOf = (e: unknown): Trouble => {
  if (!(e instanceof EngineError)) return 'error';
  switch (e.status) {
    case 0: return 'noEngine';
    case 401: case 403: return 'account';
    case 429: return 'tooMany';
    case 502: case 503: return SPACE ? 'asleep' : 'noEngine';
    default: return 'error';
  }
};
boot().catch((e: unknown) => {
  if (e instanceof EngineError && e.terms.length) title.terms = e.terms;
  else { console.error(e); title.trouble = troubleOf(e); }
  title.draw();
});
