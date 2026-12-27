/** Height of the island at any point: volcano in the middle, flat town around it, beach, sea bed. */

const lattice = (i: number, j: number): number => {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
};
/** Smooth noise in [0, 1]. */
export function noise(x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j;
  const s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  const a = lattice(i, j) + (lattice(i + 1, j) - lattice(i, j)) * s;
  const b = lattice(i, j + 1) + (lattice(i + 1, j + 1) - lattice(i, j + 1)) * s;
  return a + (b - a) * t;
}

export interface Terrain {
  volcano: number; radius: number;
  /** Crater: radius of the rim, height of the lava. */
  rim: number; lava: number; summit: number;
  height(x: number, z: number): number;
}
export const SEA = -1.6;

export function terrainOf(volcano: number, radius: number): Terrain {
  const top = volcano * 0.62, rim = volcano * 0.13;
  const cone = (r: number, x: number, z: number): number => {
    const t = Math.max(0, 1 - r / volcano);
    const rough = noise(x / 85, z / 85) - 0.5 + 0.5 * (noise(x / 33, z / 33) - 0.5);
    return top * (0.22 * t + 0.95 * t * t) * (1 + 0.42 * rough * Math.min(1, t * 5) * (1 - t * 0.6));
  };
  const height = (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    if (r < volcano) {
      if (r >= rim) return cone(r, x, z);
      const edge = cone(rim, (x / (r || 1)) * rim, (z / (r || 1)) * rim);
      return edge - top * 0.13 * (1 - (r / rim) ** 2);
    }
    const out = r - radius - 35 - 70 * noise(x / 190 + 9, z / 190);
    if (out <= 0) return 0;
    const s = Math.min(1, out / 150);
    return -11 * s * s * (3 - 2 * s) + 0.6 * Math.sin(Math.min(1, out / 30) * Math.PI);
  };
  const summit = cone(rim, rim, 0);
  return { volcano, radius, rim, lava: summit - top * 0.1, summit, height };
}
