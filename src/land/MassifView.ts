import * as THREE from 'three';
import type { FloorSettings } from '../floor/FloorSystem';
import { MassifField } from '../world/land/Massif';
import { massifControls } from '../library/massifPart';

const NAME = 'lab-massif';

/** The mountainside behind the stage, made of the same rock as what stands on it. */
export class MassifView {
  public readonly mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.BufferGeometry());
  private field: MassifField | null = null;

  public constructor() {
    this.mesh.name = NAME;
    this.mesh.visible = false;
    this.mesh.receiveShadow = true;
  }

  public show(geometry: THREE.BufferGeometry, floor: FloorSettings, seed: number): void {
    this.clear();
    this.mesh.geometry = geometry;
    this.mesh.visible = true;
    this.field = new MassifField(seed, massifControls(floor));
  }

  public clear(): void {
    this.mesh.visible = false;
    this.mesh.geometry.dispose();
    this.field = null;
  }

  /** Height of its ground at a spot, or minus infinity where there is none. */
  public heightAt(x: number, z: number): number {
    return this.field?.heightAt(x, z) ?? -Infinity;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
  }
}
