import * as THREE from 'three';
import { SNOW_CONFIG, type TrackQuality } from '../config/snowConfig';
import { buildClumps } from './clumps';
import { cutOf, dragFoot, layTracks, printStep, type Drag, type Step } from './layTracks';
import { hasTracks, isLooseSand, type SnowSettings } from './SnowSettings';
import { KEY_ROW, TrackField, type Box } from './TrackField';
import type { TrackGround } from './trackLines';

/** What a material of the floor is worn by; the shader reads it from `uTrackPart`. */
export const TRACK_PART = { ground: 0, fine: 1, clumps: 2 } as const;
export type TrackPart = (typeof TRACK_PART)[keyof typeof TRACK_PART];

const CHANNELS = 2;
/** The renderer counts update ranges as if every texel had four numbers. */
const RANGE_STRIDE = 4;
const MARK = 255;
/** The window moves on once the walker is this near to its edge, by this share of its half width. */
const SHIFT = { edge: 6, by: 0.5 } as const;
/** Snow pressed firmer than this takes no further marks from those who follow. */
const FIRM = 0.6;
/** Middle of the stretch that gets fine ground first, as a share of the way from the centre to the edge. */
const NEAR = 0.6;

/** The coarse ground that fine ground has to join without a gap. */
export interface TrackFloor extends Omit<TrackGround, 'half'> {
  /** Writes the normal and returns the height of the mesh that is drawn. */
  readonly surfaceAt: (x: number, z: number, normal: THREE.Vector3) => number;
}

/** Footsteps of whoever walks over the snow. */
const WALKED = 'boots';

/** Frames between two slides of sand. */
const SLIDE_EVERY = 4;

const besides = (key: number): readonly number[] => [key - 1, key + 1, key - KEY_ROW, key + KEY_ROW];

/** Marks in the snow: their map, the fine ground that shows their depth, and the lumps beside them. */
export class SnowTracks {
  public readonly group = new THREE.Group();
  public readonly uniforms: Readonly<Record<string, THREE.IUniform>> = {
    uTrackMap: { value: null },
    uTrackTiles: { value: null },
    /** Half width, size of a texel, tiles along a side, and usual depth. */
    uTrackArea: { value: new THREE.Vector4() },
    uTrackMiddle: { value: new THREE.Vector2() },
    uTrackSlush: { value: 0 },
    uTrackSlushColor: { value: new THREE.Color().setRGB(...SNOW_CONFIG.colors.slush) },
    uTrackMelt: { value: 0 },
    uTrackMush: { value: new THREE.Color().setRGB(...SNOW_CONFIG.colors.mush) },
    uTrackMud: { value: new THREE.Color().setRGB(...SNOW_CONFIG.colors.mud) },
    uTrackSoil: { value: new THREE.Color().setRGB(...SNOW_CONFIG.colors.soil) }
  };
  private readonly fine: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly clumps: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private field: TrackField | null = null;
  private floor: TrackFloor | null = null;
  private settings: SnowSettings | null = null;
  private quality: TrackQuality | null = null;
  /** Place of each tile among those that have fine ground, by the name of the tile. */
  private readonly slots = new Map<number, number>();
  /** Whether the graphics card has yet to get the map as a whole; until then no part of it may be sent alone. */
  private unsent = true;
  /** Tiles near this spot have fine ground first. */
  private readonly focus = new THREE.Vector2();
  /** Tiles that were marked since the ground was last brought up to date. */
  private readonly pending = new Set<number>();
  /** Marks in sand that are still caving in, and how often they will yet. */
  private slides: { readonly box: Box; readonly left: number }[] = [];
  private frame = 0;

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
    if (isLooseSand(settings)) {
      const { passes, slides } = SNOW_CONFIG.sand;
      for (const tile of marked) {
        const [x, z] = field.cornerOf(field.keyOf(tile));
        this.cave(field, { minX: x, minZ: z, maxX: x + field.tile, maxZ: z + field.tile }, passes * slides);
      }
    }
    // Fine ground goes first to the near stretch of the first trail, which is where it is seen from.
    const bearing = THREE.MathUtils.degToRad(settings.trackBearing);
    const near = Math.min(floor.reach, field.half) * NEAR;
    this.focus.set(Math.sin(bearing) * near, Math.cos(bearing) * near);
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

  /**
   * Leave one step where somebody treads; false where snow takes no marks.
   * The marked stretch goes along with the one who leads.
   */
  public tread(step: Step, leads = false): boolean {
    const { settings, floor, quality } = this;
    if (settings === null || floor === null || quality === null) {
      return false;
    }
    const field = this.field ?? this.open(floor, quality);
    if (leads) {
      this.focus.set(step.x, step.z);
      this.follow(field, step);
    }
    const [middleX, middleZ] = field.origin;
    if (Math.max(Math.abs(step.x - middleX), Math.abs(step.z - middleZ)) > field.half - field.tile) {
      return false;
    }
    if (!leads && field.pressAt(step.x, step.z) > FIRM) {
      return true;
    }
    const fresh = { ...settings, snowedIn: 0 };
    if (step.from !== undefined) {
      this.touch(field, dragFoot(field, { ...step, from: step.from, swing: [0, 1] }, fresh));
    }
    const box = printStep(field, SNOW_CONFIG.tracks[WALKED], step, cutOf(fresh, step.share));
    if (box !== undefined && isLooseSand(settings)) {
      const { passes, slides } = SNOW_CONFIG.sand;
      this.cave(field, box, passes);
      this.slides = [...this.slides.filter((slide) => slide.box.minX !== box.minX || slide.box.minZ !== box.minZ), { box, left: slides }];
    }
    this.touch(field, box);
    return true;
  }

  /** Cut the furrow of a foot on its way; only deep snow that has been trodden takes one. */
  public drag(stretch: Drag): void {
    if (this.settings !== null && this.field !== null) {
      this.touch(this.field, dragFoot(this.field, stretch, { ...this.settings, snowedIn: 0 }));
    }
  }

  /** Let the walls of a mark in sand slide down. */
  private cave(field: TrackField, box: Box, passes: number): void {
    for (let pass = 0; pass < passes; pass += 1) {
      field.slide(box, SNOW_CONFIG.sand.repose);
    }
  }

  /** Have the ground round a fresh mark brought up to date. */
  private touch(field: TrackField, box: Box | undefined): void {
    if (box === undefined) {
      return;
    }
    const { tile: side } = field;
    field.tilesIn({ minX: box.minX - side, minZ: box.minZ - side, maxX: box.maxX + side, maxZ: box.maxZ + side }).forEach((tile) => this.pending.add(tile));
  }

  /** Bring the ground up to date with every step since the last call. */
  public refresh(): void {
    const { field, pending } = this;
    this.frame += 1;
    if (field !== null && this.slides.length > 0 && this.frame % SLIDE_EVERY === 0) {
      this.slides.forEach(({ box }) => {
        this.cave(field, box, 1);
        this.touch(field, box);
      });
      this.slides = this.slides.map(({ box, left }) => ({ box, left: left - 1 })).filter(({ left }) => left > 0);
    }
    if (field !== null && pending.size > 0) {
      this.show([...pending].filter((tile) => field.isMarked(tile)));
      pending.clear();
    }
  }

  /** Move the marked stretch on before the walker leaves it. */
  private follow(field: TrackField, { x, z }: Step): void {
    const { half, origin } = field;
    const shift = (at: number, middle: number): number =>
      Math.abs(at - middle) > half - SHIFT.edge ? middle + Math.sign(at - middle) * half * SHIFT.by : middle;
    const [nextX, nextZ] = [shift(x, origin[0]), shift(z, origin[1])];
    if (nextX === origin[0] && nextZ === origin[1]) {
      return;
    }
    this.pending.clear();
    field.moveTo(nextX, nextZ);
    (this.uniforms.uTrackMiddle.value as THREE.Vector2).set(...field.origin);
    const map = this.uniforms.uTrackMap.value as THREE.DataTexture;
    (map.image.data as Uint16Array).fill(0);
    map.clearUpdateRanges();
    this.unsent = true;
    this.slots.clear();
    this.show(Array.from({ length: field.tiles ** 2 }, (_, tile) => tile).filter((tile) => field.isMarked(tile)));
  }

  /** How firmly the snow is pressed at a place, 0 to 1. */
  public pressedAt(x: number, z: number): number {
    return this.field?.pressAt(x, z) ?? 0;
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
    this.pending.clear();
    this.slides = [];
    for (const mesh of [this.fine, this.clumps]) {
      mesh.visible = false;
      mesh.geometry.dispose();
    }
    for (const name of ['uTrackMap', 'uTrackTiles']) {
      (this.uniforms[name].value as THREE.Texture | null)?.dispose();
      this.uniforms[name].value = null;
    }
    (this.uniforms.uTrackArea.value as THREE.Vector4).set(0, 1, 1, 1);
    (this.uniforms.uTrackMiddle.value as THREE.Vector2).set(0, 0);
    this.focus.set(0, 0);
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
    map.onUpdate = () => {
      this.unsent = false;
    };
    this.unsent = true;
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

  /** Bring the map and the fine ground of these tiles up to date, nearest to the focus first. */
  private show(tiles: readonly number[]): void {
    const { field, quality } = this;
    if (field === null || quality === null || tiles.length === 0) {
      return;
    }
    const map = this.uniforms.uTrackMap.value as THREE.DataTexture;
    const data = map.image.data as Uint16Array;
    const shaped = new Set<number>();
    for (const tile of [...tiles].sort((a, b) => this.farness(field.keyOf(a)) - this.farness(field.keyOf(b)))) {
      const { fromX, toX, fromZ, toZ } = field.texelsOf(tile);
      for (let row = fromZ; row < toZ; row += 1) {
        for (let column = fromX; column < toX; column += 1) {
          const index = row * field.texels + column;
          data[index * CHANNELS] = THREE.DataUtils.toHalfFloat(field.heights[index]);
          data[index * CHANNELS + 1] = THREE.DataUtils.toHalfFloat(field.press[index]);
        }
        if (!this.unsent) {
          map.addUpdateRange((row * field.texels + fromX) * RANGE_STRIDE, (toX - fromX) * RANGE_STRIDE);
        }
      }
      const key = field.keyOf(tile);
      shaped.add(key);
      for (const touched of this.claim(key, quality.tiles)) {
        shaped.add(touched);
      }
    }
    shaped.forEach((key) => this.shapeTile(field, key, quality.cells));
    map.needsUpdate = true;
    this.markSlots(field);
    this.fine.geometry.setDrawRange(0, this.slots.size * quality.cells ** 2 * 6);
    this.fine.visible = true;
  }

  /** Give a tile fine ground, if need be that of the farthest one. Returns the tiles whose borders change with it. */
  private claim(key: number, most: number): readonly number[] {
    if (this.slots.has(key)) {
      return [];
    }
    if (this.slots.size < most) {
      this.slots.set(key, this.slots.size);
      return besides(key);
    }
    const farthest = [...this.slots.keys()].reduce((far, other) => (this.farness(other) > this.farness(far) ? other : far));
    if (this.farness(farthest) <= this.farness(key)) {
      return [];
    }
    this.slots.set(key, this.slots.get(farthest)!);
    this.slots.delete(farthest);
    return [...besides(key), ...besides(farthest)];
  }

  /** Metres from the focus to the middle of a tile. */
  private farness(key: number): number {
    const [x, z] = this.field!.cornerOf(key);
    const half = this.field!.tile / 2;
    return Math.hypot(x + half - this.focus.x, z + half - this.focus.y);
  }

  /** Tell the coarse floor where fine ground stands in for it. */
  private markSlots(field: TrackField): void {
    const mask = this.uniforms.uTrackTiles.value as THREE.DataTexture;
    const data = mask.image.data as Uint8Array;
    for (let tile = 0; tile < data.length; tile += 1) {
      data[tile] = this.slots.has(field.keyOf(tile)) ? MARK : 0;
    }
    mask.needsUpdate = true;
  }

  private shapeTile(field: TrackField, key: number, cells: number): void {
    const slot = this.slots.get(key);
    if (slot === undefined || this.floor === null) {
      return;
    }
    const positions = this.fine.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normals = this.fine.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const normal = new THREE.Vector3();
    const corners = (cells + 1) ** 2;
    const [left, top] = field.cornerOf(key);
    // Where fine ground ends it returns to the coarse surface, or a gap would open.
    const open = { left: !this.slots.has(key - 1), right: !this.slots.has(key + 1), top: !this.slots.has(key - KEY_ROW), bottom: !this.slots.has(key + KEY_ROW) };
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
