export interface IndexedMesh {
  readonly positions: Float32Array;
  readonly indices: Uint16Array;
}

type Vector3 = readonly [number, number, number];

const GOLDEN_RATIO = (1 + Math.sqrt(5)) / 2;
const WELD_PRECISION = 1e5;

const CORNERS: readonly Vector3[] = [
  [-1, GOLDEN_RATIO, 0], [1, GOLDEN_RATIO, 0], [-1, -GOLDEN_RATIO, 0], [1, -GOLDEN_RATIO, 0],
  [0, -1, GOLDEN_RATIO], [0, 1, GOLDEN_RATIO], [0, -1, -GOLDEN_RATIO], [0, 1, -GOLDEN_RATIO],
  [GOLDEN_RATIO, 0, -1], [GOLDEN_RATIO, 0, 1], [-GOLDEN_RATIO, 0, -1], [-GOLDEN_RATIO, 0, 1]
];

const FACES: readonly Vector3[] = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
];

function lerp(a: Vector3, b: Vector3, amount: number): Vector3 {
  return [
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount
  ];
}

/** Welded unit icosphere with each edge split into `detail + 1` segments. */
export function createIcosphere(detail: number): IndexedMesh {
  const columns = detail + 1;
  const positions: number[] = [];
  const indices: number[] = [];
  const welded = new Map<string, number>();

  const vertex = (point: Vector3): number => {
    const length = Math.hypot(point[0], point[1], point[2]);
    const unit = point.map((value) => value / length);
    const key = unit.map((value) => Math.round(value * WELD_PRECISION)).join(',');
    const existing = welded.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const index = positions.length / 3;
    positions.push(...unit);
    welded.set(key, index);
    return index;
  };

  for (const [first, second, third] of FACES) {
    const a = CORNERS[first];
    const b = CORNERS[second];
    const c = CORNERS[third];
    const grid: number[][] = [];
    for (let column = 0; column <= columns; column += 1) {
      const start = lerp(a, c, column / columns);
      const end = lerp(b, c, column / columns);
      const rows = columns - column;
      grid.push(
        Array.from({ length: rows + 1 }, (_, row) =>
          vertex(rows === 0 ? start : lerp(start, end, row / rows))
        )
      );
    }
    for (let column = 0; column < columns; column += 1) {
      const rows = columns - column;
      for (let row = 0; row < rows; row += 1) {
        indices.push(grid[column][row + 1], grid[column + 1][row], grid[column][row]);
        if (row < rows - 1) {
          indices.push(grid[column][row + 1], grid[column + 1][row + 1], grid[column + 1][row]);
        }
      }
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint16Array(indices) };
}
