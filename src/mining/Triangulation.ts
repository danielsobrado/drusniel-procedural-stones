const NEXT = [1, 2, 0] as const;
const LAST = [2, 0, 1] as const;
const FAR = 40;
const ON_EDGE = 1e-13;

/** Whether c lies left of the line from a to b, as twice the signed area. */
function turn(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/**
 * Fills outlines in the plane with triangles over all given points.
 * `outline` lists directed segments, two point indices each, with the inside on their left.
 * Returns counter-clockwise triangles, or undefined when the outline crosses itself.
 */
export function fillOutline(xs: readonly number[], ys: readonly number[], outline: readonly number[]): number[] | undefined {
  const count = xs.length;
  const [left, bottom] = [xs, ys].map((values) => values.reduce((least, value) => Math.min(least, value), Infinity));
  const [right, top] = [xs, ys].map((values) => values.reduce((most, value) => Math.max(most, value), -Infinity));
  const scale = 1 / Math.max(right - left, top - bottom, 1e-9);
  const px = new Float64Array(count + 3);
  const py = new Float64Array(count + 3);
  for (let index = 0; index < count; index += 1) {
    px[index] = (xs[index] - left) * scale;
    py[index] = (ys[index] - bottom) * scale;
  }
  px.set([-FAR, FAR, 0.5], count);
  py.set([-FAR, -FAR, FAR], count);

  /** Corners of each triangle, and the triangle across from each corner. */
  const corners: number[] = [count, count + 1, count + 2];
  const across: number[] = [-1, -1, -1];
  /** A triangle at each point. */
  const at = new Int32Array(count + 3);

  const side = (triangle: number, neighbour: number): number =>
    across[triangle * 3] === neighbour ? 0 : across[triangle * 3 + 1] === neighbour ? 1 : 2;
  const cornerOf = (triangle: number, point: number): number =>
    corners[triangle * 3] === point ? 0 : corners[triangle * 3 + 1] === point ? 1 : 2;
  const put = (triangle: number, a: number, b: number, c: number, na: number, nb: number, nc: number): void => {
    const base = triangle * 3;
    corners[base] = a;
    corners[base + 1] = b;
    corners[base + 2] = c;
    across[base] = na;
    across[base + 1] = nb;
    across[base + 2] = nc;
    at[a] = at[b] = at[c] = triangle;
  };
  const relink = (triangle: number, from: number, to: number): void => {
    if (triangle >= 0) {
      across[triangle * 3 + side(triangle, from)] = to;
    }
  };

  /** Swap the diagonal of the quad across from `corner`. */
  const flip = (triangle: number, corner: number): number => {
    const other = across[triangle * 3 + corner];
    const facing = side(other, triangle);
    const a = corners[triangle * 3 + corner];
    const b = corners[triangle * 3 + NEXT[corner]];
    const c = corners[triangle * 3 + LAST[corner]];
    const d = corners[other * 3 + facing];
    const [nb, nc] = [across[triangle * 3 + NEXT[corner]], across[triangle * 3 + LAST[corner]]];
    const [mc, mb] = [across[other * 3 + LAST[facing]], across[other * 3 + NEXT[facing]]];
    // The other triangle runs d, c, b.
    put(triangle, a, b, d, mb, other, nc);
    put(other, a, d, c, mc, nb, triangle);
    relink(mb, other, triangle);
    relink(nb, triangle, other);
    return other;
  };

  const inCircle = (a: number, b: number, c: number, d: number): boolean => {
    const [ax, ay, bx, by, cx, cy] = [px[a] - px[d], py[a] - py[d], px[b] - px[d], py[b] - py[d], px[c] - px[d], py[c] - py[d]];
    return (
      (ax * ax + ay * ay) * (bx * cy - cx * by) -
        (bx * bx + by * by) * (ax * cy - cx * ay) +
        (cx * cx + cy * cy) * (ax * by - bx * ay) >
      1e-15
    );
  };

  /** Turns and flips left before the outline counts as too tangled. */
  let patience = 200 * count + 2000;
  const settle = (stack: number[], point: number): void => {
    while (stack.length > 0 && patience > 0) {
      patience -= 1;
      const triangle = stack.pop()!;
      const corner = cornerOf(triangle, point);
      const other = across[triangle * 3 + corner];
      if (other < 0) {
        continue;
      }
      const opposite = corners[other * 3 + side(other, triangle)];
      if (inCircle(corners[triangle * 3], corners[triangle * 3 + 1], corners[triangle * 3 + 2], opposite)) {
        stack.push(triangle, flip(triangle, corner));
      }
    }
  };

  let recent = 0;
  const insert = (point: number): boolean => {
    let triangle = recent;
    let edge = -1;
    for (let step = 0; ; step += 1) {
      if (step > 4 * count + 16) {
        return false;
      }
      let worst = -ON_EDGE;
      let way = -1;
      let touched = 0;
      edge = -1;
      for (let corner = 0; corner < 3; corner += 1) {
        const a = corners[triangle * 3 + NEXT[corner]];
        const b = corners[triangle * 3 + LAST[corner]];
        const area = turn(px[a], py[a], px[b], py[b], px[point], py[point]);
        if (area < worst) {
          worst = area;
          way = corner;
        } else if (area <= ON_EDGE) {
          edge = corner;
          touched += 1;
        }
      }
      if (way < 0) {
        if (touched > 1) {
          // Two points at one place.
          return false;
        }
        break;
      }
      triangle = across[triangle * 3 + way];
      if (triangle < 0) {
        return false;
      }
    }
    recent = triangle;
    const first = corners.length / 3;
    if (edge < 0) {
      const [a, b, c] = [corners[triangle * 3], corners[triangle * 3 + 1], corners[triangle * 3 + 2]];
      const [na, nb, nc] = [across[triangle * 3], across[triangle * 3 + 1], across[triangle * 3 + 2]];
      put(triangle, point, a, b, nc, first, first + 1);
      put(first, point, b, c, na, first + 1, triangle);
      put(first + 1, point, c, a, nb, triangle, first);
      relink(na, triangle, first);
      relink(nb, triangle, first + 1);
      settle([triangle, first, first + 1], point);
      return true;
    }
    const other = across[triangle * 3 + edge];
    if (other < 0) {
      return false;
    }
    const facing = side(other, triangle);
    const a = corners[triangle * 3 + edge];
    const b = corners[triangle * 3 + NEXT[edge]];
    const c = corners[triangle * 3 + LAST[edge]];
    const d = corners[other * 3 + facing];
    const [nb, nc] = [across[triangle * 3 + NEXT[edge]], across[triangle * 3 + LAST[edge]]];
    const [mc, mb] = [across[other * 3 + LAST[facing]], across[other * 3 + NEXT[facing]]];
    put(triangle, point, a, b, nc, other, first);
    put(first, point, c, a, nb, triangle, first + 1);
    put(other, point, b, d, mb, first + 1, triangle);
    put(first + 1, point, d, c, mc, first, other);
    relink(nb, triangle, first);
    relink(mc, other, first + 1);
    settle([triangle, first, other, first + 1], point);
    return true;
  };

  for (let point = 0; point < count; point += 1) {
    if (!insert(point) || patience <= 0) {
      return undefined;
    }
  }

  /** Winding gained on entering a triangle over its edge across from a corner. */
  const gain = new Map<number, number>();
  const force = (from: number, to: number): boolean => {
    const crossed: number[] = [];
    let triangle = at[from];
    const start = triangle;
    do {
      patience -= 1;
      if (patience < 0) {
        return false;
      }
      const corner = cornerOf(triangle, from);
      const a = corners[triangle * 3 + NEXT[corner]];
      const b = corners[triangle * 3 + LAST[corner]];
      if (a === to || b === to) {
        return true;
      }
      const sideA = turn(px[from], py[from], px[to], py[to], px[a], py[a]);
      const sideB = turn(px[from], py[from], px[to], py[to], px[b], py[b]);
      if (sideA < 0 && sideB > 0) {
        crossed.push(a, b);
        let current = triangle;
        let over = corner;
        for (let step = 0; step < corners.length; step += 1) {
          const next = across[current * 3 + over];
          if (next < 0) {
            return false;
          }
          const facing = side(next, current);
          const apex = corners[next * 3 + facing];
          if (apex === to) {
            break;
          }
          const area = turn(px[from], py[from], px[to], py[to], px[apex], py[apex]);
          if (Math.abs(area) < 1e-15) {
            return false;
          }
          // Leave over the edge that the line crosses next: right of it on one end, left on the other.
          over = area > 0 ? NEXT[facing] : LAST[facing];
          const [p, q] = [corners[next * 3 + NEXT[over]], corners[next * 3 + LAST[over]]];
          crossed.push(p, q);
          current = next;
        }
        break;
      }
      triangle = across[triangle * 3 + NEXT[corner]];
    } while (triangle !== start && triangle >= 0);
    if (crossed.length === 0) {
      return false;
    }
    let tries = crossed.length * 16 + 64;
    while (crossed.length > 0) {
      tries -= 1;
      if (tries < 0) {
        return false;
      }
      const [a, b] = crossed.splice(0, 2);
      let current = at[a];
      const begin = current;
      let apex = -1;
      do {
        patience -= 1;
        if (patience < 0) {
          return false;
        }
        const corner = cornerOf(current, a);
        if (corners[current * 3 + NEXT[corner]] === b) {
          apex = LAST[corner];
          break;
        }
        current = across[current * 3 + NEXT[corner]];
      } while (current !== begin && current >= 0);
      if (apex < 0) {
        return false;
      }
      const other = across[current * 3 + apex];
      const c = corners[current * 3 + apex];
      const d = corners[other * 3 + side(other, current)];
      const convex =
        turn(px[c], py[c], px[d], py[d], px[a], py[a]) * turn(px[c], py[c], px[d], py[d], px[b], py[b]) < 0;
      if (!convex) {
        crossed.push(a, b);
        continue;
      }
      flip(current, apex);
      const sideC = turn(px[from], py[from], px[to], py[to], px[c], py[c]);
      const sideD = turn(px[from], py[from], px[to], py[to], px[d], py[d]);
      if (c !== from && c !== to && d !== from && d !== to && sideC * sideD < 0) {
        crossed.push(c, d);
      }
    }
    return true;
  };

  const limit = count + 3;
  for (let segment = 0; segment < outline.length; segment += 2) {
    if (!force(outline[segment], outline[segment + 1])) {
      return undefined;
    }
  }
  for (let segment = 0; segment < outline.length; segment += 2) {
    const [a, b] = [outline[segment], outline[segment + 1]];
    gain.set(a * limit + b, (gain.get(a * limit + b) ?? 0) + 1);
    gain.set(b * limit + a, (gain.get(b * limit + a) ?? 0) - 1);
  }

  const total = corners.length / 3;
  const winding = new Int8Array(total).fill(127);
  const open = [at[count]];
  winding[open[0]] = 0;
  const inside: number[] = [];
  while (open.length > 0) {
    const triangle = open.pop()!;
    const level = winding[triangle];
    if (level < 0 || level > 1) {
      return undefined;
    }
    if (level === 1) {
      inside.push(corners[triangle * 3], corners[triangle * 3 + 1], corners[triangle * 3 + 2]);
    }
    for (let corner = 0; corner < 3; corner += 1) {
      const next = across[triangle * 3 + corner];
      if (next >= 0) {
        // The neighbour runs this edge from b to a, with itself on the left.
        const a = corners[triangle * 3 + NEXT[corner]];
        const b = corners[triangle * 3 + LAST[corner]];
        const reached = level + (gain.get(b * limit + a) ?? 0);
        if (winding[next] === 127) {
          winding[next] = reached;
          open.push(next);
        } else if (winding[next] !== reached) {
          return undefined;
        }
      }
    }
  }
  return inside;
}
