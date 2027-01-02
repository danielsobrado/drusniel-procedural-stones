import { fingerprintMesh, type StoneMeshData } from '../world/stones/StoneGeometry';
import type { Solid } from './MiningTypes';

/** Any mesh of a host: metres, y up, without the turn of the rock. */
export interface RawMesh {
  readonly positions: ArrayLike<number>;
  readonly normals: ArrayLike<number>;
  /** Absent for a mesh with three corners of its own to each triangle. */
  readonly indices?: ArrayLike<number>;
  /** Linear colour of the skin by vertex, which the pieces carry on. */
  readonly colors?: ArrayLike<number>;
}

const SCALARS = ['tones', 'wears', 'bounces', 'mosses', 'minerals', 'weatherings', 'cavities'] as const;
/** What 16-bit corners can name. */
const MOST_VERTICES = 65_536;

/** A rock that did not come from this library, as a solid to break. */
export function solidFromMesh({ positions, normals, indices, colors }: RawMesh, { material, seed }: Pick<Solid, 'material' | 'seed'>): Solid {
  const count = positions.length / 3;
  if (count > MOST_VERTICES) {
    throw new RangeError(`A rock to break has at most ${MOST_VERTICES} vertices, not ${count}.`);
  }
  const places = Float32Array.from(positions);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  places.forEach((value, at) => {
    low[at % 3] = Math.min(low[at % 3], value);
    high[at % 3] = Math.max(high[at % 3], value);
  });
  const corners = indices === undefined ? Uint16Array.from({ length: count }, (_, at) => at) : Uint16Array.from(indices);
  const radius = Math.max(high[0] - low[0], high[2] - low[2]) / 2;
  const height = high[1] - low[1];
  const scalars = Object.fromEntries(SCALARS.map((name) => [name, new Float32Array(count)])) as unknown as Pick<StoneMeshData, (typeof SCALARS)[number]>;
  return {
    material,
    seed,
    generation: 0,
    mesh: {
      ...scalars,
      positions: places,
      normals: Float32Array.from(normals),
      // Colours are only carried on together with gains.
      scanGains: new Float32Array(count * 3).fill(1),
      scanColors: colors === undefined ? new Float32Array(count * 3).fill(0.5) : Float32Array.from(colors),
      indices: corners,
      metrics: {
        vertexCount: count,
        triangleCount: corners.length / 3,
        height,
        contactRadius: radius,
        footprintRadius: radius,
        materialHeight: height,
        materialFootprintRadius: radius,
        embed: 0,
        bedding: 0,
        silhouetteVariant: 'weathered',
        fractureAzimuth: 0,
        contactOffsetX: 0,
        contactOffsetZ: 0,
        fingerprint: fingerprintMesh(places, scalars.tones)
      }
    }
  };
}
