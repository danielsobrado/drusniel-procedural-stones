import * as THREE from 'three';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { duneHeight, windFrom } from './Dunes';
import { stepsTo, type Drag, type Step } from '../snow/layTracks';
import { shoreDepth, type ShoreSettings } from './Shore';
import { WaterSurface } from './WaterSurface';
import { valueNoise3 } from '../world/stones/fractured/RidgedNoise';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';
import { surfaceMaps } from '../stones/SurfaceMaps';
import { SETTLEMENT_CONFIG } from '../config/settlementConfig';
import { SNOW_CONFIG } from '../config/snowConfig';
import type { QualityLevel } from '../config/dressingConfig';
import { FLOOR_SNOW_OUTPUT } from '../snow/floorSnow';
import { setSnowLook, SNOW_UNIFORMS } from '../snow/SnowLook';
import { isLivelySnow, isLooseSand, type SnowSettings } from '../snow/SnowSettings';
import { lightSnow } from '../snow/snowShader';
import { SnowTracks, TRACK_PART, type TrackPart } from '../snow/SnowTracks';
import {
  FLOOR_COLOR,
  FLOOR_FRAGMENT_COMMON,
  FLOOR_MATTE,
  FLOOR_NORMAL,
  FLOOR_ROUGHNESS,
  FLOOR_VERTEX,
  FLOOR_VERTEX_COMMON
} from './FloorShader';
import {
  computeGroundField,
  floorRelief,
  groundHeightAt,
  type FootprintSource,
  type GroundField,
  type GroundFieldOptions
} from './GroundField';

const FIELD_RESOLUTION = 224;
const GRID_SEGMENTS = 150;
/** With dunes the shader draws the crests, so the mesh only carries their outline. */
const DUNE_SEGMENTS = 140;
const HORIZON = 700;
const EXTENT_MARGIN = 2.2;
const MINIMUM_EXTENT = 5;
const NORMAL_STEP = 0.04;

export interface FloorSettings {
  readonly key: string;
  readonly apron: string;
  readonly tile: number;
  readonly relief: number;
  readonly normalStrength: number;
  readonly wetness: number;
  readonly berm: number;
  readonly bermWidth: number;
  readonly apronWidth: number;
  readonly blendHeight: number;
  readonly blendStrength: number;
  readonly occlusion: number;
  /** Large soft patches that hide the repeat. */
  readonly variation: number;
  readonly brightness: number;
  /** Plants and litter, as a share of the configured amount. */
  readonly cover: number;
  readonly coverSize: number;
  /** Height of the distant land, as a share of the configured height. */
  readonly hills: number;
  /** Height of a slope rising behind the stage, in metres, and where it stands. */
  readonly bank: number;
  readonly bankBearing: number;
  /** Height of a mountainside behind the stage, in metres, how far off its foot is, and where it stands. */
  readonly massif: number;
  readonly massifStart: number;
  readonly massifBearing: number;
  readonly massifArc: number;
  /** How far slabs of rock stand out of it, and how much snow lies between them. */
  readonly massifCrags: number;
  readonly massifSnow: number;
  /** How much darker the surroundings are than the stage. */
  readonly shade: number;
  /** Fall of the land around the stage, in metres. */
  readonly mound: number;
  /** Grazed and trodden patches in the ground cover. */
  readonly wear: number;
  /** Height and spacing of long dunes beyond the stage, in metres. */
  readonly dunes: number;
  readonly duneLength: number;
  /** 0 keeps crests sharp as in sand, 1 rolls them over as in deep snow. */
  readonly duneSoftness: number;
  /** Direction the wind comes from, in degrees. */
  readonly windBearing: number;
  /** Depth of wind ripples and the distance between them, in metres. */
  readonly ripples: number;
  readonly rippleSize: number;
  /** Height and reach of sand banked against the rocks, in metres. */
  readonly drift: number;
  readonly driftReach: number;
  /** Depth and width of the hollow scoured round the rocks, in metres. */
  readonly scoop: number;
  readonly scoopWidth: number;
  /** Depth of the plates the wind carves into snow or sand. */
  readonly crust: number;
  /** Colour cast of the ground: its hue in degrees, depth and amount. */
  readonly tintHue: number;
  readonly tintDepth: number;
  readonly tint: number;
  /** Depth of the hollow that holds water, in metres; its bearing and the distance of the shore. */
  readonly water: number;
  readonly waterLevel: number;
  readonly waterBearing: number;
  readonly waterStart: number;
  /** 0 is open water, 1 a frozen sheet. */
  readonly waterIce: number;
  readonly waterHue: number;
  readonly waterTone: number;
  /** Trees round the stage: amount, size, distance in scene radii, and the arc they fill. */
  readonly trees: number;
  readonly treeSize: number;
  readonly treeStart: number;
  readonly treeBearing: number;
  readonly treeArc: number;
  readonly treeSnow: number;
  /** Trees and brushwood that frame the first view. */
  readonly front: number;
  /** Kind of plants, or `ground` for those that suit the surface. */
  readonly growth: string;
}

const DEGREE = Math.PI / 180;

/** The same ground without anything that rises from it or sinks into it. */
export function levelFloor<Floor extends FloorSettings>(floor: Floor): Floor {
  return { ...floor, relief: 0, berm: 0, drift: 0, scoop: 0, dunes: 0, bank: 0, mound: 0, water: 0 };
}

function shoreOf({ water, waterBearing, waterStart }: FloorSettings): ShoreSettings {
  return { depth: water, bearing: waterBearing * DEGREE, start: waterStart };
}

function createFieldTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    new Uint16Array(FIELD_RESOLUTION * FIELD_RESOLUTION * 4),
    FIELD_RESOLUTION,
    FIELD_RESOLUTION,
    THREE.RGBAFormat,
    THREE.HalfFloatType
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function createGrid(segments: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(1, 1, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  geometry.deleteAttribute('uv');
  return geometry;
}

/** Dense near the stones, stretched towards the horizon. */
function spread(share: number, extent: number): number {
  const near = extent * 0.75;
  return near * share + (HORIZON - near) * share ** 5;
}

const HILL_SEED = 911;

/** Rolling land on the horizon, level around the stage. */
function distantHills(x: number, z: number, start: number): number {
  const { period, height } = DRESSING_CONFIG.hills;
  const distance = Math.hypot(x, z);
  if (distance <= start) {
    return 0;
  }
  const rise = Math.min(1, (distance - start) / (start * 6 + period));
  const shape =
    valueNoise3(x / period, 0.5, z / period, HILL_SEED) * 0.75 +
    valueNoise3(x / (period * 0.31), 1.5, z / (period * 0.31), HILL_SEED) * 0.25;
  return rise * rise * (3 - 2 * rise) * shape * height * (1 + distance / 420);
}

const BANK = { gap: 0.95, run: 0.95, wrap: 0.12, roughness: 0.6, period: 0.9 } as const;
const MOUND = { start: 0.85, end: 3.2 } as const;
const SHADE = { start: 1, end: 2.1, darkest: 0.16 } as const;

/** A bank curving round the back of the stage. */
function bankHeight(x: number, z: number, reach: number, height: number, bearing: number): number {
  const angle = (bearing * Math.PI) / 180;
  const [towardsX, towardsZ] = [Math.sin(angle), Math.cos(angle)];
  const depth = x * towardsX + z * towardsZ;
  const aside = Math.abs(x * towardsZ - z * towardsX);
  const uneven =
    (valueNoise3(x / BANK.period, 2.5, z / BANK.period, HILL_SEED) - 0.5) * BANK.roughness;
  const climb = Math.min(
    1,
    Math.max(0, (depth + aside * BANK.wrap + uneven - reach * BANK.gap) / (height * BANK.run))
  );
  return climb * climb * (3 - 2 * climb) * height * (1 + uneven * 0.5);
}

/** How the ground is shaped around stones that reach this far. */
export function groundFieldOptions(settings: FloorSettings, reach: number): GroundFieldOptions {
  const shore = shoreOf(settings);
  return {
    heightAt:
      shore.depth > 0 ? (x, z) => floorRelief(x, z, settings.relief) - shoreDepth(x, z, shore) : undefined,
    extent: Math.max(MINIMUM_EXTENT, reach * EXTENT_MARGIN),
    resolution: FIELD_RESOLUTION,
    relief: settings.relief,
    berm: settings.berm,
    bermWidth: settings.bermWidth,
    apronWidth: settings.apronWidth,
    scoop: { depth: settings.scoop, width: settings.scoopWidth },
    drift: {
      height: settings.drift,
      reach: settings.driftReach,
      bearing: settings.windBearing * DEGREE
    }
  };
}

/** The ground: its mesh, its surface and what it tells the stones on it. */
export class FloorSystem {
  public readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

  private readonly fieldTexture = createFieldTexture();
  private readonly uniforms: Record<string, THREE.IUniform> = {
    uFloorField: { value: this.fieldTexture },
    uFloorExtent: { value: MINIMUM_EXTENT },
    uFloorColor: { value: null },
    uFloorNormal: { value: null },
    uFloorArm: { value: null },
    uFloorApronColor: { value: null },
    uFloorApronNormal: { value: null },
    uFloorApronArm: { value: null },
    uFloorTile: { value: 1 },
    uFloorNormalStrength: { value: 1 },
    uFloorWetness: { value: 0 },
    uFloorBlendHeight: { value: 0 },
    uFloorBlendStrength: { value: 0 },
    uFloorOcclusion: { value: 0 },
    uFloorSnow: { value: 0 },
    uFloorVariation: { value: 1 },
    uFloorBrightness: { value: 1 },
    uFloorWear: { value: 0 },
    uFloorTint: { value: new THREE.Vector4() },
    uFloorDunes: { value: new THREE.Vector4(0, 1, 1, 0) },
    uFloorStage: { value: 1 },
    uFloorRipples: { value: new THREE.Vector4(0, 1, 1, 0) },
    uFloorCrust: { value: 0 },
    uFloorDuneSoftness: { value: 0 },
    uFloorShore: { value: new THREE.Vector2() },
    uFloorShade: { value: new THREE.Vector4(0, 1, 2, SHADE.darkest) },
    uFloorIsSnow: { value: new THREE.Vector2() },
    uFloorSand: { value: 0 },
    uSnowCarve: { value: new THREE.Vector2(0, 1) },
    ...SNOW_UNIFORMS
  };
  private field: GroundField | null = null;
  private relief = 0;
  /** Counts how often the ground has settled. */
  private settled = 0;
  private hills = 0;
  private hillStart = 0;
  private reach = 1;
  private bank = 0;
  private mound = 0;
  private bankBearing = 0;
  private dunes = { height: 0, length: 1, bearing: 0, softness: 0 };
  private readonly scratch = new THREE.Vector3();
  private shore: ShoreSettings = { depth: 0, bearing: 0, start: 0 };
  private readonly water: WaterSurface;
  /** Marks in the snow, and lumps beside them. */
  public readonly tracks = new SnowTracks((part) => this.createMaterial(part));
  private laid = '';
  /** Whether the ground takes marks and is blown about, and whether it does so as sand. */
  private snowy = false;
  private sandy = false;

  public constructor() {
    this.mesh = new THREE.Mesh(createGrid(GRID_SEGMENTS), this.createMaterial());
    this.mesh.name = 'lab-floor';
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    const { uFloorField, uFloorExtent } = this.uniforms;
    this.water = new WaterSurface({ uFloorField, uFloorExtent });
    this.mesh.add(this.water.mesh, this.tracks.group);
  }

  /** Shared by reference, so stones follow every floor change without a rebuild. */
  public get stoneUniforms(): Readonly<Record<string, THREE.IUniform>> {
    const {
      uFloorField,
      uFloorColor,
      uFloorExtent,
      uFloorTile,
      uFloorBlendHeight,
      uFloorBlendStrength,
      uFloorOcclusion,
      uFloorBrightness,
      uFloorTint
    } = this.uniforms;
    return {
      uFloorField,
      uFloorColor,
      uFloorExtent,
      uFloorTile,
      uFloorBlendHeight,
      uFloorBlendStrength,
      uFloorOcclusion,
      uFloorBrightness,
      uFloorTint
    };
  }

  /** What snow on the stones shares with snow on the ground. */
  public get snowUniforms(): Readonly<Record<string, THREE.IUniform>> {
    return { ...SNOW_UNIFORMS, uFloorIsSnow: this.uniforms.uFloorIsSnow };
  }

  /** Update the surface only; the ground shape is left as it is. */
  public applySurface(settings: FloorSettings, snow: number): void {
    const { grounds, groundDirectory } = ROCK_TEXTURE_CONFIG;
    const main = surfaceMaps(groundDirectory, grounds[settings.key].file);
    const apron = surfaceMaps(groundDirectory, grounds[settings.apron].file);
    const values: Record<string, unknown> = {
      uFloorColor: main.color,
      uFloorNormal: main.normal,
      uFloorArm: main.arm,
      uFloorApronColor: apron.color,
      uFloorApronNormal: apron.normal,
      uFloorApronArm: apron.arm,
      uFloorTile: settings.tile,
      uFloorNormalStrength: settings.normalStrength,
      uFloorWetness: settings.wetness,
      uFloorBlendHeight: settings.blendHeight,
      uFloorBlendStrength: settings.blendStrength,
      uFloorOcclusion: settings.occlusion,
      uFloorSnow: snow,
      uFloorVariation: settings.variation,
      uFloorWear: settings.wear,
      uFloorCrust: settings.crust,
      uFloorBrightness: settings.brightness
    };
    for (const [name, value] of Object.entries(values)) {
      this.uniforms[name].value = value;
    }
    this.water.show(settings.water > 0, {
      level: settings.waterLevel, ice: settings.waterIce, hue: settings.waterHue, tone: settings.waterTone
    });
    (this.uniforms.uFloorShore.value as THREE.Vector2).set(settings.water > 0 ? 1 : 0, settings.waterLevel);
    const cast = new THREE.Color().setHSL(settings.tintHue / 360, settings.tintDepth, 0.5);
    // Brought to the brightness of white, so that only the hue changes.
    cast.multiplyScalar(1 / (cast.r * 0.2126 + cast.g * 0.7152 + cast.b * 0.0722));
    (this.uniforms.uFloorTint.value as THREE.Vector4).set(cast.r, cast.g, cast.b, settings.tint);
    const [windX, windZ] = windFrom(settings.windBearing * DEGREE);
    (this.uniforms.uFloorRipples.value as THREE.Vector4).set(
      settings.ripples,
      settings.rippleSize,
      windX,
      windZ
    );
  }

  /** Look of the snow on the ground, and on everything that shares its uniforms. */
  public applySnow(settings: FloorSettings, snow: SnowSettings, quality: Exclude<QualityLevel, 'auto'>, falling: number): void {
    const isSnow = (key: string): number => (SETTLEMENT_CONFIG.scenes.snow.includes(key) ? 1 : 0);
    const lively = isLivelySnow(snow);
    const { octaves } = SNOW_CONFIG.field.quality[quality];
    setSnowLook(snow, { windBearing: settings.windBearing, brightness: settings.brightness, octaves });
    (this.uniforms.uFloorIsSnow.value as THREE.Vector2).set(isSnow(settings.key), isSnow(settings.apron));
    (this.uniforms.uSnowCarve.value as THREE.Vector2).set(snow.carve, snow.carveSize);
    this.tracks.uniforms.uTrackSlush.value = snow.slush;
    this.tracks.uniforms.uTrackMelt.value = snow.melt;
    this.sandy = isLooseSand(snow) && SNOW_CONFIG.sand.floors.includes(settings.key);
    this.uniforms.uFloorSand.value = this.sandy ? 1 : 0;
    this.snowy = this.sandy || (lively && isSnow(settings.key) + falling > 0);
    if (this.mesh.material.defines?.FLOOR_SNOW !== (this.snowy ? '' : undefined)) {
      this.mesh.material.defines = { STANDARD: '', ...(this.snowy && { FLOOR_SNOW: '' }) };
      this.mesh.material.needsUpdate = true;
    }
  }

  /** Lay trails over the settled ground, and the steps of whoever stands there, unless they are there already. */
  public layTracks(snow: SnowSettings, quality: Exclude<QualityLevel, 'auto'>, stands?: Step): void {
    const { trails, tracks, trackDepth, trackBearing, trackAside, trackBend, rim, clumps, snowedIn, trackSeed } = snow;
    const wanted = JSON.stringify([this.snowy, quality, this.settled, trails, tracks, trackDepth, trackBearing, trackAside, trackBend, rim, clumps, snowedIn, trackSeed, stands]);
    if (wanted === this.laid) {
      return;
    }
    this.laid = wanted;
    if (!this.snowy) {
      this.tracks.clear();
      return;
    }
    this.tracks.lay(snow, {
      reach: this.reach,
      clearanceAt: (x, z) => this.clearanceAt(x, z),
      heightAt: (x, z) => this.landAt(x, z),
      surfaceAt: (x, z, normal) => this.surfaceAt(x, z, normal),
      waterLevel: this.shore.depth > 0 ? this.uniforms.uFloorShore.value.y : undefined
    }, SNOW_CONFIG.field.quality[quality]);
    if (stands !== undefined) {
      stepsTo(stands, (x, z) => this.clearanceAt(x, z)).forEach((step) => this.tread(step));
    }
  }

  /** Colours of sand from this ground in the air, in sun and in shade; undefined where it is not sand. */
  public get dust(): { readonly light: THREE.Color; readonly shade: THREE.Color } | undefined {
    if (!this.sandy) {
      return undefined;
    }
    const { light, shade } = SNOW_CONFIG.sand.dust;
    return { light: new THREE.Color(...light), shade: new THREE.Color(...shade) };
  }

  /** Where feet stand on this ground: its height as drawn. */
  public topAt(x: number, z: number): number {
    return this.surfaceAt(x, z, this.scratch);
  }

  /** How far feet go into the ground, in metres. */
  public get give(): number {
    return this.tracks.depth * SNOW_CONFIG.wade.sink;
  }

  /** Mark the ground with a step; false where it takes no marks. */
  public tread(step: Step, leads = false): boolean {
    return this.tracks.tread(step, leads);
  }

  /** Cut the furrow of a foot on its way through deep snow. */
  public drag(stretch: Drag): void {
    this.tracks.drag(stretch);
  }

  /** The ground as drawn, for walkers to stand on. Nobody wades deeper than `wade` metres. */
  public solid(wade: number): THREE.BufferGeometry {
    const solid = new THREE.BufferGeometry();
    const position = this.mesh.geometry.getAttribute('position').clone();
    const least = this.shore.depth > 0 ? this.uniforms.uFloorShore.value.y - wade : -Infinity;
    for (let index = 0; index < position.count; index += 1) {
      position.setY(index, Math.max(least, position.getY(index)));
    }
    return solid.setAttribute('position', position).setIndex(this.mesh.geometry.getIndex());
  }

  /** The ground as drawn within a distance, with its colour picture as other programs read it. */
  public exportMesh(reach: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
    const source = this.mesh.geometry;
    const [position, normal, index] = [source.getAttribute('position'), source.getAttribute('normal'), source.getIndex()!];
    const places = new Map<number, number>();
    const indices: number[] = [];
    for (let face = 0; face < index.count; face += 3) {
      const corners = [0, 1, 2].map((corner) => index.getX(face + corner));
      if (corners.every((at) => Math.hypot(position.getX(at), position.getZ(at)) < reach)) {
        indices.push(...corners.map((at) => places.get(at) ?? (places.set(at, places.size), places.size - 1)));
      }
    }
    const kept = [...places.keys()];
    const three = (from: typeof position): THREE.Float32BufferAttribute => new THREE.Float32BufferAttribute(kept.flatMap((at) => [from.getX(at), from.getY(at), from.getZ(at)]), 3);
    const { uFloorTile: { value: tile }, uFloorColor: { value: picture }, uFloorBrightness: { value: brightness } } = this.uniforms;
    const geometry = new THREE.BufferGeometry()
      .setAttribute('position', three(position))
      .setAttribute('normal', three(normal))
      .setAttribute('uv', new THREE.Float32BufferAttribute(kept.flatMap((at) => [position.getX(at) / tile, position.getZ(at) / tile]), 2))
      .setIndex(indices);
    const map = (picture as THREE.Texture).clone();
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, color: new THREE.Color().setScalar(Math.min(1, brightness)), roughness: 1, metalness: 0 }));
  }

  /** Whether loose snow is running over the ground. */
  public get streaming(): boolean {
    return this.snowy && this.mesh.visible && SNOW_UNIFORMS.uSnowBody.value.w > 0;
  }

  /** Rebuild the ground around the given stones. */
  public settle(sources: readonly FootprintSource[], reach: number, settings: FloorSettings): void {
    this.settleField(computeGroundField(sources, groundFieldOptions(settings, reach)), reach, settings);
  }

  /** Take on a ground field computed elsewhere. */
  public settleField(field: GroundField, reach: number, settings: FloorSettings): void {
    this.settled += 1;
    this.relief = settings.relief;
    this.hills = settings.hills;
    this.reach = reach;
    this.bank = settings.bank;
    this.mound = settings.mound;
    this.bankBearing = settings.bankBearing;
    this.dunes = {
      height: settings.dunes,
      length: settings.duneLength,
      bearing: settings.windBearing * DEGREE,
      softness: settings.duneSoftness
    };
    this.uniforms.uFloorDuneSoftness.value = settings.duneSoftness;
    this.shore = shoreOf(settings);
    (this.uniforms.uFloorDunes.value as THREE.Vector4).set(
      settings.dunes,
      settings.duneLength,
      ...windFrom(this.dunes.bearing)
    );
    this.uniforms.uFloorStage.value = reach;
    (this.uniforms.uFloorShade.value as THREE.Vector4).set(
      settings.shade,
      reach * SHADE.start,
      reach * SHADE.end,
      SHADE.darkest
    );
    this.field = field;
    this.uniforms.uFloorExtent.value = this.field.extent;
    const target = this.fieldTexture.image.data as Uint16Array;
    this.field.data.forEach((value, index) => {
      target[index] = THREE.DataUtils.toHalfFloat(value);
    });
    this.fieldTexture.needsUpdate = true;
    this.hillStart = this.field.extent * DRESSING_CONFIG.hills.start * 0.2;
    this.shapeMesh(this.field);
  }

  /** Forget the stones, for ground that supplies its own shape. */
  public clearField(): void {
    this.field = null;
    (this.fieldTexture.image.data as Uint16Array).fill(0);
    this.fieldTexture.needsUpdate = true;
  }

  public heightAt(x: number, z: number): number {
    const beyond = (px: number, pz: number): number => floorRelief(px, pz, this.relief) - shoreDepth(px, pz, this.shore);
    return this.field === null ? beyond(x, z) : groundHeightAt(this.field, x, z, beyond);
  }

  /** Height including the distant land, which nothing on stage stands on. */
  public landAt(x: number, z: number): number {
    const bank =
      this.bank > 0 ? bankHeight(x, z, this.reach, this.bank, this.bankBearing) : 0;
    const fall =
      this.mound * THREE.MathUtils.smoothstep(Math.hypot(x, z), this.reach * MOUND.start, this.reach * MOUND.end);
    return (
      this.heightAt(x, z) +
      bank -
      fall +
      distantHills(x, z, this.hillStart) * this.hills +
      duneHeight(x, z, this.dunes, this.reach)
    );
  }

  /** Daylight at a spot; matches what the floor shader does with uFloorShade. */
  public lightAt(x: number, z: number): number {
    const { x: shade, y: start, z: end } = this.uniforms.uFloorShade.value as THREE.Vector4;
    const away = THREE.MathUtils.smoothstep(Math.hypot(x, z), start, end);
    return 1 - shade * away * (1 - SHADE.darkest);
  }

  /** How firmly tracks press a spot of the ground. */
  public pressedAt(x: number, z: number): number {
    return this.tracks.pressedAt(x, z);
  }

  /** Metres to the nearest stone; 0 beneath one and unbounded off the field. */
  public clearanceAt(x: number, z: number): number {
    if (this.field === null) {
      return Infinity;
    }
    const { extent, resolution, data } = this.field;
    const column = Math.floor(((x + extent) / (2 * extent)) * resolution);
    const row = Math.floor(((z + extent) / (2 * extent)) * resolution);
    return column < 0 || row < 0 || column >= resolution || row >= resolution
      ? Infinity
      : data[(row * resolution + column) * 4 + 3];
  }

  public dispose(): void {
    this.tracks.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.water.dispose();
    this.fieldTexture.dispose();
  }

  /** Height and normal of the mesh as drawn, between its corners. */
  private surfaceAt(x: number, z: number, normal: THREE.Vector3): number {
    const positions = this.mesh.geometry.getAttribute('position');
    const normals = this.mesh.geometry.getAttribute('normal');
    const row = Math.round(Math.sqrt(positions.count));
    // Rows and columns stand at the same distances, so the first row serves for both.
    const cellOf = (value: number): number => {
      let [low, high] = [0, row - 1];
      while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (positions.getX(middle) <= value) {
          low = middle;
        } else {
          high = middle;
        }
      }
      return low;
    };
    const [column, line] = [cellOf(x), cellOf(z)];
    const [left, right] = [positions.getX(column), positions.getX(column + 1)];
    const [near, far] = [positions.getX(line), positions.getX(line + 1)];
    const [u, v] = [(x - left) / (right - left), (z - near) / (far - near)];
    const corner = line * row + column;
    // The mesh splits its cells from the far left to the near right.
    const [origin, across, along] = u + v <= 1 ? [corner, corner + 1, corner + row] : [corner + row + 1, corner + row, corner + 1];
    const [a, b] = u + v <= 1 ? [u, v] : [1 - u, 1 - v];
    const blend = (read: (index: number) => number): number =>
      read(origin) * (1 - a - b) + read(across) * a + read(along) * b;
    normal.set(blend((at) => normals.getX(at)), blend((at) => normals.getY(at)), blend((at) => normals.getZ(at))).normalize();
    return blend((at) => positions.getY(at));
  }

  private shapeMesh(field: GroundField): void {
    const segments = this.dunes.height > 0 ? DUNE_SEGMENTS : GRID_SEGMENTS;
    const row = segments + 1;
    if (this.mesh.geometry.getAttribute('position').count !== row * row) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = createGrid(segments);
    }
    const positions = this.mesh.geometry.getAttribute('position');
    const normals = this.mesh.geometry.getAttribute('normal');
    const normal = new THREE.Vector3();
    const surface = (x: number, z: number): number => this.landAt(x, z);
    for (let index = 0; index < positions.count; index += 1) {
      const x = spread(((index % row) / segments) * 2 - 1, field.extent);
      const z = spread((Math.floor(index / row) / segments) * 2 - 1, field.extent);
      const height = surface(x, z);
      normal
        .set(
          surface(x - NORMAL_STEP, z) - surface(x + NORMAL_STEP, z),
          NORMAL_STEP * 2,
          surface(x, z - NORMAL_STEP) - surface(x, z + NORMAL_STEP)
        )
        .normalize();
      positions.setXYZ(index, x, height, z);
      normals.setXYZ(index, normal.x, normal.y, normal.z);
    }
    positions.needsUpdate = true;
    normals.needsUpdate = true;
  }

  private createMaterial(part: TrackPart = TRACK_PART.ground): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ metalness: 0 });
    material.name = 'lab-floor-material';
    if (part !== TRACK_PART.ground) {
      material.defines = { STANDARD: '', FLOOR_SNOW: '' };
    }
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms, this.tracks.uniforms, { uTrackPart: { value: part } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${FLOOR_VERTEX_COMMON}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>${FLOOR_VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${FLOOR_FRAGMENT_COMMON}`)
        .replace('#include <color_fragment>', `#include <color_fragment>${FLOOR_COLOR}`)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>${FLOOR_ROUGHNESS}`
        )
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>${FLOOR_MATTE}`)
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>${FLOOR_NORMAL}`
        )
        .replace('#include <opaque_fragment>', `${FLOOR_SNOW_OUTPUT}#include <opaque_fragment>`);
      if (material.defines?.FLOOR_SNOW !== undefined) {
        shader.fragmentShader = lightSnow(shader.fragmentShader);
      }
    };
    return material;
  }
}
