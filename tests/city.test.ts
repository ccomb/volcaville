import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heightOf, HIGHEST, LOWEST, ranks, SITE } from '../src/city/heights.ts';
import { addresses, doorstep, gilbert, insideWalls, lotAt, planCity, type Entry } from '../src/city/plan.ts';
import { distanceAlong, routeTo } from '../src/city/route.ts';
import { emblemOf, isObsolete, themeOf } from '../src/city/themes.ts';

const entry = (k: number, classification: Record<string, string>, more: Partial<Entry> = {}): Entry => ({
  processId: `p${k}`, activityName: `thing ${k}`, productName: `thing ${k}`, location: 'CH', unit: 'kg', classification, ...more,
});
/** 1,500 processes in 12 categories of very different sizes. */
const entries = Array.from({ length: 1500 }, (_, k) => {
  const c = Math.floor(12 * (k / 1500) ** 2);
  return entry(k, { Category: `category ${c}`, SubCategory: `street ${c}\\${k % 7}` });
});
const city = planCity(entries);

test('every process gets one lot, and is found standing on it', () => {
  assert.equal(new Set(city.lots.map((l) => l.process)).size, entries.length);
  for (const lot of city.lots) {
    assert.equal(lotAt(city, lot.x, lot.z), lot);
    assert.ok(insideWalls(lot, lot.x, lot.z));
    const step = doorstep(lot);
    assert.ok(!insideWalls(lot, step.x, step.z));
  }
});

test('blocks never overlap each other nor the volcano', () => {
  assert.equal(new Set(city.cells.map((c) => `${c.i},${c.j}`)).size, city.cells.length);
  for (const c of city.cells) assert.ok(Math.hypot(c.x, c.z) > city.volcano);
});

test('the same catalogue always gives the same city', () => {
  assert.deepEqual(planCity(entries).lots, city.lots);
});

test('an empty catalogue and a tiny one are cities too', () => {
  assert.equal(planCity([]).lots.length, 0);
  assert.ok(Number.isFinite(planCity([]).radius));
  assert.equal(planCity(entries.slice(0, 3)).lots.length, 3);
});

test('the curve visits each square once, one step at a time', () => {
  for (const [w, h] of [[8, 8], [10, 6], [6, 14]]) {
    const seen = [...gilbert(w, h)];
    assert.equal(new Set(seen.map(String)).size, w * h);
    seen.slice(1).forEach(([x, y], k) => assert.ok(Math.hypot(x - seen[k][0], y - seen[k][1]) < 1.5));
  }
});

test('districts: case does not split them, codes are dropped, paths are cut where the city gets varied', () => {
  const [a, b] = addresses([entry(1, { Category: 'Electricity' }), entry(2, { Category: 'electricity' }), entry(3, { Category: 'Wood' })]);
  assert.equal(a.district, b.district);
  assert.equal(a.path, b.path);
  const twins = addresses([entry(1, { Category: 'food/others' }), entry(2, { Category: 'energy/others' })]);
  assert.deepEqual(twins.map((n) => n.district), ['food', 'energy'], 'no deeper than needed');
  const deep = addresses(Array.from({ length: 40 }, (_, k) => entry(k, { Category: `all/kind ${k % 10}/others`, Type: k ? 'thing' : 'other thing' })));
  assert.equal(deep[13].district, 'kind 3', 'neither the two very uneven types, nor a first step all share');
  assert.equal(addresses([entry(1, { ISIC: '3510:Electric power' }), entry(2, { ISIC: '0111:Growing of cereals' })])[0].district, 'Electric power');
  const nested = addresses([
    entry(1, { Category: 'material\\Agricultural\\Wheat' }), entry(2, { Category: 'material\\Food\\Bread' }), entry(3, { Category: 'transport\\Road\\Van' }),
  ]);
  assert.deepEqual(nested.map((n) => n.district), ['Agricultural', 'Food', 'Road']);
  assert.equal(nested[0].street, 'Wheat');
  const triplets = addresses(['plastic', 'glass', 'steel'].flatMap((m) => ['reuse', 'end of life'].flatMap((l) => [1, 2].map((k) => entry(k, { Category: `${m}/packaging/${l}` })))));
  assert.equal(new Set(triplets.map((n) => n.district)).size, new Set(triplets.map((n) => n.path)).size, 'one name for one district');
  assert.ok(triplets.some((n) => n.district === 'steel / packaging / end of life'));
  assert.equal(addresses([entry(1, {})])[0].district, '?');
});

test('a score is ranked among processes of the same unit only', () => {
  const r = ranks(['kg', 'kg', 'km', 'kg', 'kg'], [1, 1000, 5, null, 1]);
  assert.deepEqual(r, [1 / 3, 2.5 / 3, 0.5, null, 1 / 3]);
});

test('height grows with rank, and no score means no building', () => {
  assert.equal(heightOf(null), SITE);
  assert.equal(heightOf(0), LOWEST);
  assert.equal(heightOf(1), HIGHEST);
  assert.ok(heightOf(0.5) < 10 && heightOf(0.9) > 70);
});

test('a route follows streets, and ends before the right door', () => {
  const from = doorstep(city.lots[0]);
  for (const lot of [city.lots[700], city.lots[1499], city.lots[1]]) {
    const path = routeTo(city, from, lot);
    const end = path[path.length - 1];
    assert.equal(end.x, lot.x);
    assert.ok(Math.abs(end.z - lot.z) < 30);
    path.slice(1).forEach((p, k) => assert.ok(p.x === path[k].x || p.z === path[k].z, 'streets meet at right angles, the kerb included'));
    assert.ok(distanceAlong(path) < 4 * (Math.abs(end.x - from.x) + Math.abs(end.z - from.z)) + 500);
  }
  assert.ok(routeTo(city, { x: 0, z: 0 }, city.lots[5]).length >= 2, 'even from the crater');
});

test('themes and rooftop objects follow the words', () => {
  assert.equal(themeOf('electronics waste'), 'waste');
  assert.equal(themeOf('transport systems'), 'transport');
  assert.equal(themeOf('zzz', 'Growing of rice'), 'farm');
  assert.equal(emblemOf('Electricity, at wind power plant 2MW', '', 'energy'), 'turbine');
  assert.equal(emblemOf('Transport, aircraft, passenger', '', 'transport'), 'plane');
  assert.equal(emblemOf('zzz', '', 'farm'), 'silo');
  assert.ok(isObsolete('xxx Electricity, production mix MX') && isObsolete('energy, obsolete') && !isObsolete('steel'));
});
