import * as THREE from 'three';
import { MINING_CONFIG, miningLook } from '../config/miningConfig';
import type { StoneMaterial } from '../world/stones/StoneGrowthShader';
import type { RockLook } from './StageSolid';
import { MINE_COLOR, MINE_FRAGMENT_COMMON, MINE_NORMAL, MINE_VERTEX, MINE_VERTEX_COMMON, MOST_HOT, MOST_MARKS } from './MineShader';

/** Metres between the spots of a glowing cut. */
const HEAT_STEP = 0.022;

/** Reads that would swim over a piece as it tumbles. */
const WORLD_READS: readonly (readonly [string, string])[] = [
  ['vIceHome(vIceWorld)', 'vMineWorld'],
  ['stoneNoise3(vStoneWorldPosition', 'stoneNoise3(vMineWorld'],
  ['stoneGrowthProjection(vStoneWorldPosition', 'stoneGrowthProjection(vMineWorld'],
  ['uStoneGrain, vStoneWorldPosition', 'uStoneGrain, vMineWorld'],
  ['(vStoneWorldPosition.x + vStoneWorldPosition.z', '(vMineWorld.x + vMineWorld.z']
];

/** The stone material of the stage, able to crack. One for each rock that is being worked on. */
export class MineMaterial {
  private readonly uniforms = {
    uMineHome: { value: new THREE.Matrix4() },
    uMineOpen: { value: 0 },
    uMineCrack: { value: new THREE.Vector4(0, 0, 0, MINING_CONFIG.cracks.hairlines) },
    uMineLip: { value: new THREE.Vector2(MINING_CONFIG.cracks.grit, MINING_CONFIG.cracks.depth) },
    uMineMarks: { value: Array.from({ length: MOST_MARKS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uMineDust: { value: new THREE.Color() },
    uMineGlow: { value: new THREE.Vector4(0, 0, 0, 0) },
    uMineHeat: { value: Array.from({ length: MOST_HOT }, () => new THREE.Vector4(0, 0, 0, 0)) }
  };
  private marks = 0;
  private hot = 0;

  public constructor(public readonly material: StoneMaterial, home: THREE.Matrix4, rockMaterial: string, { constants }: RockLook) {
    this.uniforms.uMineHome.value.copy(home);
    this.uniforms.uMineDust.value.setRGB(...miningLook(rockMaterial).dustColor);
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    const shared = Object.entries(constants).filter(([name]) => name !== 'vein');
    const rock = Object.fromEntries(shared.map(([name, values]) => [name, { value: values.length === 1 ? values[0] : new THREE.Vector3().fromArray(values) }]));
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      Object.assign(shader.uniforms, this.uniforms, rock);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${MINE_VERTEX_COMMON}`)
        .replace('#include <project_vertex>', `${MINE_VERTEX}#include <project_vertex>`)
        .replace(/attribute (\w+) (\w+);/g, (line, type, name) => (name in rock ? `uniform ${type} ${name};` : line));
      let fragment = shader.fragmentShader;
      for (const [from, to] of WORLD_READS) {
        fragment = fragment.replaceAll(from, to);
      }
      shader.fragmentShader = fragment
        .replace('#include <common>', `#include <common>${MINE_FRAGMENT_COMMON}`)
        .replace('#include <normal_fragment_begin>', `${MINE_COLOR}#include <normal_fragment_begin>`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${MINE_NORMAL}`);
    };
    material.customProgramCacheKey = () => `${key}:mine-3:${shared.map(([name]) => name).join()}`;
  }

  /** Cracks run up to this share of their way; `size` is the breadth of the rock. */
  public setCracks(reach: number, size: number): void {
    this.uniforms.uMineCrack.value.set(reach, MINING_CONFIG.cracks.width * Math.sqrt(size), 1, MINING_CONFIG.cracks.hairlines);
  }

  public get reach(): number {
    return this.uniforms.uMineCrack.value.x;
  }

  /** Cracks have opened into gaps, so what was drawn of them goes, but for some dirt along the edges. */
  public fadeCracks(share: number, least: number): void {
    const { value } = this.uniforms.uMineCrack;
    value.z = Math.max(least, value.z * share);
  }

  /** Light reaches faces that lay in the dark while the rock was whole; `share` is how much of that dark is left. */
  public open(share: number): boolean {
    const { uMineOpen } = this.uniforms;
    uMineOpen.value = 1 - (1 - uMineOpen.value) * share;
    return uMineOpen.value > 0.995;
  }

  /** How much of the cracks shows. */
  public get cracks(): number {
    return this.uniforms.uMineCrack.value.z;
  }

  /** Leave a bruise, or a burn for a radius below zero; the oldest one gives way. */
  public mark(point: THREE.Vector3, radius: number): void {
    const { value } = this.uniforms.uMineMarks;
    value[this.marks % MOST_MARKS].set(point.x, point.y, point.z, radius);
    this.marks += 1;
  }

  public glow(strength: number): void {
    this.uniforms.uMineGlow.value.set(...MINING_CONFIG.pickup.glow, strength);
  }

  /** Heat a spot. A beam that moves on leaves a trail of them. */
  public heat(point: THREE.Vector3): void {
    const { value } = this.uniforms.uMineHeat;
    const spot = value[this.hot];
    if (spot.w > 0.05 && Math.hypot(spot.x - point.x, spot.y - point.y, spot.z - point.z) > HEAT_STEP) {
      this.hot = (this.hot + 1) % value.length;
    }
    value[this.hot].set(point.x, point.y, point.z, 1);
  }

  /** Let hot spots cool to a share of what they were. */
  public cool(share: number): void {
    for (const spot of this.uniforms.uMineHeat.value) {
      spot.w *= share;
    }
  }

  /** Take over the bruises of another rock's material. */
  public copyMarks(other: MineMaterial): this {
    other.uniforms.uMineMarks.value.forEach((mark, index) => this.uniforms.uMineMarks.value[index].copy(mark));
    this.marks = other.marks;
    this.uniforms.uMineOpen.value = other.uniforms.uMineOpen.value;
    return this;
  }

  public dispose(): void {
    this.material.dispose();
  }
}
