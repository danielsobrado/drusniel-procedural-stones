import { MATERIAL_CONFIG } from '../config/materialConfig';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import { breakSolid } from './breakSolid';
import type { Point, RockDamage, RockShard, Solid, Strike, StrikeResult } from './MiningTypes';
import { raise } from '../world/raise';

/** Share of a blow that a face struck at a flat angle still takes. */
const GRAZE = 0.35;
/** Marks kept: the first sets the pattern of the break, the last ones where cracks start. */
const MOST_MARKS = 16;
const PRECISION = 1e4;

export const NO_DAMAGE: RockDamage = { work: 0, marks: [] };

const volumes = new WeakMap<StoneMeshData, number>();

/** Volume of a mesh that is closed, or open only where it stands on the ground. */
export function meshVolume(mesh: StoneMeshData): number {
  let volume = volumes.get(mesh);
  if (volume === undefined) {
    volume = 0;
    const { positions: p, indices } = mesh;
    for (let at = 0; at < indices.length; at += 3) {
      const [a, b, c] = [indices[at] * 3, indices[at + 1] * 3, indices[at + 2] * 3];
      volume +=
        p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
        p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
        p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    }
    volume = Math.max(0, volume / 6);
    volumes.set(mesh, volume);
  }
  return volume;
}

/** Work that breaks a solid, in blows of a tool with a power of 1. */
export function workToBreak(solid: Pick<Solid, 'mesh' | 'material'>): number {
  const { breaking, materials } = MATERIAL_CONFIG;
  // Work goes into new surface, which grows more slowly than volume.
  return breaking.work * materials[solid.material].hardness * raise(meshVolume(solid.mesh), 2 / 3);
}

/** How far cracks have spread, from 0 to the number of stages. */
export function crackStage(solid: Pick<Solid, 'mesh' | 'material'>, damage: RockDamage): number {
  const share = damage.work / workToBreak(solid);
  return MATERIAL_CONFIG.breaking.stages.filter((stage) => share >= stage).length;
}

/** What a solid is worth once it is picked up, by material. */
export function yieldOf(solid: Pick<Solid, 'mesh' | 'material'>): Record<string, number> {
  const material = MATERIAL_CONFIG.materials[solid.material];
  return { [solid.material]: meshVolume(solid.mesh) * material.yield * (1 - material.crumble) };
}

/** Facing of the vertex nearest to a point. */
function facingAt({ positions, normals }: StoneMeshData, [x, y, z]: Point): Point {
  let [nearest, least] = [0, Infinity];
  for (let at = 0; at < positions.length; at += 3) {
    const reach = (positions[at] - x) ** 2 + (positions[at + 1] - y) ** 2 + (positions[at + 2] - z) ** 2;
    if (reach < least) {
      [nearest, least] = [at, reach];
    }
  }
  return [normals[nearest], normals[nearest + 1], normals[nearest + 2]];
}

const rounded = ([x, y, z]: Point): Point => [Math.round(x * PRECISION) / PRECISION, Math.round(y * PRECISION) / PRECISION, Math.round(z * PRECISION) / PRECISION];

/** Land a blow on a solid with the damage it has so far. `pieces` are those of a break worked out ahead. */
export function strikeRock(solid: Solid, damage: RockDamage, strike: Strike, pieces?: readonly RockShard[]): StrikeResult {
  const { breaking, materials, tools } = MATERIAL_CONFIG;
  const material = materials[solid.material];
  const tool = tools[strike.tool];
  if (material === undefined || tool === undefined) {
    throw new RangeError(`Unknown ${material === undefined ? `rock material "${solid.material}"` : `tool "${strike.tool}"`}.`);
  }
  if (tool.tier < material.tier) {
    return { damage, glanced: true, stage: crackStage(solid, damage), yields: {} };
  }
  const needed = workToBreak(solid);
  const facing = facingAt(solid.mesh, strike.point);
  const square = Math.min(1, Math.abs(facing[0] * strike.direction[0] + facing[1] * strike.direction[1] + facing[2] * strike.direction[2]));
  const work = tool.power * Math.max(0, strike.force ?? 1) * (GRAZE + (1 - GRAZE) * square);
  const mark = { point: rounded(strike.point), direction: rounded(strike.direction), work: Math.round(work * PRECISION) / PRECISION };
  const [first, ...later] = [...damage.marks, mark];
  const next: RockDamage = { work: damage.work + mark.work, marks: [first, ...later.slice(1 - MOST_MARKS)] };
  const done = Math.min(1, next.work / needed) - Math.min(1, damage.work / needed);
  const freed = meshVolume(solid.mesh) * material.yield * material.crumble * done;
  if (next.work < needed) {
    return { damage: next, glanced: false, stage: crackStage(solid, next), yields: { [solid.material]: freed } };
  }
  const stage = breaking.stages.length;
  if (solid.generation >= breaking.generations || meshVolume(solid.mesh) < breaking.smallest) {
    // Nothing worth keeping as a piece is left.
    return { damage: next, glanced: false, stage, shards: [], yields: { [solid.material]: freed + yieldOf(solid)[solid.material] } };
  }
  return { damage: next, glanced: false, stage, shards: pieces ?? breakSolid(solid, { strike, damage: next }), yields: { [solid.material]: freed } };
}
