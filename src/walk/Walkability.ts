const WELD_PRECISION = 1e3;
const MINIMUM_PATCH = 0.08;
const LEVEL_GAP = 0.2;

export interface WalkabilityReport {
  /** Square metres shallow enough to stand on, in patches big enough for feet. */
  readonly area: number;
  /** Average heights of the separate standing levels, lowest first. */
  readonly levels: readonly number[];
}

/** Find the standable patches of a stone and group them into levels. */
export function analyseWalkability(
  {
    positions,
    indices
  }: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> },
  scale: number,
  maxSlope: number
): WalkabilityReport {
  const minimumUp = Math.cos((maxSlope * Math.PI) / 180);
  const parents = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parents.get(root) !== root) {
      root = parents.get(root) ?? root;
    }
    parents.set(key, root);
    return root;
  };
  const keyOf = (offset: number): string => {
    const key = [0, 1, 2]
      .map((axis) => Math.round(positions[offset + axis] * WELD_PRECISION))
      .join(',');
    if (!parents.has(key)) {
      parents.set(key, key);
    }
    return key;
  };

  const faces: { key: string; area: number; height: number }[] = [];
  for (let face = 0; face < indices.length; face += 3) {
    const [a, b, c] = [indices[face] * 3, indices[face + 1] * 3, indices[face + 2] * 3];
    const u = [0, 1, 2].map((axis) => (positions[b + axis] - positions[a + axis]) * scale);
    const v = [0, 1, 2].map((axis) => (positions[c + axis] - positions[a + axis]) * scale);
    const normal = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0]
    ];
    const length = Math.hypot(...normal);
    if (length === 0 || normal[1] / length < minimumUp) {
      continue;
    }
    const [first, second, third] = [a, b, c].map(keyOf);
    parents.set(find(second), find(first));
    parents.set(find(third), find(first));
    faces.push({
      key: first,
      area: length / 2,
      height: ((positions[a + 1] + positions[b + 1] + positions[c + 1]) / 3) * scale
    });
  }

  const patches = new Map<string, { area: number; moment: number }>();
  for (const { key, area, height } of faces) {
    const root = find(key);
    const patch = patches.get(root) ?? { area: 0, moment: 0 };
    patches.set(root, { area: patch.area + area, moment: patch.moment + area * height });
  }
  const standing = [...patches.values()]
    .filter(({ area }) => area >= MINIMUM_PATCH)
    .map(({ area, moment }) => ({ area, height: moment / area }))
    .sort((left, right) => left.height - right.height);

  const levels: number[] = [];
  for (const { height } of standing) {
    if (levels.length === 0 || height - levels[levels.length - 1] > LEVEL_GAP) {
      levels.push(height);
    }
  }
  return { area: standing.reduce((sum, { area }) => sum + area, 0), levels };
}
