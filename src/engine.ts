/** The Volca engine, seen from the city: what it is asked, and its answers cut down to what is shown. */

import type { Entry } from './city/plan.ts';
import type { Score } from './city/heights.ts';

/** The workspace a page address names on app.volca.run (/@ada/lab), or nothing elsewhere. */
export const spaceOf = (path: string): string => /^\/@[^/]+\/[^/]+(?=\/)/.exec(path)?.[0] ?? '';
/** Never taken from the query: a link could then send the visitor's session to another server. */
export const baseFor = (path: string): string =>
  (spaceOf(path) ? `${spaceOf(path)}/api/v1` : (import.meta.env?.VITE_VOLCA_API ?? '/api/v1').replace(/\/$/, ''));
const PAGE_PATH = globalThis.location?.pathname ?? '/';
export const SPACE = spaceOf(PAGE_PATH);
const BASE = baseFor(PAGE_PATH);

export interface Database {
  name: string; displayName: string; activityCount: number;
  /** An older engine says nothing of licences. */
  licence?: { name: string | null; url: string | null; text?: string | null; permissions: { permission: string; granted: boolean }[] };
}
/** Terms of use to accept before a database is read, and what they let its publisher count. */
export interface Terms { database: string; text: string; fingerprint: string; usage: 'anonymous' | 'organizations' | null }
export interface Category { id: string; name: string; unit: string; collection: string }
export interface Catalogue { fingerprint: string; entries: Entry[] }

export class EngineError extends Error {
  /** HTTP status, 0 when nothing answered. */
  readonly status: number;
  readonly terms: Terms[];
  constructor(message: string, status: number, terms: Terms[] = [], cause?: unknown) {
    super(message, { cause });
    this.status = status;
    this.terms = terms;
  }
}

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(BASE + path, init);
  } catch (cause) {
    if (init?.signal?.aborted) throw cause;
    throw new EngineError('unreachable', 0, [], cause);
  }
  if (!response.ok) {
    const text = await response.text();
    let terms: Terms[] = [];
    try { terms = (JSON.parse(text) as { terms?: Terms[] }).terms ?? []; } catch { /* not an answer of the engine */ }
    throw new EngineError(`${response.status} ${text.slice(0, 200)}`, response.status, terms);
  }
  return response.json() as Promise<T>;
}

const seg = encodeURIComponent;

/** A public engine counts what one address asks in a minute: past it, wait and ask again. */
export async function patiently<T>(request: () => Promise<T>, signal: AbortSignal, pause = 10_000): Promise<T> {
  for (let tries = 0; ; tries++) {
    try { return await request(); } catch (e) {
      if (signal.aborted || tries >= 30 || !(e instanceof EngineError) || e.status !== 429) throw e;
    }
    await new Promise((resolve) => setTimeout(resolve, pause));
    signal.throwIfAborted();
  }
}

/** Remembers accepted terms where Volca's own pages do, so nobody is asked twice. */
export function accept(terms: readonly Terms[]): void {
  const known = /(?:^|; )volca_terms=([^;]*)/.exec(document.cookie)?.[1].split('.').filter(Boolean) ?? [];
  document.cookie = `volca_terms=${[...new Set([...known, ...terms.map((x) => x.fingerprint)])].join('.')}; path=/; max-age=31536000; SameSite=Lax`;
}

export async function databases(): Promise<Database[]> {
  const { databases } = await ask<{ databases: (Database & { status: string })[] }>('/db');
  // Halls show what a process is made of, and scores: a licence that refuses either closes the city.
  const closed = (d: Database): boolean => d.licence?.permissions.some((p) => !p.granted && ['inventory', 'scores'].includes(p.permission)) ?? false;
  return databases.filter((d) => d.status === 'loaded' && d.activityCount > 0 && !closed(d));
}

/** The base opened when none was chosen: the latest BAFU or Agribalyse, or the first there is. */
export const latest = (bases: readonly Database[]): Database | undefined =>
  bases.filter((b) => /bafu|agribalyse/i.test(`${b.name} ${b.displayName}`))
    .sort((a, b) => b.displayName.localeCompare(a.displayName, 'en', { numeric: true }))[0] ?? bases[0];

/** The impact categories offered: those of the first method collection that knows climate change, without
 * the ones that only detail another ("Climate change-Fossil" beside "Climate change"). */
export async function categories(): Promise<Category[]> {
  return pickCategories(await ask<Category[]>('/methods'));
}
export const isClimate = (c: Category): boolean => /climate change|global warming|changement climatique|\bGWP/i.test(c.name);
export function pickCategories(all: readonly Category[]): Category[] {
  const collection = all.find(isClimate)?.collection ?? all[0]?.collection;
  const own = all.filter((c) => c.collection === collection);
  const main = own.filter((c) => !own.some((o) => o !== c && c.name.length > o.name.length && c.name.startsWith(o.name)
    && /^\s*[-_:(]/.test(c.name.slice(o.name.length))));
  const first = (c: Category): number => (isClimate(c) ? 2 : /CO2|carbon/i.test(c.name) ? 1 : 0);
  return main.sort((a, b) => first(b) - first(a) || a.name.localeCompare(b.name));
}

const PAGE = 5000;
export async function catalogue(db: string): Promise<Catalogue> {
  type Page = { fingerprint: string; total: number; entries: Entry[] };
  const page = (offset: number): Promise<Page> => ask(`/db/${seg(db)}/catalogue?limit=${PAGE}&offset=${offset}`);
  const first = await page(0);
  const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / PAGE) - 1) }, (_, k) => page((k + 1) * PAGE)));
  return { fingerprint: first.fingerprint, entries: [first, ...rest].flatMap((p) => p.entries) };
}

type Batch = { results: { processId: string; impacts: { results: { score: number | null }[] } }[] };

/** Scores of every process for one category, handed over in batches as the engine computes them.
 * Kept in the browser afterwards, under the catalogue's fingerprint: edited data are scored again. */
export async function scores(
  db: string, book: Catalogue, category: Category, onBatch: (done: number, scores: Score[]) => void, signal: AbortSignal,
): Promise<void> {
  const ids = book.entries.map((e) => e.processId);
  const out: Score[] = new Array(ids.length).fill(undefined);
  const key = `https://volcaville.invalid/${[db, book.fingerprint, category.collection, category.id].map(seg).join('/')}`;
  // No cache outside a secure context: the city is then scored at each visit.
  const cache = await globalThis.caches?.open('volcaville-scores-1').catch(() => undefined);
  const known = await cache?.match(key);
  if (known) {
    const kept = (await known.json()) as Score[];
    if (kept.length === ids.length) { onBatch(ids.length, kept); return; }
  }
  // A hosted engine may refuse large batches, and an older one does not tell.
  const { max_batch_activities } = await ask<{ max_batch_activities: number | null }>('/hosting').catch(() => ({ max_batch_activities: null }));
  const size = Math.max(1, Math.min(600, max_batch_activities ?? 400));
  const at = new Map(ids.map((id, k) => [id, k]));
  // Batches are drawn from everywhere at once, so the first ranks already tell something of the whole city.
  const batches: string[][] = Array.from({ length: Math.ceil(ids.length / size) }, () => []);
  ids.forEach((id, k) => batches[k % batches.length].push(id));
  let done = 0;
  // One at a time: the engine solves them one by one anyway, and a shared one has other people to answer.
  for (const batch of batches) {
    const body = JSON.stringify({ processIds: batch });
    const answer = await patiently(() => ask<Batch>(`/db/${seg(db)}/impacts/${seg(category.collection)}/${seg(category.id)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal,
    }), signal);
    for (const id of batch) out[at.get(id)!] = null; // what the engine leaves out has no score
    for (const r of answer.results) out[at.get(r.processId)!] = r.impacts.results[0]?.score ?? null;
    done += batch.length;
    onBatch(done, out);
  }
  await cache?.put(key, new Response(JSON.stringify(out))).catch(() => undefined); // full disk: compute again next time
}

export interface Share { contribution: number; share: number }
export type LineKind = 'supplier' | 'emission' | 'resource' | 'waste' | 'coproduct';
/** One line of a process: something consumed, emitted or taken from nature. */
export interface Line {
  kind: LineKind; name: string; amount: number; unit: string; place: string;
  /** The process at the other end, when the engine knows it. */
  processId: string | null;
  /** By impact category: what this line and all that lies behind it weigh in the score (in %). */
  shares: Map<string, Share>;
}
export interface Consumer { processId: string; name: string; location: string }
export interface Visit {
  processId: string; name: string; activity: string; location: string; amount: number; unit: string;
  text: string; lines: Line[]; scores: { id: string; name: string; score: number; unit: string }[];
  consumers: Consumer[]; consumerCount: number;
}

export interface RawExchange {
  position: number; unitName: string; flowName: string; compartment: { name: string; sub: string } | null;
  targetLocation: string | null; targetProcessId: string | null; wasteRole: string | null;
  exchange: { tag: string; role?: string; direction?: string; amount: number; location?: string };
}
export interface RawActivity {
  activity: {
    processId: string; activityName: string; productName: string; location: string; productAmount: number; productUnit: string;
    description: string[]; exchanges: RawExchange[];
  };
}
export interface RawImpacts {
  results: { methodId: string; methodName: string; score: number; unit: string;
    exchangeContributions: { position: number; contribution: number; sharePct: number }[] }[];
}
export interface RawConsumers {
  results: { total: number; results: { processId: string; productName: string; activityName: string; location: string }[] };
}

const kindOf = ({ exchange }: RawExchange): LineKind | null => {
  if (exchange.tag === 'BiosphereExchange') return exchange.direction === 'Emission' ? 'emission' : 'resource';
  switch (exchange.role) {
    case 'ReferenceProduct': case 'ReferenceInput': return null;
    case 'Input': return 'supplier';
    case 'Coproduct': case 'AvoidedProduct': return 'coproduct';
    default: return 'waste';
  }
};

export function toVisit(raw: RawActivity, impacts: RawImpacts, used: RawConsumers): Visit {
  const a = raw.activity;
  const byPosition = new Map<number, Map<string, Share>>();
  for (const r of impacts.results) for (const c of r.exchangeContributions) {
    const shares = byPosition.get(c.position) ?? new Map<string, Share>();
    shares.set(r.methodId, { contribution: c.contribution, share: c.sharePct });
    byPosition.set(c.position, shares);
  }
  const lines = a.exchanges.flatMap((e): Line[] => {
    const kind = kindOf(e);
    return kind === null ? [] : [{
      kind, name: e.flowName, amount: e.exchange.amount, unit: e.unitName, processId: e.targetProcessId,
      place: e.compartment ? [e.compartment.name, e.compartment.sub].filter((s) => s && s !== 'unspecified').join(', ')
        : (e.targetLocation ?? e.exchange.location ?? ''),
      shares: byPosition.get(e.position) ?? new Map(),
    }];
  });
  return {
    processId: a.processId, name: a.productName || a.activityName, activity: a.activityName, location: a.location,
    amount: Math.abs(a.productAmount), unit: a.productUnit, text: a.description.join(' ').replace(/;?\s*UUID: \S+/, '').trim(), lines,
    scores: impacts.results.map((r) => ({ id: r.methodId, name: r.methodName, score: r.score, unit: r.unit })),
    consumers: used.results.results.map((c) => ({ processId: c.processId, name: c.productName || c.activityName, location: c.location })),
    consumerCount: used.results.total,
  };
}

export async function visit(db: string, id: string, collection: string): Promise<Visit> {
  const at = `/db/${seg(db)}/activity/${seg(id)}`;
  const [activity, impacts, consumers] = await Promise.all([
    ask<RawActivity>(at),
    ask<RawImpacts>(`${at}/impacts/${seg(collection)}?exchange-contributions=true&top-flows=1`),
    ask<RawConsumers>(`${at}/consumers?max-depth=1&limit=12`),
  ]);
  return toVisit(activity, impacts, consumers);
}

export interface Hotspot { processId: string; productName: string; location: string; contribution: number; sharePct: number }
/** The upstream process whose own emissions weigh most in a score. */
export async function hotspot(db: string, id: string, category: Category): Promise<{ total: number; unit: string; first: Hotspot | null }> {
  const r = await ask<{ totalScore: number; unit: string; activities: Hotspot[] }>(
    `/db/${seg(db)}/activity/${seg(id)}/contributing-activities/${seg(category.collection)}/${seg(category.id)}?limit=1`);
  return { total: r.totalScore, unit: r.unit, first: r.activities[0] ?? null };
}

/** How many doors separate a process from one upstream, at best. */
export async function doorsBetween(db: string, from: string, to: string): Promise<number> {
  const { path } = await ask<{ path: unknown[] }>(`/db/${seg(db)}/activity/${seg(from)}/path-to?target-id=${seg(to)}`);
  return path.length - 1;
}
