const KEY_SPAN = 2048;
const KEY_HALF = KEY_SPAN / 2;

type Distance = (x: number, y: number, z: number) => number;

/**
 * Smooth distances read from a lattice that is filled where it is asked, for
 * questions so soft and so many that the field itself would be a waste.
 */
export function latticeOf(distance: Distance, pitch: number): Distance {
  const known = new Map<number, number>();
  const at = (x: number, y: number, z: number): number => {
    const key = (x + KEY_HALF) + ((y + KEY_HALF) + (z + KEY_HALF) * KEY_SPAN) * KEY_SPAN;
    let value = known.get(key);
    if (value === undefined) {
      value = distance(x * pitch, y * pitch, z * pitch);
      known.set(key, value);
    }
    return value;
  };
  return (px, py, pz) => {
    const x = Math.floor(px / pitch);
    const y = Math.floor(py / pitch);
    const z = Math.floor(pz / pitch);
    const u = px / pitch - x;
    const v = py / pitch - y;
    const w = pz / pitch - z;
    const row = (dy: number, dz: number): number => at(x, y + dy, z + dz) * (1 - u) + at(x + 1, y + dy, z + dz) * u;
    return (row(0, 0) * (1 - v) + row(1, 0) * v) * (1 - w) + (row(0, 1) * (1 - v) + row(1, 1) * v) * w;
  };
}
