import type { Score } from './city/heights.ts';
import type { City } from './city/plan.ts';
import { doorsBetween, hotspot, type Category } from './engine.ts';
import type { Entry } from './city/plan.ts';

/** Carbon investigation: from a process, walk up to the single upstream one that weighs most. */
export interface Case {
  root: string; culprit: string; culpritName: string;
  total: number; unit: string; share: number;
  /** Doors on the shortest way, and doors gone through so far. */
  par: number; doors: number;
  /** Doors left from the last building entered; null: the culprit is not upstream of it. */
  left: number | null | undefined;
  solved: boolean;
}

/** Fair cases only: scored, alive, neither trivial nor lost in the crowd. */
export function candidates(city: City, scores: readonly Score[], ranks: readonly (number | null | undefined)[], random: () => number): number[] {
  const fit = city.lots.filter((l) => !l.obsolete && (scores[l.process] ?? 0) > 0 && (ranks[l.process] ?? 0) > 0.35).map((l) => l.process);
  const out: number[] = [];
  while (fit.length && out.length < 14) out.push(fit.splice(Math.floor(random() * fit.length), 1)[0]);
  return out;
}

export async function openCase(db: string, entries: readonly Entry[], category: Category, among: readonly number[]): Promise<Case | null> {
  for (const k of among) {
    const root = entries[k].processId;
    const { total, unit, first } = await hotspot(db, root, category);
    if (!first || first.processId === root || first.sharePct < 20 || total <= 0) continue;
    const par = await doorsBetween(db, root, first.processId).catch(() => null);
    if (par === null || par < 1 || par > 6) continue;
    return { root, culprit: first.processId, culpritName: first.productName, total, unit, share: first.sharePct, par, doors: 0, left: undefined, solved: false };
  }
  return null;
}
