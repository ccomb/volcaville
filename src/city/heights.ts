/** From scores to skyline. A score is for 1 unit of product, so a process is only
 * ranked against those counted in the same unit: 1 kg never meets 1 km. */

/** null: the engine gave no score. undefined: not asked yet. */
export type Score = number | null | undefined;

/** For each process, the share (0 to 1) of same-unit processes scoring below it;
 * ties share the middle rank, a process alone in its unit sits at 0.5. */
export function ranks(units: readonly string[], scores: readonly Score[]): (number | null)[] {
  const out: (number | null)[] = new Array(units.length).fill(null);
  const byUnit = new Map<string, { index: number; score: number }[]>();
  units.forEach((unit, index) => {
    const score = scores[index];
    if (typeof score !== 'number' || !Number.isFinite(score)) return;
    const group = byUnit.get(unit);
    if (group) group.push({ index, score });
    else byUnit.set(unit, [{ index, score }]);
  });
  for (const group of byUnit.values()) {
    group.sort((a, b) => a.score - b.score);
    for (let from = 0; from < group.length; ) {
      let to = from;
      while (to < group.length && group[to].score === group[from].score) to++;
      for (let k = from; k < to; k++) out[group[k].index] = (from + to) / 2 / group.length;
      from = to;
    }
  }
  return out;
}

export const LOWEST = 7;
export const HIGHEST = 135;
/** Height of a lot still waiting for its score, or that will never have one. */
export const SITE = 0.6;

/** Metres. The sixth power keeps most of the city low: half of it under 10 m, one in ten above 75 m. */
export const heightOf = (rank: number | null): number =>
  rank === null ? SITE : LOWEST + (HIGHEST - LOWEST) * rank ** 6;
