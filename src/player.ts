/** How a body moves: on foot, in the air, at the wheel. No three.js, no keyboard: numbers in, numbers out. */

export interface Block { x0: number; x1: number; z0: number; z1: number; top: number }
export interface Ground {
  /** Height of the bare ground. */
  height(x: number, z: number): number;
  /** Solid blocks standing near a point. */
  blocks(x: number, z: number): Iterable<Block>;
}
export interface Walker { x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: boolean; aloft: number }
export interface Car { x: number; y: number; z: number; yaw: number; speed: number; steer: number }
/** Ahead and side in [-1, 1]; `up` is the jump key, held for the jetpack. */
export interface Intent { ahead: number; side: number; run: boolean; up: boolean }

const STEP = 0.75;
const GRAVITY = 24;
export const WALK = 6.5, RUN = 13, FLY = 46;

const within = (b: Block, x: number, z: number, r: number): boolean => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r;

/** What the feet rest on at a point: the ground, or the highest roof not above them. */
export function floorAt(g: Ground, x: number, y: number, z: number): number {
  let floor = g.height(x, z);
  for (const b of g.blocks(x, z)) if (within(b, x, z, 0.1) && b.top <= y + STEP) floor = Math.max(floor, b.top);
  return floor;
}

/** Slides a point out of the walls by the shortest way. */
export function pushOut(g: Ground, x: number, y: number, z: number, r: number): { x: number; z: number; hit: boolean } {
  let hit = false;
  for (const b of g.blocks(x, z)) {
    if (!within(b, x, z, r) || b.top <= y + STEP) continue;
    const left = x - (b.x0 - r), right = b.x1 + r - x, back = z - (b.z0 - r), front = b.z1 + r - z;
    const least = Math.min(left, right, back, front);
    if (least === left) x = b.x0 - r;
    else if (least === right) x = b.x1 + r;
    else if (least === back) z = b.z0 - r;
    else z = b.z1 + r;
    hit = true;
  }
  return { x, z, hit };
}

const toward = (from: number, to: number, most: number): number => from + Math.max(-most, Math.min(most, to - from));

export function stepFoot(w: Walker, intent: Intent, yaw: number, dt: number, g: Ground, jets: boolean): Walker {
  const flying = jets && intent.up && !w.grounded && w.aloft > 0.22;
  const top = w.grounded ? (intent.run ? RUN : WALK) : flying ? FLY : Math.max(WALK, Math.min(FLY, Math.hypot(w.vx, w.vz)));
  const size = Math.max(1, Math.hypot(intent.ahead, intent.side));
  const ahead = intent.ahead / size, side = intent.side / size;
  // Yaw 0 looks towards -z, as cameras do.
  const wx = (-Math.sin(yaw) * ahead + Math.cos(yaw) * side) * top, wz = (-Math.cos(yaw) * ahead - Math.sin(yaw) * side) * top;
  const grip = (w.grounded ? 70 : flying ? 38 : 12) * dt;
  const vx = toward(w.vx, wx, grip), vz = toward(w.vz, wz, grip);
  let vy = w.vy - GRAVITY * dt;
  if (w.grounded && intent.up) vy = 8.2;
  else if (flying) vy = toward(w.vy, 24, 46 * dt);
  const free = pushOut(g, w.x + vx * dt, w.y, w.z + vz * dt, 0.45);
  let y = w.y + vy * dt;
  const floor = floorAt(g, free.x, Math.max(y, w.y), free.z);
  // Going down a slope or a kerb, feet stay on the ground.
  const lands = vy <= 0 && (y <= floor || (w.grounded && y - floor < STEP));
  if (lands) { y = floor; vy = 0; }
  return { x: free.x, y, z: free.z, vx, vy, vz, grounded: lands, aloft: lands ? 0 : w.aloft + dt };
}

export const TOP_SPEED = 44;
/** Yaw 0 drives towards +z, as the models face. */
export function stepCar(c: Car, intent: Intent, dt: number, g: Ground, others: readonly { x: number; z: number }[]): { car: Car; bump: number } {
  const steer = toward(c.steer, -intent.side, 5 * dt);
  const braking = intent.up || (intent.ahead < 0 && c.speed > 0.5);
  let speed = braking ? toward(c.speed, 0, 42 * dt)
    : intent.ahead ? c.speed + intent.ahead * (intent.ahead > 0 ? 17 * (1 - Math.max(0, c.speed) / (TOP_SPEED * 1.12)) : 11) * dt
    : toward(c.speed, 0, 5 * dt);
  speed = Math.max(-12, Math.min(intent.run ? TOP_SPEED * 1.3 : TOP_SPEED, speed));
  const yaw = c.yaw + steer * dt * (speed / (3.4 + Math.abs(speed) * 0.42)) * 1.15;
  let x = c.x + Math.sin(yaw) * speed * dt, z = c.z + Math.cos(yaw) * speed * dt, bump = 0;
  for (const along of [1.5, -1.4]) {
    const px = x + Math.sin(yaw) * along, pz = z + Math.cos(yaw) * along;
    const free = pushOut(g, px, c.y, pz, 1.05);
    if (free.hit) { x += free.x - px; z += free.z - pz; bump = Math.max(bump, Math.abs(speed)); }
  }
  for (const o of others) {
    const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz) || 1;
    if (d < 2.9) { x += (dx / d) * (2.9 - d); z += (dz / d) * (2.9 - d); bump = Math.max(bump, Math.abs(speed)); }
  }
  if (bump) speed *= Math.max(0, 1 - 4 * dt) * 0.93;
  return { car: { x, y: floorAt(g, x, c.y, z), z, yaw, speed, steer }, bump };
}
