import type { MeshNumbers } from '../export/meshTools';
import type { RockPart, RockScene } from '../library/rockScene';
import { toShare, type PackTint } from './packFormat';

/** Bodies that are drawn in one go. */
export interface PackMesh {
  readonly numbers: MeshNumbers;
  readonly tint: Omit<PackTint, 'origin'>;
  /** Where the mesh stands, unless its numbers are in the scene's own space already. */
  readonly pose?: Pick<RockPart, 'position' | 'yaw' | 'scale'>;
}

const STILL = { position: [0, 0, 0], yaw: 0, scale: 1 } as const;

/** Bodies with ore keep a space of their own, since veins run through it. */
function poseOf({ material, position, yaw, scale }: RockPart): PackMesh['pose'] {
  const placed = yaw !== 0 || scale !== 1 || position.some((value) => value !== 0);
  return material !== undefined && placed ? { position, yaw, scale } : undefined;
}

function tintOf({ surface: { mossColor, lichenColor }, material }: RockPart): PackMesh['tint'] {
  const three = (values: Float32Array): PackTint['moss'] => [values[0], values[1], values[2]];
  return {
    moss: three(mossColor),
    lichen: three(lichenColor),
    ...(material !== undefined && { vein: [...material.origin, material.solid ? 3 : 2] as const })
  };
}

function join(parts: readonly RockPart[], tint: PackMesh['tint'], pose: PackMesh['pose'], icy: boolean): PackMesh {
  const count = parts.reduce((sum, { mesh }) => sum + mesh.positions.length / 3, 0);
  const indices = new Uint32Array(parts.reduce((sum, { mesh }) => sum + mesh.indices.length, 0));
  const [positions, normals] = [new Float32Array(count * 3), new Float32Array(count * 3)];
  const [colors, growth, surfaces] = [new Float32Array(count * 4), new Float32Array(count * 4), new Float32Array(count * 4)];
  const cover = new Float32Array(count * 2);
  const ice = new Float32Array(icy ? count * 2 : 0);
  let [vertex, corner] = [0, 0];
  for (const { mesh, surface, ...place } of parts) {
    const { position: [x, y, z], yaw, scale } = pose === undefined ? place : STILL;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    for (const index of mesh.indices) {
      indices[corner++] = index + vertex;
    }
    if (mesh.ice !== undefined) {
      ice.set(mesh.ice, vertex * 2);
    }
    for (let at = 0; at < mesh.positions.length / 3; at += 1, vertex += 1) {
      const from = at * 3;
      const to = vertex * 3;
      const [px, py, pz] = [mesh.positions[from], mesh.positions[from + 1], mesh.positions[from + 2]];
      const [nx, ny, nz] = [mesh.normals[from], mesh.normals[from + 1], mesh.normals[from + 2]];
      positions.set([x + (px * cos + pz * sin) * scale, y + py * scale, z + (pz * cos - px * sin) * scale], to);
      normals.set([nx * cos + nz * sin, ny, nz * cos - nx * sin], to);
      colors.set(surface.colors.subarray(from, from + 3), vertex * 4);
      for (let axis = 0; axis < 3; axis += 1) {
        growth[vertex * 4 + axis] = toShare('growth', surface.growthPosition[from + axis]);
      }
      growth[vertex * 4 + 3] = surface.growthSeed[at];
      surfaces.set([surface.weathering[at], surface.wetness[at], surface.lichen[at], mesh.wears[at]], vertex * 4);
      cover.set([toShare('moss', surface.moss[at]), toShare('bedding', surface.bedding[at])], vertex * 2);
    }
  }
  return {
    tint,
    pose,
    numbers: {
      count,
      indices,
      attributes: { POSITION: positions, NORMAL: normals, COLOR_0: colors, _GROWTH: growth, _SURFACE: surfaces, _COVER: cover, ...(icy && { _ICE: ice }) }
    }
  };
}

/** Join the bodies of a scene as far as they can be drawn together. */
export function packMeshes({ parts }: RockScene): PackMesh[] {
  const groups = new Map<string, RockPart[]>();
  for (const part of parts) {
    const key = JSON.stringify([tintOf(part), poseOf(part), part.mesh.ice !== undefined]);
    groups.set(key, [...(groups.get(key) ?? []), part]);
  }
  return [...groups.values()].map((group) => join(group, tintOf(group[0]), poseOf(group[0]), group[0].mesh.ice !== undefined));
}
