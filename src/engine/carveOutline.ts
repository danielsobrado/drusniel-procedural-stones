import type { Carve } from '../world/stones/carve/Carve';

type Flat = readonly [number, number];

const ARC = 10;
const DEGREE = Math.PI / 180;

/** Rim of a carving where it meets the face, as places across and up. */
function rimOf({ kind, width, height }: Carve): Flat[] {
  const half = width / 2;
  const around = (from: number, to: number, place: (angle: number) => Flat): Flat[] =>
    Array.from({ length: ARC + 1 }, (_, step) => place(from + ((to - from) * step) / ARC));
  switch (kind) {
    case 'crack':
      return around(0, Math.PI * 2, (angle) => [Math.cos(angle) * half, (Math.sin(angle) * height) / 2]);
    case 'opening': {
      const top = Math.min(half, height);
      return [[-half, 0], ...around(Math.PI, 0, (angle) => [Math.cos(angle) * half, height - top + Math.sin(angle) * top]), [half, 0]];
    }
    case 'ledge':
    case 'plateau':
      return [[-half, 0], [-half, kind === 'ledge' ? height : 0.4], [half, kind === 'ledge' ? height : 0.4], [half, 0]];
  }
}

/** Ends of the lines that show a carving: its rim, the same rim at its far end, and what joins them. */
export function carveOutline(carve: Carve): number[] {
  const { kind, at: [x, y, z], yaw, turn, depth, width } = carve;
  const [sin, cos] = [Math.sin(yaw * DEGREE), Math.cos(yaw * DEGREE)];
  const [lean, stand] = [Math.sin(turn * DEGREE), Math.cos(turn * DEGREE)];
  const place = ([a, b]: Flat, into: number): number[] => {
    const [across, up] = [a * stand + b * lean, b * stand - a * lean];
    return [x + across * cos + into * sin, y + up, z - across * sin + into * cos];
  };
  const [near, far] = kind === 'plateau' ? [-width / 2, width / 2] : [0, depth];
  // A crack closes to a line at its end.
  const taper = kind === 'crack' ? 0 : 1;
  const rim = rimOf(carve);
  const end = rim.map(([a, b]): Flat => [a * taper, b]);
  const ring = (points: readonly Flat[], into: number): number[] =>
    points.flatMap((point, index) => [...place(point, into), ...place(points[(index + 1) % points.length], into)]);
  const step = Math.max(1, Math.floor(rim.length / 4));
  const joins = rim.flatMap((point, index) => (index % step === 0 ? [...place(point, near), ...place(end[index], far)] : []));
  return [...ring(rim, near), ...ring(end, far), ...joins];
}
