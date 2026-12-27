/** How many pixels to draw. One step gives up 18 % of the pixels each way; a step is kept only
 * if it pays: on a machine held back by something else, fewer pixels would blur for nothing. */

export const STEPS = 2;
export const SLOW = 1 / 38;
const SMOOTH = 1 / 55;

export interface Pixels {
  step: number;
  /** Step and frame time before the last change, while that change is being judged. */
  before: { step: number; time: number } | null;
  /** Measures to skip after a change that did not pay. */
  rest: number;
}

/** The next state, from the mean frame time (in seconds) of the last two seconds. */
export function judge(p: Pixels, time: number): Pixels {
  if (p.before) {
    const fewer = p.step > p.before.step;
    const pays = fewer ? time < p.before.time * 0.9 : time < SLOW;
    return pays ? { step: p.step, before: null, rest: 0 } : { step: p.before.step, before: null, rest: fewer ? 15 : 150 };
  }
  if (p.rest > 0) return { ...p, rest: p.rest - 1 };
  const step = time > SLOW ? Math.min(STEPS, p.step + 1) : time < SMOOTH ? Math.max(0, p.step - 1) : p.step;
  return step === p.step ? p : { step, before: { step: p.step, time }, rest: 0 };
}
