// The game under an address of app.volca.run, whose rules are imitated here on a real engine:
// terms of use to accept, a limited number of scores per minute, a sleeping workspace, a session that ended.
//   npm run build && npm run hosted
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const root = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] });
const TERMS = { database: '', fingerprint: 'f00d', text: 'Terms of Use: https://terms.example/bafu.pdf', usage: null };

/** A page at an address, and what the server there answers instead of the engine. */
async function visit(space, instead) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-GB' });
  const page = await context.newPage(), asked = [];
  await page.route(`**${space}/**`, async (route) => {
    const url = new URL(route.request().url()), path = url.pathname.slice(space.length);
    if (!path.startsWith('/api/')) return route.fulfill({ response: await route.fetch({ url: root + path.replace(/^\/city\//, '') }) });
    asked.push(path);
    const refusal = instead(path, (await route.request().allHeaders()).cookie ?? '');
    if (refusal) return route.fulfill({ status: refusal[0], json: refusal[1] });
    return route.fulfill({ response: await route.fetch({ url: root + path.slice(1) + url.search }) });
  });
  await page.goto(`${root.slice(0, -1)}${space}/city/`);
  return { page, asked, close: () => context.close() };
}
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null);

try {
  {
    let scored = 0, refused = 0;
    const { page, asked, close } = await visit('/@volca/shared', (path, cookie) => {
      const db = /^\/api\/v1\/db\/([^/]+)\//.exec(path)?.[1];
      if (db && !/volca_terms=(\w+\.)*f00d/.test(cookie)) return [403, { error: 'terms first', terms: [{ ...TERMS, database: db }] }];
      if (path.includes('/impacts/') && !path.includes('/activity/') && ++scored % 5 === 0) { refused++; return [429, { error: 'slow down' }]; }
      return null;
    });
    await page.context().addCookies([{ name: 'volca_terms', value: 'beef', url: root }]);
    const accept = page.locator('.terms button');
    await accept.waitFor();
    assert.equal(await page.locator('.terms a').getAttribute('href'), 'https://terms.example/bafu.pdf');
    assert.equal(await accept.isDisabled(), true);
    await shot(page, 'terms');
    await page.locator('.terms input').check();
    await accept.click();
    await page.waitForFunction(() => window.volcaville?.scores.length && volcaville.scores.every((s) => s !== undefined), null, { timeout: 300000 });
    assert.ok(refused > 0, 'some scores were refused, then asked again');
    assert.equal((await page.context().cookies()).find((c) => c.name === 'volca_terms')?.value, 'beef.f00d', 'terms accepted elsewhere stay accepted');
    assert.equal(await page.locator('.credit a[href="/signup"]').count(), 1);
    assert.ok(asked.length > 5);
    await shot(page, 'public');
    const back = () => page.locator('.back').getAttribute('href');
    const base = await page.evaluate(() => `/@volca/shared/db/${volcaville.p.base}`);
    assert.equal(await back(), `${base}/activities`);
    await page.click('.go');
    const id = await page.evaluate(async () => { const id = volcaville.p.book.entries[0].processId; await volcaville.enter(id, 'street'); return id; });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => volcaville.place.at === 'title');
    assert.equal(await back(), `${base}/activity/${id}`, 'paused in a building: back to its process');
    await page.keyboard.press('Escape');
    const next = await page.evaluate(async () => {
      const id = volcaville.p.book.entries[1].processId, arrived = volcaville.enter(id, 'door');
      volcaville.pause(); // the browser takes the mouse back at any time, a door half open included
      await arrived;
      return id;
    });
    assert.equal(await back(), `${base}/activity/${next}`, 'a process that opens during the pause: back to that one');
    await shot(page, 'paused');
    const hall = await page.evaluateHandle(() => volcaville.paused.hall);
    await page.locator('.fields select').nth(1).selectOption({ index: 1 });
    assert.ok(await page.evaluate((before) => volcaville.paused.hall !== before, hall), 'another category, chosen in a building, redraws its shares');
    await page.keyboard.press('Escape');
    await page.keyboard.press('x');
    await page.waitForFunction(() => volcaville.place.at === 'street');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => volcaville.place.at === 'title');
    assert.equal(await back(), `${base}/activities`, 'out in the street again');
    await close();
    console.log(`ok - public engine: terms accepted, city whole after ${refused} refusals for haste, and the way back`);
  }
  for (const [status, words, link] of [[503, 'asleep', '/@ada/lab/'], [401, 'account', '/login?next=%2F%40ada%2Flab%2Fcity%2F']]) {
    const { page, close } = await visit('/@ada/lab', () => [status, { error: 'no' }]);
    await page.waitForSelector('.trouble');
    assert.match(await page.locator('.trouble').innerText(), new RegExp(words));
    assert.equal(await page.locator('.trouble a').getAttribute('href'), link);
    assert.equal(await page.locator('.credit a[href="/signup"]').count(), 0);
    assert.equal(await page.locator('.back').getAttribute('href'), '/@ada/lab/');
    await shot(page, String(status));
    await close();
    console.log(`ok - private engine answering ${status}: says why, and where to go`);
  }
} finally {
  await browser.close();
  await server.close();
}
