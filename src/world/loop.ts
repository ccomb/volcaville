/** Going round a block, clockwise seen from the sky: cars keep right, so each block has its own lane
 * and two rounds never cross. Position on it is a function of the distance covered, nothing to store. */
export interface Spot { x: number; z: number; yaw: number }

export const lap = (hx: number, hz: number, r: number): number => 4 * (hx - r) + 4 * (hz - r) + 2 * Math.PI * r;

/** Rounded rectangle of half sizes hx, hz around the origin; yaw 0 looks south (+z), PI/2 east. */
export function onLap(hx: number, hz: number, r: number, distance: number): Spot {
  const total = lap(hx, hz, r), arc = (Math.PI * r) / 2;
  let s = ((distance % total) + total) % total;
  for (let side = 0; ; side = (side + 1) % 4) {
    const yaw = Math.PI / 2 - (side * Math.PI) / 2;
    const dx = Math.round(Math.sin(yaw)), dz = Math.round(Math.cos(yaw)); // ahead; (dz, -dx) points outwards
    const along = side % 2 ? hz : hx, out = side % 2 ? hx : hz, straight = 2 * (along - r);
    if (s < straight) {
      const t = s - (along - r);
      return { x: dx * t + dz * out, z: dz * t - dx * out, yaw };
    }
    s -= straight;
    if (s < arc) {
      const a = s / r, t = along - r + r * Math.sin(a), o = out - r + r * Math.cos(a);
      return { x: dx * t + dz * o, z: dz * t - dx * o, yaw: yaw - a };
    }
    s -= arc;
  }
}
