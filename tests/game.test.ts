import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addresses, planCity, type Entry } from '../src/city/plan.ts';
import { baseFor, EngineError, latest, pageOf, patiently, pickCategories, spaceOf, toVisit, type RawActivity, type RawConsumers, type RawExchange, type RawImpacts } from '../src/engine.ts';
import { figure, linked, percent, unitOf } from '../src/format.ts';
import { arrange } from '../src/interior.ts';
import { candidates } from '../src/mission.ts';
import { judge, STEPS, type Pixels } from '../src/pixels.ts';
import { floorAt, pushOut, RUN, stepCar, stepFoot, TOP_SPEED, type Block, type Car, type Ground, type Walker } from '../src/player.ts';
import { lap, onLap } from '../src/world/loop.ts';
import { wrap } from '../src/world/signs.ts';

const near = (a: number, b: number, by = 1e-6): void => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

// ---- What the engine answers ----

const exchange = (position: number, flowName: string, e: RawExchange['exchange'], targetProcessId: string | null = null): RawExchange =>
  ({ position, flowName, unitName: 'kg', compartment: e.tag === 'BiosphereExchange' ? { name: 'air', sub: 'unspecified' } : null, targetLocation: null, targetProcessId, wasteRole: null, exchange: e });
const raw: RawActivity = { activity: {
  processId: 'steel', activityName: 'steel making', productName: 'steel', location: 'CH', productAmount: -1, productUnit: 'kg', description: ['Made up. UUID: 12-34'],
  exchanges: [
    exchange(0, 'steel', { tag: 'TechnosphereExchange', role: 'ReferenceProduct', amount: 1 }),
    exchange(1, 'pig iron', { tag: 'TechnosphereExchange', role: 'Input', amount: 0.9, location: 'RER' }, 'iron'),
    exchange(2, 'carbon dioxide', { tag: 'BiosphereExchange', direction: 'Emission', amount: 0.1 }),
    exchange(3, 'water', { tag: 'BiosphereExchange', direction: 'Resource', amount: 5 }),
    exchange(4, 'slag', { tag: 'WasteExchange', amount: 0.2 }, 'landfill'),
    exchange(5, 'unknown thing', { tag: 'TechnosphereExchange', role: 'Input', amount: 1 }),
  ] } };
const impacts: RawImpacts = { results: [{ methodId: 'gwp', methodName: 'Climate change', score: 2, unit: 'kg CO2-Eq', exchangeContributions: [
  { position: 1, contribution: 1.4, sharePct: 70 }, { position: 2, contribution: 0.1, sharePct: 5 },
  { position: 4, contribution: 0.4, sharePct: 20 }, { position: 5, contribution: 0.1, sharePct: 5 }] }] };
const used: RawConsumers = { results: { total: 40, results: [{ processId: 'car', productName: '', activityName: 'car making', location: 'DE' }] } };
const gwp = { id: 'gwp', name: 'Climate change', unit: 'kg CO2-Eq', collection: 'EF' };

test('a process keeps its lines, each with its share of the score', () => {
  const v = toVisit(raw, impacts, used);
  assert.deepEqual(v.lines.map((l) => l.kind), ['supplier', 'emission', 'resource', 'waste', 'supplier'], 'its own product is not one of its lines');
  assert.equal(v.lines[0].shares.get('gwp')?.share, 70);
  assert.equal(v.lines[1].place, 'air');
  assert.equal(v.text, 'Made up.');
  assert.equal(v.amount, 1, 'treating a kilogram is not "for -1 kg"');
  assert.equal(v.consumers[0].name, 'car making');
});

test('the hall accounts for the whole score', () => {
  const { doors, vats, rest, onSite } = arrange(toVisit(raw, impacts, used), gwp);
  assert.deepEqual(doors.map((l) => l.name), ['pig iron', 'slag']);
  assert.deepEqual(vats.map((l) => l.name), ['carbon dioxide'], 'no vat for what weighs nothing');
  assert.equal(rest, 5, 'a line without a process behind it goes with the others');
  near(70 + 20 + onSite + rest, 100);
});

test('categories: climate change first, details left out', () => {
  const c = (name: string, collection = 'EF'): typeof gwp => ({ id: name, name, unit: '', collection });
  const names = pickCategories([c('x', 'Other'), c('Acidification'), c('Climate change-Fossil'), c('Climate change'), c('Land use')]).map((k) => k.name);
  assert.deepEqual(names, ['Climate change', 'Acidification', 'Land use']);
  assert.equal(pickCategories([c('Cadmium'), c('Fossil CO2'), c('Water used')])[0].name, 'Fossil CO2', 'the nearest to climate change');
  assert.deepEqual(pickCategories([]), []);
});

// ---- Words and numbers ----

test('numbers read well in both languages', () => {
  assert.equal(figure(2.6349, 'fr'), '2,63');
  assert.equal(figure(0.0174, 'en'), '0.0174');
  assert.equal(figure(163000000, 'en'), '1.63 × 10⁸');
  assert.equal(figure(9.999e-7, 'en'), '1 × 10⁻⁶');
  assert.equal(figure(-2.5, 'en'), '-2.5');
  assert.equal(figure(0, 'fr'), '0');
  assert.equal(percent(75.8, 'en'), '76%');
  assert.equal(percent(0.004, 'en'), '< 0.1%');
  assert.equal(unitOf('kg CO2-Equivalents'), 'kg CO₂ eq');
});

test('a sign never overflows', () => {
  const measure = (s: string): number => s.length;
  for (const text of ['Steel, converter, low-alloyed, at plant', 'a'.repeat(60), 'one two', '']) {
    const rows = wrap(measure, text, 12, 2);
    assert.ok(rows.length <= 2 && rows.every((r) => r.length <= 12), JSON.stringify(rows));
  }
  assert.deepEqual(wrap(measure, 'one two', 12, 2), ['one two']);
});

// ---- Moving ----

const house: Block = { x0: 10, x1: 20, z0: -5, z1: 5, top: 8 };
const ground: Ground = { height: () => 0, blocks: () => [house] };
const still: Walker = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: true, aloft: 0 };
const EAST = -Math.PI / 2;
const walk = (from: Walker, intent: Parameters<typeof stepFoot>[1], yaw: number, seconds: number): Walker => {
  let w = from;
  for (let t = 0; t < seconds; t += 1 / 60) w = stepFoot(w, intent, yaw, 1 / 60, ground, true);
  return w;
};

test('walls stop walkers, and do not hold them', () => {
  const w = walk(still, { ahead: 1, side: 0, run: true, up: false }, EAST, 3);
  near(w.x, house.x0 - 0.45);
  assert.equal(w.y, 0);
  assert.ok(walk(w, { ahead: 1, side: 0, run: false, up: false }, EAST + Math.PI, 1).x < w.x - 4);
  assert.ok(walk(still, { ahead: 1, side: 0, run: true, up: false }, EAST + Math.PI, 1).x >= -RUN - 0.5);
});

test('the jetpack reaches a roof, which then carries', () => {
  let w = walk(still, { ahead: 0, side: 0, run: false, up: true }, EAST, 2.5);
  assert.ok(w.y > 12, 'up in the air');
  w = walk({ ...w, x: 15 }, { ahead: 0, side: 0, run: false, up: false }, EAST, 6);
  assert.equal(w.y, house.top);
  assert.ok(w.grounded);
  assert.equal(floorAt(ground, 15, 0, 0), 0, 'a roof above the head is no floor');
  assert.equal(pushOut(ground, 15, house.top, 0, 0.45).hit, false);
});

test('a car keeps its speed limit, brakes, and does not enter a building', () => {
  const wall: Ground = { height: () => 0, blocks: () => [{ x0: -50, x1: 50, z0: 400, z1: 420, top: 9 }] };
  let c: Car = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, steer: 0 };
  let bumped = 0;
  const drive = (intent: Parameters<typeof stepCar>[1], seconds: number): void => {
    for (let t = 0; t < seconds; t += 1 / 60) { const r = stepCar(c, intent, 1 / 60, wall, []); c = r.car; bumped = Math.max(bumped, r.bump); }
  };
  drive({ ahead: 1, side: 0, run: false, up: false }, 6);
  assert.ok(c.speed > 25 && c.speed <= TOP_SPEED);
  drive({ ahead: 1, side: 0, run: false, up: false }, 20);
  assert.ok(c.z < 400 && bumped > 20);
  c = { ...c, z: 0, speed: 30 };
  drive({ ahead: 0, side: 0, run: false, up: true }, 1);
  assert.equal(c.speed, 0);
});

test('traffic goes round the block without a jump', () => {
  const [hx, hz, r] = [60, 28, 5], total = lap(hx, hz, r);
  let last = onLap(hx, hz, r, 0);
  for (let s = 0.5; s <= total + 0.5; s += 0.5) {
    const at = onLap(hx, hz, r, s);
    assert.ok(Math.hypot(at.x - last.x, at.z - last.z) < 0.51, `jump at ${s}`);
    assert.ok(Math.abs(at.x) <= hx + 1e-6 && Math.abs(at.z) <= hz + 1e-6);
    last = at;
  }
  near(onLap(hx, hz, r, 7).x, onLap(hx, hz, r, 7 + total).x);
});

// ---- On a hosted engine ----

test('the page calls the engine its own address names', () => {
  assert.equal(spaceOf('/@ada/lab/city/'), '/@ada/lab');
  assert.equal(baseFor('/@ada/lab/city/index.html'), '/@ada/lab/api/v1');
  assert.equal(baseFor('/@volca/shared/city/'), '/@volca/shared/api/v1');
  for (const elsewhere of ['/', '/volcaville/', '/@ada', '/demo/@ada/lab/']) assert.equal(baseFor(elsewhere), '/api/v1');
});

test('the way back to Volca opens what the visitor is looking at', () => {
  assert.equal(pageOf('/@ada/lab', 'agribalyse', null), '/@ada/lab/db/agribalyse/activities');
  assert.equal(pageOf('/@ada/lab', 'my base #2', 'a1_b2'), '/@ada/lab/db/my%20base%20%232/activity/a1_b2');
  assert.equal(pageOf('/@ada/lab', '', null), '/@ada/lab/');
});

test('an engine that says "too many requests" is asked again, any other refusal is not', async () => {
  const { signal } = new AbortController();
  let asked = 0;
  const answer = await patiently(async () => { if (++asked < 4) throw new EngineError('slow down', 429); return 'scores'; }, signal, 1);
  assert.deepEqual([answer, asked], ['scores', 4]);
  asked = 0;
  await assert.rejects(patiently(async () => { asked++; throw new EngineError('no', 401); }, signal, 1), { status: 401 });
  assert.equal(asked, 1);
  const stop = new AbortController();
  const waiting = patiently(async () => { throw new EngineError('slow down', 429); }, stop.signal, 1);
  stop.abort();
  await assert.rejects(waiting);
});

test('the latest version of a public database opens first', () => {
  const base = (displayName: string): Parameters<typeof latest>[0][number] => ({ name: displayName, displayName, activityCount: 1 });
  assert.equal(latest([base('Mine'), base('BAFU 2026 v2'), base('BAFU 2026 v10'), base('BAFU 2026 v1')])?.name, 'BAFU 2026 v10');
  assert.equal(latest([base('Mine'), base('Other')])?.name, 'Mine');
  assert.equal(latest([]), undefined);
});

test('addresses in the terms of a licence become links, and nothing else does', () => {
  assert.deepEqual(linked('Terms (2026): https://a.example/t%201.pdf, please read'), ['Terms (2026): ', { href: 'https://a.example/t%201.pdf' }, ', please read']);
  assert.deepEqual(linked('javascript:alert(1)'), ['javascript:alert(1)']);
});

// ---- The rest ----

test('cases start from living processes that weigh something', () => {
  const entries: Entry[] = Array.from({ length: 60 }, (_, k) => ({ processId: `p${k}`, activityName: '', productName: `${k % 5 ? '' : 'obsolete '}thing ${k}`, productAmount: 1, location: 'CH', unit: 'kg', classification: { Category: `c${k % 3}` } }));
  const city = planCity(entries), scores = entries.map((_, k) => (k % 7 ? k : null)), ranks = entries.map((_, k) => k / 60);
  const found = candidates(city, scores, ranks, () => 0.5);
  assert.equal(new Set(found).size, found.length);
  assert.ok(found.length > 5 && found.every((k) => k % 5 !== 0 && k % 7 !== 0 && k / 60 > 0.35));
});

test('districts follow the broadest classification, even if it covers a little less', () => {
  const entries: Entry[] = Array.from({ length: 200 }, (_, k) => ({ processId: `p${k}`, activityName: '', productName: '', productAmount: 1, location: '', unit: 'kg',
    classification: { CPC: `product ${k % 90}`, ...(k > 4 && { ISIC: `24${k % 12}:branch ${k % 12}` }) } }));
  assert.deepEqual(addresses(entries)[10], { district: 'branch 10', street: 'product 10', path: '2410:branch 10' });
});

test('fewer pixels only when that is faster', () => {
  const start: Pixels = { step: 0, before: null, rest: 0 };
  const run = (p: Pixels, time: (step: number) => number, times: number): Pixels => { for (let k = 0; k < times; k++) p = judge(p, time(p.step)); return p; };
  assert.equal(run(start, () => 1 / 60, 50).step, 0);
  assert.equal(run(start, (s) => [0.05, 0.035, 0.022, 0.02][s], 50).step, 2, 'a slow graphics card');
  const busy = Array.from({ length: 60 }, (_, k) => run(start, () => 0.04, k).step);
  assert.ok(busy.filter((s) => s === 0).length > 50, 'held back by something else: sharp nearly all the time');
  assert.equal(run({ ...start, step: STEPS }, () => 1 / 60, 10).step, 0, 'sharp again once the machine is free');
});
