// A visit from the title screen to a solved case, in a real browser on a real engine.
//   npm run build && npm run e2e
// VOLCA_ENGINE: the engine (default http://127.0.0.1:8080). CHROME: the browser. SHOTS: a folder for screenshots.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'fr-FR' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
let batches = 0;
page.on('request', (r) => { if (r.method() === 'POST' && /\/db\/[^/]+\/impacts\//.test(r.url())) batches++; });

const game = (f, a) => page.evaluate(f, a);
const until = (f, a, timeout = 20000) => page.waitForFunction(f, a, { timeout });
const hold = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };
let step = 0;
const done = async (what) => {
  step++;
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${String(step).padStart(2, '0')}.png` });
  console.log(`ok ${step} - ${what}`);
};

try {
  await page.goto(server.resolvedUrls.local[0]);
  await until(() => window.volcaville, null, 60000);
  await until(() => volcaville.scores.length && volcaville.scores.every((s) => s !== undefined), null, 300000);
  await done('the whole database is scored');

  await page.click('.go');
  await until(() => volcaville.place.at === 'street');
  await page.waitForTimeout(3500); // the camera flies down
  const before = await game(() => ({ ...volcaville.walker }));
  await hold('KeyW', 1000);
  const after = await game(() => ({ ...volcaville.walker }));
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) > 3, 'one second on foot');
  await hold('Space', 2500);
  assert.ok(await game(() => volcaville.walker.y) > 10);
  await done('walking, then flying');

  await page.keyboard.press('t');
  await page.keyboard.type('steel');
  await page.keyboard.press('Enter');
  await page.click('.pick button:nth-of-type(2)'); // go there now
  await until(() => !document.querySelector('.card').hidden);
  await done('search, and the building found is the one in front');

  await page.keyboard.press('e');
  await until(() => volcaville.place.at === 'hall');
  const first = await game(() => volcaville.place.hall.visit.processId);
  await page.waitForTimeout(800);
  assert.ok(await game(() => volcaville.place.hall.portals.some((p) => p.kind === 'supplier')));
  await game(() => { // stand before the first supplier's door, facing it
    const p = volcaville.place.hall.portals.find((d) => d.kind === 'supplier');
    Object.assign(volcaville.walker, { x: p.x + Math.sin(p.yaw) * 4, z: p.z + Math.cos(p.yaw) * 4 });
    volcaville.yaw = p.yaw;
  });
  await page.keyboard.down('KeyW');
  await until((id) => volcaville.place.at === 'hall' && volcaville.place.hall.visit.processId !== id, first);
  await page.keyboard.up('KeyW');
  await done('through a door to the supplier');

  await page.waitForTimeout(800);
  await page.keyboard.press('r');
  await until((id) => volcaville.place.at === 'hall' && volcaville.place.hall.visit.processId === id, first);
  await page.waitForTimeout(800);
  await page.keyboard.press('l');
  assert.ok(await page.locator('.ledger tbody tr').count() > 1);
  await page.keyboard.press('Escape');
  await until(() => volcaville.input.active); // the browser closes the panel a moment later
  await page.keyboard.press('x');
  await until(() => volcaville.place.at === 'street');
  await done('back, inventory, and out');

  // Once the game has the mouse, a click opens the door in front.
  if (!(await game(() => !!document.pointerLockElement))) await page.mouse.click(640, 300);
  await until(() => document.pointerLockElement);
  await game(() => document.exitPointerLock()); // what the browser does on Escape
  await until(() => volcaville.place.at === 'title');
  await page.click('.go');
  await until(() => volcaville.place.at === 'street' && volcaville.input.active);
  await done('the visitor takes the mouse back: pause, then resume');

  await page.waitForTimeout(500);
  await page.keyboard.press('f');
  await hold('KeyW', 1500);
  assert.ok(await game(() => volcaville.car.speed) > 5);
  await page.keyboard.press('f');
  await done('at the wheel');

  await page.keyboard.press('m');
  await page.waitForSelector('.bigmap');
  await page.keyboard.press('Escape');
  await until(() => !volcaville.panels.busy && volcaville.input.active);
  await page.keyboard.press('j');
  await page.click('.brief .main', { timeout: 60000 });
  await game(() => volcaville.enter(volcaville.case.root, 'street')); // a case opens at its own address
  await until(() => typeof volcaville.case.left === 'number');
  await game(() => volcaville.enter(volcaville.case.culprit, 'door'));
  await page.waitForFunction(() => volcaville.case?.solved && document.querySelector('.brief'), null, { timeout: 20000 });
  await done('map, and a case solved');

  const [here, other] = await game(() => volcaville.p.categories.map((c) => c.id));
  await game((id) => volcaville.setCategory(id), other);
  await until(() => volcaville.scored.size === 2, null, 300000);
  const asked = batches;
  await game((id) => volcaville.setCategory(id), here);
  assert.equal(await game(() => volcaville.scores === volcaville.scored.get(volcaville.category)), true);
  assert.equal(batches, asked, 'a category already seen is not asked again');
  await page.reload();
  await until(() => window.volcaville?.scored.size === 1, null, 300000);
  assert.ok(batches > asked, 'the data may have changed since: a new visit asks the engine again');
  await done('another impact category, back, and a new visit');

  assert.deepEqual(errors, []);
  await done('not one error in the console');
} finally {
  await browser.close();
  await server.close();
}
