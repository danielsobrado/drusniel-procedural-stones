import * as THREE from 'three';
import { SNOW_CONFIG, type TrackQuality } from '../config/snowConfig';
import { buildClumps } from './clumps';
import { cutOf, dragFoot, layTracks, printStep, type Step } from './layTracks';
import { hasTracks, type SnowSettings } from './SnowSettings';
import { TrackField } from './TrackField';
import type { TrackGround } from './trackLines';

/** What a material of the floor is worn by; the shader reads it from `uTrackPart`. */
export const TRACK_PART = { ground: 0, fine: 1, clumps: 2 } as const;
export type TrackPart = (typeof TRACK_PART)[keyof typeof TRACK_PART];

const CHANNELS = 2;
/** The renderer counts update ranges as if every texel had four numbers. */
const RANGE_STRIDE = 4;
const MARK = 255;
/** Middle of the stretch that gets fine ground first, as a share of the way from the centre to the edge. */
const NEAR = 0.6;

/** The coarse ground that fine ground has to join without a gap. */
export interface TrackFloor extends Omit<TrackGround, 'half'> {
  /** Writes the normal and returns the height of the mesh that is drawn. */
  readonly surfaceAt: (x: number, z: number, normal: THREE.Vector3) => number;
}

/** Footsteps of whoever walks over the snow. */
const WALKED = 'boots';

/** Marks in the snow: their map, the fine ground that shows their depth, and the lumps beside them. */
export class SnowTracks {
  public readonly group = new THREE.Group();
  public readonly uniforms: Readonly<Record<string, THREE.IUniform>> = {
    uTrackMap: { value: null },
    uTrackTiles: { value: null },
    /** Half width, size of a texel, tiles along a side, and usual depth. */
    uTrackArea: { value: new THREE.Vector4() },
    uTrackSlush: { value: 0 },
    uTrackSlushColor: { value: new THREE.Color().setRGB(...SNOW_CONFIG.colors.slush) },
    uTrackSoil: { value: new THREE.Color().setRGB(...SNOW_CONFIG.colors.soil) }
  };
  private readonly fine: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly clumps: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private field: TrackField | null = null;
  private floor: TrackFloor | null = null;
  private settings: SnowSettings | null = null;
  private quality: TrackQuality | null = null;
  /** Place of each tile among those that have fine ground. */
  private readonly slots = new Map<number, number>();

  public constructor(createMaterial: (part: TrackPart) => THREE.Material) {
    this.fine = this.createMesh('lab-snow-tracks', createMaterial(TRACK_PART.fine));
    this.clumps = this.createMesh('lab-snow-clumps', createMaterial(TRACK_PART.clumps));
    this.clumps.castShadow = true;
  }

  /** Lay the marks that the settings ask for, or clear them all. */
  public lay(settings: SnowSettings, floor: TrackFloor, quality: TrackQuality): void {
    this.clear();
    this.settings = settings;
    this.floor = floor;
    this.quality = quality;
    if (!hasTracks(settings)) {
      return;
    }
    const field = this.open(floor, quality);
    const edges = layTracks(field, settings, { ...floor, half: field.half });
    const marked = Array.from({ length: field.tiles ** 2 }, (_, tile) => tile).filter((tile) => field.isMarked(tile));
    // Fine ground goes first to the near stretch of the first trail, which is where it is seen from.
    const bearing = THREE.MathUtils.degToRad(settings.trackBearing);
    const near = Math.min(floor.reach, field.half) * NEAR;
    const from = [Math.sin(bearing) * near, Math.cos(bearing) * near];
    const distance = (tile: number): number =>
      Math.hypot(((tile % field.tiles) + 0.5) * field.tile - field.half - from[0], (Math.floor(tile / field.tiles) + 0.5) * field.tile - field.half - from[1]);
    marked.sort((a, b) => distance(a) - distance(b));
    this.show(marked);
    const count = Math.round(quality.clumps * settings.clumps);
    if (count > 0) {
      const normal = new THREE.Vector3();
      const { positions, normals, indices } = buildClumps(edges, count, settings.trackSeed, (x, z) => floor.surfaceAt(x, z, normal) + field.heightAt(x, z));
      const { geometry } = this.clumps;
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      this.clumps.visible = true;
    }
  }

  /** Leave one step where somebody treads; false where snow takes no marks. */
  public tread(step: Step): boolean {
    const { settings, floor, quality } = this;
    if (settings === null || floor === null || quality === null) {
      return false;
    }
    const field = this.field ?? this.open(floor, quality);
    if (Math.max(Math.abs(step.x), Math.abs(step.z)) > field.half - field.tile) {
      return false;
    }
    const fresh = { ...settings, snowedIn: 0 };
    const boxes = [dragFoot(field, step, fresh), printStep(field, SNOW_CONFIG.tracks[WALKED], step, cutOf(fresh))];
    for (const box of boxes) {
      if (box === undefined) {
        continue;
      }
      const { tile: side } = field;
      const around = { minX: box.minX - side, minZ: box.minZ - side, maxX: box.maxX + side, maxZ: box.maxZ + side };
      this.show(field.tilesIn(around).filter((tile) => field.isMarked(tile)));
    }
    return true;
  }

  /** How deep a foot goes in, in metres; 0 where snow takes no marks. */
  public get depth(): number {
    return this.settings?.trackDepth ?? 0;
  }

  /** Take every mark away; the snow takes none until it is laid again. */
  public clear(): void {
    this.settings = null;
    this.field = null;
    this.slots.clear();
    for (const mesh of [this.fine, this.clumps]) {
      mesh.visible = false;
      mesh.geometry.dispose();
    }
    for (const name of ['uTrackMap', 'uTrackTiles']) {
      (this.uniforms[name].value as THREE.Texture | null)?.dispose();
      this.uniforms[name].value = null;
    }
    (this.uniforms.uTrackArea.value as THREE.Vector4).set(0, 1, 1, 1);
  }

  public dispose(): void {
    this.clear();
    for (const { geometry, material } of [this.fine, this.clumps]) {
      geometry.dispose();
      material.dispose();
    }
  }

  /** Triangles of fine ground and lumps on stage. */
  public get triangles(): number {
    const lumps = this.clumps.visible ? (this.clumps.geometry.index?.count ?? 0) / 3 : 0;
    return lumps + (this.quality === null ? 0 : this.slots.size * this.quality.cells ** 2 * 2);
  }

  private createMesh(name: string, material: THREE.Material): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.raycast = () => undefined;
    this.group.add(mesh);
    return mesh;
  }

  /** Make room for marks: the maps and an empty mesh of fine ground. */
  private open(floor: TrackFloor, { texels, cells, tiles }: TrackQuality): TrackField {
    const { half, tile } = SNOW_CONFIG.field;
    const field = new TrackField(THREE.MathUtils.clamp(floor.reach * half.reach, ...half.limits), texels, tile);
    const map = new THREE.DataTexture(new Uint16Array(texels * texels * CHANNELS), texels, texels, THREE.RGFormat, THREE.HalfFloatType);
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    const mask = new THREE.DataTexture(new Uint8Array(field.tiles ** 2), field.tiles, field.tiles, THREE.RedFormat);
    mask.unpackAlignment = 1;
    mask.needsUpdate = true;
    this.uniforms.uTrackMap.value = map;
    this.uniforms.uTrackTiles.value = mask;
    (this.uniforms.uTrackArea.value as THREE.Vector4).set(field.half, field.texel, field.tiles, this.settings?.trackDepth ?? 1);

    const corners = (cells + 1) ** 2;
    const { geometry } = this.fine;
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tiles * corners * 3), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(tiles * corners * 3), 3));
    const indices = new Uint32Array(tiles * cells * cells * 6);
    let at = 0;
    for (let slot = 0; slot < tiles; slot += 1) {
      for (let row = 0; row < cells; row += 1) {
        for (let column = 0; column < cells; column += 1) {
          const corner = slot * corners + row * (cells + 1) + column;
          indices.set([corner, corner + cells + 1, corner + 1, corner + 1, corner + cells + 1, corner + cells + 2], at);
          at += 6;
        }
      }
    }
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    this.field = field;
    return field;
  }

  /** Bring the map and the fine ground of these tiles up to date, as far as there is room. */
  private show(tiles: readonly number[]): void {
    const { field, quality } = this;
    if (field === null || quality === null || tiles.length === 0) {
      return;
    }
    const map = this.uniforms.uTrackMap.value as THREE.DataTexture;
    const mask = this.uniforms.uTrackTiles.value as THREE.DataTexture;
    const fresh = this.slots.size === 0;
    const data = map.image.data as Uint16Array;
    for (const tile of tiles) {
      const { fromX, toX, fromZ, toZ } = field.texelsOf(tile);
      for (let row = fromZ; row < toZ; row += 1) {
        for (let column = fromX; column < toX; column += 1) {
          const index = row * field.texels + column;
          data[index * CHANNELS] = THREE.DataUtils.toHalfFloat(field.heights[index]);
          data[index * CHANNELS + 1] = THREE.DataUtils.toHalfFloat(field.press[index]);
        }
        if (!fresh) {
          map.addUpdateRange((row * field.texels + fromX) * RANGE_STRIDE, (toX - fromX) * RANGE_STRIDE);
        }
      }
      if (!this.slots.has(tile) && this.slots.size < quality.tiles) {
        this.slots.set(tile, this.slots.size);
        (mask.image.data as Uint8Array)[tile] = MARK;
        mask.needsUpdate = true;
      }
    }
    for (const tile of tiles) {
      this.shapeTile(field, tile, quality.cells);
    }
    map.needsUpdate = true;
    this.fine.geometry.setDrawRange(0, this.slots.size * quality.cells ** 2 * 6);
    this.fine.visible = true;
  }

  private shapeTile(field: TrackField, tile: number, cells: number): void {
    const slot = this.slots.get(tile);
    if (slot === undefined || this.floor === null) {
      return;
    }
    const positions = this.fine.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normals = this.fine.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const normal = new THREE.Vector3();
    const corners = (cells + 1) ** 2;
    const left = (tile % field.tiles) * field.tile - field.half;
    const top = Math.floor(tile / field.tiles) * field.tile - field.half;
    // Where fine ground ends it returns to the coarse surface, or a gap would open.
    const open = { left: !this.slots.has(tile - 1), right: !this.slots.has(tile + 1), top: !this.slots.has(tile - field.tiles), bottom: !this.slots.has(tile + field.tiles) };
    for (let corner = 0; corner < corners; corner += 1) {
      const [column, row] = [corner % (cells + 1), Math.floor(corner / (cells + 1))];
      const x = left + (column / cells) * field.tile;
      const z = top + (row / cells) * field.tile;
      const ground = this.floor.surfaceAt(x, z, normal);
      const joined = (column === 0 && open.left) || (column === cells && open.right) || (row === 0 && open.top) || (row === cells && open.bottom);
      positions.setXYZ(slot * corners + corner, x, joined ? ground : ground + field.heightAt(x, z), z);
      normals.setXYZ(slot * corners + corner, normal.x, normal.y, normal.z);
    }
    for (const attribute of [positions, normals]) {
      attribute.addUpdateRange(slot * corners * 3, corners * 3);
      attribute.needsUpdate = true;
    }
  }
}
