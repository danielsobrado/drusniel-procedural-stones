import * as THREE from 'three';
import { CRYSTAL_CONFIG, USUAL_CRYSTAL, type CrystalSpecies } from '../config/crystalConfig';
import type { CaveLook } from '../config/caveConfig';
import type { Crystal } from '../world/cave/CaveCrystals';
import { crystalForms, MOST_FACES, type CrystalForm } from '../world/crystal/CrystalForm';
import { CRYSTAL_FRAGMENT, CRYSTAL_VERTEX, MOTE_FRAGMENT, MOTE_VERTEX } from './crystalShader';

const UP = new THREE.Vector3(0, 1, 0);
const MOTES = 420;
/** Shortest crystal that still water shows. */
const MIRRORED = 0.3;
/** Stands for a face that a form does not have. */
const NO_FACE = new THREE.Vector4(0, 0, 0, 9);

const speciesOf = (key: string): CrystalSpecies => CRYSTAL_CONFIG.species[key] ?? CRYSTAL_CONFIG.species[USUAL_CRYSTAL];

/** Place of a crystal, as a turn and stretch of its form. */
export function crystalMatrix({ at, along, length, girth, spin }: Crystal): THREE.Matrix4 {
  const turn = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...along)).multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
  return new THREE.Matrix4().compose(new THREE.Vector3(...at), turn, new THREE.Vector3(length * girth, length, length * girth));
}

function geometryOf({ positions, normals }: CrystalForm): THREE.BufferGeometry {
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(positions, 3))
    .setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

/** The crystals of a cave as instances of a few forms, with the motes in their light. */
export class CrystalView {
  public readonly group = new THREE.Group();
  /** What the shaders of the cave are built for. */
  public defines: Record<string, string> = {};
  private crystals: readonly Crystal[] = [];
  private habits: readonly [string, string] = ['', ''];
  private owned: { dispose(): void }[] = [];
  private readonly look: Record<string, THREE.IUniform> = {
    uGemAbsorb: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uGemBody: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uGemInside: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    uGemEmber: { value: [0, 0] },
    uGemCore: { value: [0, 0] },
    uGemBreaks: { value: [0, 0] },
    uGemCrown: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uGemClear: { value: 1 },
    uGemRich: { value: 0 },
    uMotes: { value: 0 }
  };

  /** Shares the light of the cave; `uGemLight` in it holds the colours that crystals give off. */
  public constructor(private readonly light: Record<string, THREE.IUniform>) {
    this.group.name = 'cave-crystals';
  }

  public show(crystals: readonly Crystal[], room: { readonly min: readonly number[]; readonly size: readonly number[] }): void {
    this.clear();
    this.crystals = crystals;
    if (crystals.length > 0) {
      this.group.add(this.buildMotes(room));
    }
  }

  public setLook({ crystal, second, glow, flaws, motes, rich }: Pick<CaveLook, 'crystal' | 'second' | 'glow' | 'flaws' | 'motes' | 'rich'>): void {
    const pair = [speciesOf(crystal), speciesOf(second)];
    pair.forEach(({ absorb, body, zone, milk, veils, bend, ember, core = 0, breaks = 0, glow: colour, crown = colour }, index) => {
      this.look.uGemAbsorb.value[index].set(...absorb);
      this.look.uGemBody.value[index].set(...body);
      this.look.uGemInside.value[index].set(zone, milk, veils, bend);
      this.look.uGemEmber.value[index] = ember;
      this.look.uGemCore.value[index] = core;
      this.look.uGemBreaks.value[index] = breaks;
      this.look.uGemCrown.value[index].set(...crown).multiplyScalar(glow);
      this.light.uGemLight.value[index].set(...colour).multiplyScalar(glow);
    });
    this.look.uGemClear.value = flaws;
    this.look.uGemRich.value = rich;
    this.look.uMotes.value = motes;
    const habits = [pair[0].habit, pair[1].habit] as const;
    if (this.crystals.length > 0 && habits.some((habit, index) => habit !== this.habits[index])) {
      this.habits = habits;
      this.build();
    }
  }

  /** Draw for a mirror: small crystals are left out, as nobody would miss them there. */
  public set mirroring(on: boolean) {
    for (const mesh of this.meshes()) {
      mesh.count = on ? mesh.userData.mirrored : mesh.instanceMatrix.count;
    }
  }

  /** Every crystal of at least a length as plain triangles; undefined without any. */
  public solid(least = 0): THREE.BufferGeometry | undefined {
    const positions: number[] = [];
    const normals: number[] = [];
    const colours: number[] = [];
    const place = new THREE.Vector3();
    for (const mesh of this.meshes()) {
      const { position, normal } = mesh.geometry.attributes;
      const crystal = mesh.geometry.getAttribute('crystal');
      const matrix = new THREE.Matrix4();
      const turn = new THREE.Matrix3();
      for (let index = 0; index < mesh.count; index += 1) {
        if (crystal.getZ(index) < least) {
          continue;
        }
        mesh.getMatrixAt(index, matrix);
        turn.getNormalMatrix(matrix);
        const body = this.look.uGemBody.value[crystal.getX(index)] as THREE.Vector3;
        for (let vertex = 0; vertex < position.count; vertex += 1) {
          positions.push(...place.fromBufferAttribute(position, vertex).applyMatrix4(matrix));
          normals.push(...place.fromBufferAttribute(normal, vertex).applyMatrix3(turn).normalize());
          colours.push(body.x, body.y, body.z);
        }
      }
    }
    return positions.length === 0 ? undefined : new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
      .setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
      .setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
      .setIndex(Array.from({ length: positions.length / 3 }, (_, index) => index));
  }

  public clear(): void {
    this.group.clear();
    this.owned.forEach((one) => one.dispose());
    this.owned = [];
    this.crystals = [];
    this.habits = ['', ''];
  }

  private meshes(): THREE.InstancedMesh[] {
    return this.group.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
  }

  private build(): void {
    for (const mesh of this.meshes()) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
    this.habits.forEach((name, species) => {
      const forms = crystalForms(CRYSTAL_CONFIG.habits[name]);
      forms.forEach((form, index) => {
        const own = this.crystals.filter((one) => one.species === species && Math.min(forms.length - 1, Math.floor(one.own * forms.length)) === index)
          .sort((a, b) => b.length - a.length);
        if (own.length === 0) {
          return;
        }
        const geometry = geometryOf(form);
        geometry.setAttribute('crystal', new THREE.InstancedBufferAttribute(Float32Array.from(own.flatMap((one) => [species, (one.own * forms.length) % 1, one.length, one.lamp ?? 0])), 4));
        const faces = Array.from({ length: MOST_FACES }, (_, face) => (form.planes[face] === undefined ? NO_FACE : new THREE.Vector4(...form.planes[face])));
        const material = new THREE.ShaderMaterial({
          defines: this.defines, vertexShader: CRYSTAL_VERTEX, fragmentShader: CRYSTAL_FRAGMENT, uniforms: { ...this.light, ...this.look, uFaces: { value: faces } }
        });
        const mesh = new THREE.InstancedMesh(geometry, material, own.length);
        own.forEach((one, at) => mesh.setMatrixAt(at, crystalMatrix(one)));
        mesh.name = `cave-crystals-${name}`;
        mesh.frustumCulled = false;
        mesh.userData.mirrored = own.filter(({ length }) => length >= MIRRORED).length;
        this.owned.push(geometry, material, mesh);
        this.group.add(mesh);
      });
    });
  }

  private buildMotes({ min, size }: { readonly min: readonly number[]; readonly size: readonly number[] }): THREE.Points {
    // A low-discrepancy scatter fills the cave evenly.
    const share = (index: number, step: number): number => (index * step) % 1;
    const places = Float32Array.from({ length: MOTES * 3 }, (_, at) => min[at % 3] + size[at % 3] * share(Math.floor(at / 3) + 1, [0.8191725, 0.6710436, 0.5497005][at % 3]));
    const geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(places, 3))
      .setAttribute('own', new THREE.BufferAttribute(Float32Array.from({ length: MOTES }, (_, index) => share(index + 1, 0.6180339)), 1));
    const material = new THREE.ShaderMaterial({
      defines: this.defines, vertexShader: MOTE_VERTEX, fragmentShader: MOTE_FRAGMENT, uniforms: { ...this.light, ...this.look },
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false
    });
    this.owned.push(geometry, material);
    const points = new THREE.Points(geometry, material);
    points.name = 'cave-motes';
    points.frustumCulled = false;
    points.renderOrder = 8;
    return points;
  }
}
