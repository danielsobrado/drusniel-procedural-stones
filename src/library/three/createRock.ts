import * as THREE from 'three';
import { isFacetedRockId } from '../../config/facetedRockConfig';
import { isFormationId } from '../../config/formationConfig';
import type { LevelSpec } from '../../config/libraryConfig';
import { createOutlineMaterial, OUTLINE_NAME } from '../../engine/OutlineMaterial';
import type { StageDressing } from '../../dressing/StageDressing';
import { resolveCarpet, resolveSheeting } from '../../stones/StoneLayerSettings';
import type { IndexedPositions } from '../../world/stones/MeshSignals';
import { isPhysicalStyle } from '../../world/stones/StoneStyle';
import type { PieceSet } from '../../world/stones/pieces/PieceGeometry';
import type { DressingPlan } from '../../dressing/StageDressing';
import { normalizeRockRecipe, type RockGroundSettings } from '../RockRecipe';
import { settleRockScene, type GroundHeight, type RockScene } from '../rockScene';
import { createRockCollision } from '../collision';
import { createClearance, createGroundContact, type GroundContact } from './groundContact';
import { RockBuilder } from './RockBuilder';
import { createRockMaterial, qualityTier, type RockMaterialOptions } from './rockMaterial';
import { massifHeight } from '../massifPart';
import { createRockMeshes } from './rockObject';

/** The host's ground, in world space. */
export interface RockGround extends Partial<RockGroundSettings> {
  /** Height of the ground; level at 0 when absent. */
  readonly heightAt?: GroundHeight;
  /** Colour map repeating every `tile` metres across world x and z. Rocks take its colour at their foot. */
  readonly map?: THREE.Texture;
}

export interface RockOptions extends Omit<RockMaterialOptions, 'ground' | 'packed'> {
  /** Where the rock stands; its height follows the ground. */
  readonly position?: { readonly x: number; readonly z: number };
  readonly ground?: RockGround;
  /** Levels of detail, nearest first, instead of the recipe's own. One level gives a plain group. */
  readonly levels?: readonly LevelSpec[];
  /** Shared builder with a worker; without one, geometry is built on the calling thread. */
  readonly builder?: RockBuilder;
  /** Bake occlusion and grow moss fronds, in short slices after the rock is returned. Default true. */
  readonly dressing?: boolean;
  /** Plant the recipe's ground cover too. Needs `ground.map` and `dressing`. Default false. */
  readonly cover?: boolean;
  /** Plant the recipe's trees, and those that frame its view. Needs `ground.map` and `dressing`. Default false. */
  readonly trees?: boolean;
  /** Geometry of the outside mesh a recipe names. */
  readonly model?: IndexedPositions;
  /** Geometry of the detail pieces that a recipe with the `pieces` source names. */
  readonly pieces?: PieceSet;
}

export interface Rock {
  /** Add this to a scene. */
  readonly object: THREE.Group;
  /** Generated data per level, nearest first; for physics use the last one. */
  readonly levels: readonly RockScene[];
  /** Settles when occlusion and plants are in place. */
  readonly ready: Promise<void>;
  /** Free geometry and materials. Textures stay with whoever supplied them. */
  dispose(): void;
}

const DEGREE = Math.PI / 180;

/** Trees as a recipe asks for them. */
function treesOf(ground: RockGroundSettings, { view }: RockScene): Pick<DressingPlan, 'trees' | 'front'> {
  return {
    trees: {
      amount: ground.trees, size: ground.treeSize, start: ground.treeStart,
      bearing: ground.treeBearing * DEGREE, arc: ground.treeArc * DEGREE, snow: ground.treeSnow
    },
    ...(view !== undefined && { front: { amount: ground.front, view } })
  };
}

function addOutlines(group: THREE.Group, material: THREE.Material): void {
  for (const mesh of [...group.children] as THREE.Mesh[]) {
    const shell = new THREE.Mesh(mesh.geometry, material);
    shell.name = OUTLINE_NAME;
    shell.matrixAutoUpdate = false;
    mesh.updateMatrix();
    shell.matrix.copy(mesh.matrix);
    group.add(shell);
  }
}

/** Build a recipe into an object for a three.js scene, shaded as the Lab shades it. */
export async function createRock(recipe: unknown, options: RockOptions = {}): Promise<Rock> {
  const normal = normalizeRockRecipe(recipe);
  const { ground = {}, levels = normal.levels, dressing = true, position = { x: 0, z: 0 } } = options;
  const worldHeight = ground.heightAt ?? (() => 0);
  const origin = new THREE.Vector3(position.x, worldHeight(position.x, position.z), position.z);
  const heightAt: GroundHeight = (x, z) => worldHeight(x + origin.x, z + origin.z) - origin.y;
  const { textures, quality } = options;

  const builder = options.builder ?? new RockBuilder();
  const { archetype } = normal;
  const density = normal.source.kind === 'pieces' || isFormationId(archetype) || isFacetedRockId(archetype) ? qualityTier(quality).rockDetail : 1;
  const details = levels.map(({ detail }) => detail * density);
  const built = await builder.build(normal, details, options.model, options.pieces);
  const scenes = ground.heightAt ? built.map((scene) => settleRockScene(scene, heightAt)) : built;
  const [near] = scenes;

  const settings = { ...normal.ground, ...ground };
  const contact: GroundContact | undefined =
    ground.map && createGroundContact(createRockCollision(near), near.radius, ground.map, settings, heightAt, origin);
  const clearanceAt = contact?.clearanceAt ?? (options.trees && dressing ? createClearance(createRockCollision(near), near.radius, heightAt) : () => Infinity);
  // Trees stand on the mountainside behind a scene as well.
  const mountain = options.trees ? massifHeight(normal) : undefined;
  const landAt: GroundHeight = mountain === undefined ? heightAt : (x, z) => Math.max(heightAt(x, z), mountain(x, z));
  const material = createRockMaterial(normal, { textures, quality, ground: contact?.uniforms });
  const outline = normal.look === 'toon' ? createOutlineMaterial() : undefined;

  const object = new THREE.Group();
  object.name = `rock-${normal.archetype}`;
  object.position.copy(origin);
  const groups = scenes.map((scene) => {
    const group = new THREE.Group();
    group.add(...createRockMeshes(scene, material));
    return group;
  });
  const bodies = groups.map(({ children }) => [...children] as THREE.Mesh[]);
  if (groups.length === 1) {
    object.add(groups[0]);
  } else {
    const lod = new THREE.LOD();
    const size = Math.max(near.radius, near.height);
    groups.forEach((group, index) => lod.addLevel(group, levels[index].reach * size));
    object.add(lod);
  }
  if (outline) {
    groups.forEach((group) => addOutlines(group, outline));
  }

  const dressings: StageDressing[] = [];
  let disposed = false;

  async function dress(): Promise<void> {
    const { StageDressing } = await import('../../dressing/StageDressing');
    for (const [index, stones] of bodies.entries()) {
      if (disposed) {
        return;
      }
      const stage = new StageDressing();
      dressings.push(stage);
      const nearest = index === 0;
      stage.dress({
        // Detached copies: the work is done in the rock's own space, wherever it stands.
        stones: stones.map((stone) => {
          const copy = stone.clone(false);
          copy.updateMatrixWorld(true);
          return copy;
        }),
        carpet: nearest ? resolveCarpet(normal.stages, normal.look) : undefined,
        sheets: normal.model === null ? resolveSheeting(normal.archetype, normal.formation) : undefined,
        physical: isPhysicalStyle(normal.look),
        tier: qualityTier(quality),
        ground: {
          reach: near.radius,
          heightAt: landAt,
          lightAt: () => 1,
          clearanceAt
        },
        groundKey: settings.key,
        groundUniforms: contact?.uniforms ?? {},
        cover: nearest && options.cover && contact ? settings.cover : 0,
        coverSize: settings.coverSize,
        ...(nearest && options.trees && treesOf(settings, near))
      });
      groups[index].add(stage.growth, stage.cover);
      await stage.whenSettled();
    }
  }

  return {
    object,
    levels: scenes,
    ready: dressing ? dress() : Promise.resolve(),
    dispose: () => {
      disposed = true;
      object.removeFromParent();
      dressings.forEach((stage) => stage.dispose());
      bodies.flat().forEach(({ geometry }) => geometry.dispose());
      contact?.dispose();
      material.dispose();
      outline?.dispose();
    }
  };
}
