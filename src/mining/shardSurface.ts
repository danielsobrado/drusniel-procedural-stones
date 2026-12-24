import type { StoneBuildSettings } from '../stones/StoneGeneration';
import { buildStoneSurfaceData, type StoneSurfaceData } from '../stones/StoneSurface';
import type { RockShard } from './MiningTypes';
import { meshInPlace } from './ShardMesh';

/** Surface attributes of a shard, for `meshInPlace`: the skin as it was, and nothing growing on fresh faces. */
export function buildShardSurface(shard: Pick<RockShard, 'mesh' | 'origin' | 'fresh'>, settings: StoneBuildSettings): StoneSurfaceData {
  const surface = buildStoneSurfaceData(meshInPlace(shard), settings);
  return {
    ...surface,
    lichen: surface.lichen.map((value, vertex) => value * (1 - shard.fresh[vertex])),
    wetness: surface.wetness.map((value, vertex) => value * (1 - shard.fresh[vertex]))
  };
}
