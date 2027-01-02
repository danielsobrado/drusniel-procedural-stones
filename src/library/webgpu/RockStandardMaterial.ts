import { MeshStandardNodeMaterial } from 'three/webgpu';
import { float, property } from 'three/tsl';
import type { Float } from './rockFace';

/** What the standard material keeps its reflections in, by name; three's own types leave one of them out. */
const REFLECTIONS = [property('color', 'SpecularColor'), property('color', 'SpecularColorBlended'), property('float', 'SpecularF90')] as const;

/** Dry stone barely mirrors the sky, and moss not at all; water, ice and ore do. */
export class RockStandardMaterial extends MeshStandardNodeMaterial {
  public matte: Float = float(1);

  public override setupSpecular(): void {
    super.setupSpecular();
    for (const reflection of REFLECTIONS) {
      reflection.assign(reflection.mul(this.matte));
    }
  }
}
