import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  WORLD_DEFAULT_EXPOSURE,
  WORLD_DEFAULT_HEMISPHERE_GROUND,
  WORLD_DEFAULT_HEMISPHERE_INTENSITY,
  WORLD_DEFAULT_HEMISPHERE_SKY,
  WORLD_DEFAULT_SUN,
  WORLD_DEFAULT_SUN_INTENSITY,
  WORLD_OVERCAST_HEMISPHERE_GROUND,
  WORLD_OVERCAST_HEMISPHERE_SKY,
  WORLD_OVERCAST_SUN,
  WORLD_TONE_MAPPING
} from '../app/WorldEnvironmentTuning';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { CaveView, CAVE_NAME } from '../cave/CaveView';
import { CAVE_CONFIG, USUAL_CAVE_SKY, type CaveLook } from '../config/caveConfig';
import type { CaveScene } from '../world/cave/CaveFormation';
import { PostChain } from '../ambience/PostChain';
import { planPost } from '../ambience/PostPlan';
import { SNOW_CONFIG } from '../config/snowConfig';
import { Falls } from '../snow/Falls';
import { Grains } from '../snow/Grains';
import { Powder, POWDER_NAME } from '../snow/Powder';
import type { PowderStage } from '../snow/powderSources';
import { Weather, WEATHER_NAME, type WeatherView } from '../ambience/Weather';
import type {
  EnvironmentPreset,
  LightSettings,
  PostSettings,
  SurfaceSettings,
  WeatherSettings
} from '../app/ProjectState';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';
import type { FormationView } from '../config/formationConfig';
import { BACKDROP_SKYLINE, LOOKS_CONFIG } from '../config/looksConfig';
import { isPhysicalStyle } from '../world/stones/StoneLayerShader';
import { FloorSystem, type FloorSettings } from '../floor/FloorSystem';
import { DRESSING_CONFIG, type QualityLevel, type QualityTier } from '../config/dressingConfig';
import { DRESSING_NAME } from '../dressing/SprigMesh';
import { StageDressing } from '../dressing/StageDressing';
import type { StoneSheeting } from '../world/stones/StoneSheeting';
import type { StoneCarpet } from '../world/stones/StonePatinaShader';
import { MassifView } from '../land/MassifView';
import { SETTLEMENT_NAME, SettlementView } from './SettlementView';
import { ShadeRidge } from './ShadeRidge';
import { FrameGovernor } from './FrameGovernor';
import { GpuTimer } from './GpuTimer';
import { PERFORMANCE_CONFIG } from '../config/performanceConfig';
import { blowSnow } from '../snow/SnowLook';
import { installAir, setAir, setDust } from './Air';
import { SKY_NAME, SkyDome } from './SkyDome';
import { createGradientSky } from './GradientSky';
import { FIGURE_NAME } from './ScaleFigure';
import { OUTLINE_NAME } from './OutlineMaterial';
import { RockHighlight } from './RockHighlight';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { TerrainField } from '../world/TerrainField';
import { StoneField } from '../world/stones/StoneField';
import { WorldStoneSystem } from '../world/stones/WorldStoneSystem';
import type { WorldStoneAppearance } from '../world/stones/WorldStoneSystem';
import type { WorldConfig } from '../world/WorldConfig';

export interface RendererStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
}

/** Pixels of the canvas hidden behind bars and panels. */
export interface ViewInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** One rendered frame, for the performance screen. */
export interface FrameSample {
  readonly frameMs: number;
  readonly cpuMs: number;
  readonly updateMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
}

/** Metres per second of blown powder at wind 1, and in still air. */
const POWDER_SPEED = 2.6;
const POWDER_LEAST = 0.8;
const DEFAULT_SKY_BLUR = 0.35;
const OPEN_FOV = 45;
/** Walls close by ask for a wide view. */
const CAVE_FOV = 56;
const TONE_MAPPINGS = {
  neutral: WORLD_TONE_MAPPING,
  aces: THREE.ACESFilmicToneMapping,
  agx: THREE.AgXToneMapping
} as const;
/** Clearest and thickest haze, as multiples of the base fog distance. */
const HAZE_REACH = [7, 0.35] as const;
/** The same for where the haze begins. */
const HAZE_START = [1.8, 0.2] as const;
const FOG_START = 2.4;
const FOG_END = 14;
const PHYSICAL_HEMISPHERE = 0.25;
const PHYSICAL_SUN = 1.05;
/** Most of the open view that a framed subject may span. */
const FRAME_FILL = 0.85;
/** Turntable speed in radians per millisecond, and the longest step it takes at once. */
const TURN_RATE = 0.00024;
const LONGEST_STEP = 100;
const RETIRE_FRAMES = 2;
const DEGREE = Math.PI / 180;
/** Thickest haze and its steepest thinning with height, over one scene radius. */
const AIR_DENSITY = 0.3;
const AIR_FALLOFF = 5;
const CAMERA_CLEARANCE = 0.12;
/** Height above the water at which plants begin, in metres. */
const SHORE_BARE = 0.15;
/** Part of the ground cover that grows on the bank. */
const BANK_SHARE = 0.1;

interface WorldModeResources {
  readonly terrain: TerrainField;
  readonly stoneField: StoneField;
  readonly system: WorldStoneSystem;
  readonly groundMesh: THREE.Mesh;
}

const ENVIRONMENTS: Record<
  EnvironmentPreset,
  {
    background: string;
    hemisphereSky: string;
    hemisphereGround: string;
    sun: string;
    sunIntensity: number;
    hemisphereIntensity: number;
  }
> = {
  meadow: {
    background: '#bfd4df',
    hemisphereSky: WORLD_DEFAULT_HEMISPHERE_SKY,
    hemisphereGround: WORLD_DEFAULT_HEMISPHERE_GROUND,
    sun: WORLD_DEFAULT_SUN,
    sunIntensity: WORLD_DEFAULT_SUN_INTENSITY,
    hemisphereIntensity: WORLD_DEFAULT_HEMISPHERE_INTENSITY
  },
  overcast: {
    background: '#b9c8c7',
    hemisphereSky: WORLD_OVERCAST_HEMISPHERE_SKY,
    hemisphereGround: WORLD_OVERCAST_HEMISPHERE_GROUND,
    sun: WORLD_OVERCAST_SUN,
    sunIntensity: WORLD_DEFAULT_SUN_INTENSITY * 0.62,
    hemisphereIntensity: WORLD_DEFAULT_HEMISPHERE_INTENSITY * 1.4
  },
  gallery: {
    background: '#eef1f3',
    hemisphereSky: '#f3f6ff',
    hemisphereGround: '#b3a79d',
    sun: '#fffaf2',
    sunIntensity: WORLD_DEFAULT_SUN_INTENSITY * 0.62,
    hemisphereIntensity: WORLD_DEFAULT_HEMISPHERE_INTENSITY * 2.6
  },
  cold: {
    background: '#5d6b80',
    hemisphereSky: '#7f9fd6',
    hemisphereGround: '#5d7199',
    sun: '#c3d6f5',
    sunIntensity: WORLD_DEFAULT_SUN_INTENSITY * 0.7,
    hemisphereIntensity: WORLD_DEFAULT_HEMISPHERE_INTENSITY * 2.6
  },
  golden: {
    background: '#e6cf9f',
    hemisphereSky: '#ffe3b4',
    hemisphereGround: '#a8713c',
    sun: '#ffd19a',
    sunIntensity: WORLD_DEFAULT_SUN_INTENSITY,
    hemisphereIntensity: WORLD_DEFAULT_HEMISPHERE_INTENSITY * 2
  },
  frost: {
    background: '#8fb4d8',
    hemisphereSky: '#4a9ee6',
    hemisphereGround: '#5f9ed0',
    sun: '#ffc48f',
    sunIntensity: WORLD_DEFAULT_SUN_INTENSITY,
    hemisphereIntensity: WORLD_DEFAULT_HEMISPHERE_INTENSITY * 2.4
  },
  winter: {
    background: '#a9c3dc',
    hemisphereSky: '#4f8df0',
    hemisphereGround: '#7da3dc',
    sun: '#fff0dd',
    sunIntensity: WORLD_DEFAULT_SUN_INTENSITY,
    hemisphereIntensity: WORLD_DEFAULT_HEMISPHERE_INTENSITY * 2.4
  },
  studio: {
    background: '#14181f',
    hemisphereSky: '#8f9bb0',
    hemisphereGround: '#2c3038',
    sun: '#ffffff',
    sunIntensity: WORLD_DEFAULT_SUN_INTENSITY * 0.85,
    hemisphereIntensity: WORLD_DEFAULT_HEMISPHERE_INTENSITY * 1.2
  }
};

export class LabRenderer {
  public readonly scene = new THREE.Scene();
  public readonly stoneGroup = new THREE.Group();

  public readonly renderer: THREE.WebGLRenderer;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;
  private readonly hemisphere: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  public readonly floor = new FloorSystem();
  /** Outlines round picked rocks; pictures and exports leave them out. */
  public readonly highlight = new RockHighlight(INTERFACE_CONFIG.highlight);
  /** Lights in windows and people on trails. */
  public readonly settlement = new SettlementView();
  public readonly massif = new MassifView();
  /** Surroundings of an ice cave, and the light in its ice. */
  public readonly cave = new CaveView();
  private readonly dressing = new StageDressing();
  private readonly host: HTMLElement;
  public readonly canvas: HTMLCanvasElement;
  private readonly gpuTimer: GpuTimer;
  private readonly skies = new Map<string, Promise<THREE.DataTexture>>();
  private skyKey = '';
  private plainBackdrop: THREE.Color | THREE.Texture | null = null;
  private readonly paintedSkies = new Map<string, THREE.Texture>();
  private readonly skyDome = new SkyDome();
  private readonly weather = new Weather();
  /** Snow dust in the wind and from feet. */
  public readonly powder = new Powder();
  /** Sand or snow that runs off ledges, and grains from feet. */
  private readonly falls = new Falls();
  private readonly grains = new Grains();
  /** Prepares the stage for every picture and may have it painted more than once, each time in part. */
  public painter: ((paint: () => void) => void) | null = null;
  private post: PostSettings | null = null;
  private chain: PostChain | null = null;
  /** Colour of the sunlit air, as shown on screen. */
  private readonly airLight = new THREE.Color();
  private richTier = true;
  private frameListener: ((sample: FrameSample) => void) | null = null;
  private gpuListener: ((milliseconds: number) => void) | null = null;
  private updateListener: ((elapsed: number) => void) | null = null;
  private world: WorldModeResources | null = null;
  private insets: ViewInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  private readonly governor = new FrameGovernor(PERFORMANCE_CONFIG.governor);
  private strainListener: (() => void) | null = null;
  private automaticQuality: Exclude<QualityLevel, 'auto'> = window.matchMedia('(pointer: coarse)')
    .matches
    ? 'low'
    : 'high';
  private fullPixelRatio = 1;
  private steering = false;
  private awakeUntil = 0;
  private asleep = false;
  private readonly ridge = new ShadeRidge();
  /** Frames since the shadow map was drawn. */
  private shadowAge = 0;
  private started = false;
  private retired: { readonly material: THREE.Material; frames: number }[] = [];
  private turntable = false;
  private follower: ((eye: THREE.Vector3, elapsed: number) => void) | null = null;
  private disposed = false;
  private statsListener: ((stats: RendererStats) => void) | null = null;
  private frameCount = 0;
  private statsWindowStart = performance.now();
  private lastFrameStart = performance.now();

  public constructor(host: HTMLElement) {
    this.host = host;
    installAir();
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'lab-canvas';
    host.prepend(this.canvas);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      stencil: true,
      preserveDrawingBuffer: true
    });
    this.fullPixelRatio = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(this.fullPixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = WORLD_TONE_MAPPING;
    this.renderer.toneMappingExposure = WORLD_DEFAULT_EXPOSURE;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 900);
    this.camera.position.set(2.4, 1.9, 4.2);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.set(0, 0.45, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.update();

    this.hemisphere = new THREE.HemisphereLight();
    this.scene.add(this.hemisphere);

    this.sun = new THREE.DirectionalLight();
    this.sun.position.set(0, 60, 0);
    this.sun.castShadow = true;
    this.configureShadow(9);
    this.scene.add(this.sun);
    this.scene.add(this.sun.target, this.ridge.mesh);

    this.scene.add(this.floor.mesh, this.massif.mesh);
    this.scene.add(this.skyDome.mesh);
    this.scene.add(this.weather.mesh, this.powder.mesh, this.falls.mesh, this.grains.mesh);
    this.gpuTimer = new GpuTimer(
      this.renderer.getContext() as WebGL2RenderingContext,
      (milliseconds) => this.gpuListener?.(milliseconds)
    );

    this.scene.add(this.stoneGroup);
    this.stoneGroup.add(this.dressing.growth, this.settlement.group);
    this.settlement.standOn(this.floor);
    this.scene.add(this.dressing.cover);
    this.scene.add(this.cave.group);

    this.resize();
    this.resizeObserver.observe(host);
    this.controls.addEventListener('start', () => {
      this.steering = true;
      this.governor.restart();
    });
    this.controls.addEventListener('end', () => {
      this.steering = false;
    });
    this.controls.addEventListener('change', () => this.wake());
    this.canvas.addEventListener('pointermove', () => this.wake());
  }

  /** Begin drawing, once there is a scene to show. */
  public start(): void {
    if (!this.started && !this.disposed) {
      this.started = true;
      this.lastFrameStart = performance.now();
      this.wake();
      this.renderer.setAnimationLoop(this.loop);
    }
  }

  public onStats(listener: (stats: RendererStats) => void): void {
    this.statsListener = listener;
  }

  public onFrame(listener: ((sample: FrameSample) => void) | null): void {
    this.frameListener = listener;
  }

  public onGpuTime(listener: ((milliseconds: number) => void) | null): void {
    this.gpuListener = listener;
  }

  /** Called when even the lowest resolution is too slow. */
  public onStrain(listener: () => void): void {
    this.strainListener = listener;
  }

  /** Called with the elapsed seconds before each frame is drawn. */
  public onUpdate(listener: ((elapsed: number) => void) | null): void {
    this.updateListener = listener;
  }

  public get gpuTimingSupported(): boolean {
    return this.gpuTimer.supported;
  }

  /** Colours, sun and sky for the current scene, whose radius sets the fog. */
  public setLighting(
    preset: EnvironmentPreset,
    light: LightSettings,
    surface: SurfaceSettings,
    radius: number
  ): void {
    const environment = ENVIRONMENTS[preset];
    const physical = isPhysicalStyle(surface.style);
    const azimuth = light.azimuth * DEGREE;
    const elevation = light.elevation * DEGREE;
    this.sun.position
      .set(
        Math.sin(azimuth) * Math.cos(elevation),
        Math.sin(elevation),
        Math.cos(azimuth) * Math.cos(elevation)
      )
      .multiplyScalar(60)
      .add(this.sun.target.position);
    this.ridge.place(light.shade, { azimuth, elevation });
    this.sun.color.set(environment.sun);
    this.sun.intensity = environment.sunIntensity * light.sun * (physical ? PHYSICAL_SUN : 1);
    this.hemisphere.color.set(environment.hemisphereSky);
    this.hemisphere.groundColor.set(environment.hemisphereGround);
    this.hemisphere.intensity =
      environment.hemisphereIntensity * light.ambient * (physical ? PHYSICAL_HEMISPHERE : 1);
    const look = LOOKS_CONFIG.looks[surface.style];
    this.renderer.toneMapping = TONE_MAPPINGS[look.toneMapping ?? 'neutral'];
    this.renderer.toneMappingExposure =
      WORLD_DEFAULT_EXPOSURE * light.exposure * (look.exposure ?? 1);
    this.scene.environmentIntensity =
      light.sky * ROCK_TEXTURE_CONFIG.skies[surface.sky].intensity;
    this.scene.backgroundBlurriness = look.backgroundBlur ?? DEFAULT_SKY_BLUR;

    const { color, gradient, air } = LOOKS_CONFIG.backdrops[surface.backdrop];
    const horizon = color ?? ROCK_TEXTURE_CONFIG.skies[surface.sky].fog;
    const reach = Math.max(radius, 3);
    const near = physical ? THREE.MathUtils.lerp(...HAZE_START, light.haze) : 1;
    const haze = physical ? THREE.MathUtils.lerp(...HAZE_REACH, light.haze) : 1;
    this.scene.fog = new THREE.Fog(
      horizon,
      (reach * FOG_START + 12) * near,
      (reach * FOG_END + 40) * haze
    );
    setAir({
      sunward: air?.sunward ?? new THREE.Color(horizon).lerp(this.sun.color, 0.5),
      away: air?.away ?? horizon,
      glow: light.airGlow,
      density: (light.air ** 2 * AIR_DENSITY) / reach,
      falloff: (light.airGround ** 2 * AIR_FALLOFF) / reach,
      start: light.airStart * reach,
      sun: this.sun.position.clone().sub(this.sun.target.position)
    });
    this.airLight.set(air?.sunward ?? this.sun.color).getRGB(this.airLight, THREE.SRGBColorSpace);
    setDust({
      veil: light.veil,
      veilStart: light.veilStart * reach,
      veilGround: light.veilGround,
      reach,
      rim: light.rim,
      scatter: light.scatter,
      bounce: new THREE.Color(air?.ground ?? environment.hemisphereGround)
        .multiply(this.sun.color)
        .multiplyScalar(this.sun.intensity * Math.sin(elevation) * light.bounce)
    });
    this.skyDome.hide();
    if (gradient === undefined) {
      this.plainBackdrop = color === undefined ? null : new THREE.Color(color);
    } else if (
      air !== undefined ||
      surface.skyline !== BACKDROP_SKYLINE ||
      light.air + light.veil + light.sunDisc + light.sunGlow + light.stars + light.aurora > 0
    ) {
      this.plainBackdrop = new THREE.Color(horizon);
      this.showDome(surface, light, horizon, reach);
    } else {
      this.plainBackdrop = this.paintedSkies.get(surface.backdrop) ?? createGradientSky(gradient);
      this.paintedSkies.set(surface.backdrop, this.plainBackdrop);
      this.scene.backgroundBlurriness = 0;
    }
    this.useSky(surface.sky, physical, horizon);
  }

  /** Go into a cave, or back to the open stage. */
  public enterCave(scene: CaveScene | undefined, quality: QualityLevel = 'auto'): void {
    this.cave.show(scene, CAVE_CONFIG.quality[this.qualityLevel(quality)]);
    const inside = scene !== undefined;
    this.floor.mesh.visible = !inside;
    this.sun.castShadow = !inside;
    const fov = inside ? CAVE_FOV : OPEN_FOV;
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Light a cave; the open sky, fog and stage light play no part in it. */
  public lightCave(look: CaveLook, { azimuth, elevation, sun, exposure }: LightSettings, quality: Exclude<QualityLevel, 'auto'>): void {
    this.cave.setLook(look, azimuth, elevation, sun);
    this.cave.setQuality(CAVE_CONFIG.quality[quality]);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = exposure;
    // Tools, dust and people inside are lit by the colour of the cave.
    const { roof, mouth } = CAVE_CONFIG.skies[look.sky] ?? CAVE_CONFIG.skies[USUAL_CAVE_SKY];
    this.hemisphere.color.setRGB(...roof).multiply(new THREE.Color(0.55, 0.8, 0.9));
    this.hemisphere.groundColor.setRGB(...mouth).multiplyScalar(0.4);
    this.hemisphere.intensity = 1;
    this.sun.color.setRGB(...mouth);
    this.sun.intensity = 0.8;
    this.scene.environmentIntensity = 0.25;
    this.skyDome.hide();
    this.plainBackdrop = new THREE.Color(0);
    this.scene.background = this.plainBackdrop;
  }

  /** The level that automatic quality stands at. */
  public qualityLevel(level: QualityLevel): Exclude<QualityLevel, 'auto'> {
    return level === 'auto' ? this.automaticQuality : level;
  }

  /** What drifts through the air, and what is done to the finished picture. */
  public setAmbience(
    weather: WeatherSettings,
    post: PostSettings,
    view: Omit<WeatherView, 'full'>
  ): void {
    this.weather.set(weather, { ...view, full: this.richTier });
    this.setPowder(weather, view);
    this.post = post;
  }

  /** A foot comes down in loose ground at a place: dust, and on sand single grains. */
  public kickUp(x: number, y: number, z: number, heading: number, strength: number): void {
    this.powder.kick(x, y, z, strength);
    if (this.floor.dust !== undefined) {
      this.grains.kick(x, y, z, heading, strength);
    }
  }

  private setPowder({ powder, falls, wind }: WeatherSettings, { reach, windBearing }: Omit<WeatherView, 'full'>): void {
    const { powder: dust } = this;
    const stones = this.stoneGroup.children.filter(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh && child.name !== OUTLINE_NAME && child.name !== FIGURE_NAME
    );
    const towards = [-Math.sin(windBearing * DEGREE), -Math.cos(windBearing * DEGREE)] as const;
    const key = `${stones.map(({ geometry }) => geometry.uuid).join()}:${windBearing}:${reach}`;
    const stage: PowderStage = {
      rocks: stones.map((mesh) => {
        mesh.updateMatrix();
        return { positions: mesh.geometry.getAttribute('position').array, matrix: mesh.matrix.elements };
      }),
      landAt: (x, z) => this.floor.landAt(x, z),
      wind: towards,
      reach
    };
    dust.settle(key, stage);
    this.falls.settle(key, stage);
    const speed = POWDER_SPEED * wind + POWDER_LEAST;
    const shade = new THREE.Color();
    this.hemisphere.color.getRGB(shade, THREE.SRGBColorSpace);
    const sand = this.floor.dust;
    const look = {
      wind: new THREE.Vector3(towards[0] * speed, 0, towards[1] * speed),
      light: this.airLight.clone().lerp(new THREE.Color(1, 1, 1), sand === undefined ? 0.72 : 0.9).multiply(sand?.light ?? new THREE.Color(1, 1, 1)),
      shade: sand?.shade ?? shade.lerp(new THREE.Color(0.95, 0.97, 1), 0.55),
      full: this.richTier
    };
    dust.set({ ...look, amount: this.cave.shown ? 0 : powder, kick: sand && SNOW_CONFIG.sand.kick });
    this.falls.set({ ...look, amount: this.cave.shown ? 0 : falls });
    this.grains.set(look.shade.clone().multiplyScalar(SNOW_CONFIG.grains.dark), look.wind);
  }

  /** A painted sky with live sun, haze and land. */
  private showDome(
    { backdrop, skyline }: SurfaceSettings,
    { sunDisc, sunGlow, skylineHeight, stars, aurora, auroraHue }: LightSettings,
    horizon: string,
    reach: number
  ): void {
    const { gradient, air } = LOOKS_CONFIG.backdrops[backdrop];
    if (gradient === undefined) {
      return;
    }
    const own = skyline === BACKDROP_SKYLINE;
    const key = `dome:${backdrop}:${own}`;
    let sky = this.paintedSkies.get(key);
    if (sky === undefined) {
      sky = createGradientSky(own ? gradient : { ...gradient, ridges: [] });
      sky.colorSpace = THREE.NoColorSpace;
      sky.mapping = THREE.UVMapping;
      sky.wrapS = THREE.RepeatWrapping;
      sky.generateMipmaps = false;
      sky.minFilter = THREE.LinearFilter;
      this.paintedSkies.set(key, sky);
    }
    const chosen = own ? air?.skyline : skyline;
    this.skyDome.show({
      sky,
      skyline: chosen ?? '',
      layers: chosen === undefined ? [] : LOOKS_CONFIG.skylines[chosen].layers,
      land: air?.land ?? gradient.ridges?.at(-1)?.color ?? horizon,
      cap: air?.cap,
      landHeight: skylineHeight,
      reach,
      sun: air?.sunward ?? this.sun.color,
      disc: sunDisc,
      glow: sunGlow,
      stars,
      aurora,
      auroraHue
    });
  }

  private useSky(key: string, lights: boolean, horizon: string): void {
    this.skyKey = key;
    this.scene.background = this.plainBackdrop ?? this.scene.background ?? new THREE.Color(horizon);
    void this.loadSky(key)
      .then((sky) => {
        if (this.skyKey === key && !this.disposed) {
          this.scene.environment = lights ? sky : null;
          this.scene.background = this.plainBackdrop ?? sky;
        }
      })
      .catch((error: unknown) => console.error(`Sky "${key}" could not be loaded.`, error));
  }

  /** Resolves once a sky can be shown, or has failed to load. */
  public async skyReady(key: string): Promise<void> {
    await this.loadSky(key).catch(() => undefined);
  }

  private loadSky(key: string): Promise<THREE.DataTexture> {
    let sky = this.skies.get(key);
    if (sky === undefined) {
      sky = new EXRLoader()
        .loadAsync(`${ROCK_TEXTURE_CONFIG.skyDirectory}/${key}.exr`)
        .then((texture) => {
          texture.mapping = THREE.EquirectangularReflectionMapping;
          return texture;
        });
      this.skies.set(key, sky);
    }
    return sky;
  }

  public setTurntable(active: boolean): void {
    this.wake();
    this.turntable = active;
  }

  public setWireframe(active: boolean): void {
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh && object.name !== SKY_NAME && object.name !== WEATHER_NAME && object.name !== POWDER_NAME) {
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) {
          if ('wireframe' in material) {
            (material as THREE.MeshLambertMaterial).wireframe = active;
          }
        }
      }
    });
  }

  /** Frame the current stone group with a comfortable margin. */
  public frameStone(radius: number, height: number, closeness = 3.2): void {
    const { wide, high } = this.framingScale(closeness);
    const distance = Math.max(radius * closeness * wide, height * 2.6 * high, 1.4);
    this.controls.target.set(0, Math.max(height * 0.42, 0.2), 0);
    this.camera.position
      .set(0.55, 0.5, 1)
      .normalize()
      .multiplyScalar(distance)
      .add(new THREE.Vector3(0, this.controls.target.y, 0));
    this.controls.update();
  }

  /**
   * Place the camera by bearing, height angle and distance from a target, further
   * back where the open view is too narrow for a subject of this radius.
   */
  public frameView({ azimuth, elevation, distance, target }: FormationView, radius: number): void {
    const bearing = azimuth * DEGREE;
    const rise = elevation * DEGREE;
    this.controls.target.set(...target);
    this.camera.position
      .set(Math.sin(bearing) * Math.cos(rise), Math.sin(rise), Math.cos(bearing) * Math.cos(rise))
      .multiplyScalar(distance * this.framingScale(distance / radius).wide)
      .add(this.controls.target);
    this.controls.update();
  }

  public frameArea(centerX: number, centerZ: number, radius: number, groundY: number): void {
    this.controls.target.set(centerX, groundY + 0.6, centerZ);
    this.camera.position.set(
      centerX + radius * 0.9,
      groundY + radius * 0.75,
      centerZ + radius * 1.35
    );
    this.controls.update();
  }

  public showSingleMode(): void {
    this.exitWorldMode();
    this.floor.mesh.visible = !this.cave.shown;
    this.stoneGroup.visible = true;
  }

  /** Bake occlusion and plant moss and ground cover round the stones on stage. */
  /** Plants and trees that stand on the ground. */
  public get plants(): THREE.Object3D {
    return this.dressing.cover;
  }

  public dressStage(
    settings: FloorSettings,
    carpet: StoneCarpet | undefined,
    {
      physical, reach, tier, sheets, view
    }: { view?: FormationView; physical: boolean; reach: number; tier: QualityTier; sheets?: StoneSheeting }
  ): void {
    const stones = this.stoneGroup.children.filter(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh && child.name !== OUTLINE_NAME
    );
    this.dressing.dress({
      stones,
      carpet,
      physical,
      sheets,
      tier,
      ground: {
        reach,
        bank:
          settings.bank > 0
            ? { bearing: settings.bankBearing * DEGREE, share: BANK_SHARE }
            : undefined,
        heightAt: (x, z) => this.landAt(x, z),
        shoreAt: settings.water > 0 ? settings.waterLevel + SHORE_BARE : undefined,
        lightAt: (x, z) => this.floor.lightAt(x, z),
        clearanceAt: (x, z) => this.floor.clearanceAt(x, z),
        pressedAt: (x, z) => this.floor.pressedAt(x, z)
      },
      groundKey: settings.key,
      growth: settings.growth,
      groundUniforms: this.floor.stoneUniforms,
      cover: settings.cover,
      coverSize: settings.coverSize,
      trees: {
        amount: settings.trees,
        size: settings.treeSize,
        start: settings.treeStart,
        bearing: settings.treeBearing * DEGREE,
        arc: settings.treeArc * DEGREE,
        snow: settings.treeSnow
      },
      front: view && { amount: settings.front, view, aspect: this.camera.aspect }
    });
  }

  /** Bake the shade of another mesh of the scene on stage, without plants. */
  public shadeStones(
    stones: readonly THREE.Mesh[],
    { physical, reach, tier, sheets }: { physical: boolean; reach: number; tier: QualityTier; sheets?: StoneSheeting }
  ): StageDressing {
    const dressing = new StageDressing();
    dressing.dress({
      stones, sheets, physical, tier,
      carpet: undefined,
      ground: {
        reach,
        heightAt: (x, z) => this.floor.landAt(x, z),
        lightAt: (x, z) => this.floor.lightAt(x, z),
        clearanceAt: (x, z) => this.floor.clearanceAt(x, z)
      },
      groundKey: '',
      groundUniforms: this.floor.stoneUniforms,
      cover: 0,
      coverSize: 1
    });
    return dressing;
  }

  /** Take the plants off stage, for stones that are about to change again. */
  public undress(): void {
    this.dressing.cancel();
    this.dressing.clear();
  }

  /** Moss on the stones, which turns with them. */
  public get growth(): THREE.Group {
    return this.dressing.growth;
  }

  /** Plants and litter on the ground. */
  public get cover(): THREE.Group {
    return this.dressing.cover;
  }

  /** Whether occlusion and plants have caught up with the stones. */
  public get settled(): boolean {
    return this.dressing.settled;
  }

  /** Touch devices start on the light tier unless a level is chosen. */
  public qualityTier(level: QualityLevel): QualityTier {
    return DRESSING_CONFIG.quality[level === 'auto' ? this.automaticQuality : level];
  }

  /** Take automatic quality down a level; false when it is already the lowest. */
  public lowerAutomaticQuality(): boolean {
    if (this.automaticQuality === 'low') {
      return false;
    }
    this.automaticQuality = this.automaticQuality === 'high' ? 'medium' : 'low';
    return true;
  }

  public setQuality({ shadowMap, pixelRatio, rich }: QualityTier): void {
    this.richTier = rich;
    const ratio = Math.min(window.devicePixelRatio, pixelRatio);
    if (this.fullPixelRatio !== ratio) {
      this.fullPixelRatio = ratio;
      this.renderer.setPixelRatio(ratio);
    }
    const { shadow } = this.sun;
    if (shadow.mapSize.x !== shadowMap) {
      shadow.mapSize.set(shadowMap, shadowMap);
      shadow.map?.dispose();
      shadow.map = null;
    }
  }

  /** Stream real world stones over a lab terrain. */
  public enterWorldMode(
    config: WorldConfig,
    rollingHeight: number,
    appearance?: WorldStoneAppearance
  ): WorldModeResources {
    this.exitWorldMode();
    this.enterCave(undefined);
    this.dressing.cancel();
    this.dressing.clear();
    this.stoneGroup.visible = false;
    this.floor.mesh.visible = false;
    this.floor.clearField();

    const terrain = new TerrainField({
      seed: config.seed,
      rollingHeight,
      rollingScale: 46,
      waterLevel: null
    });
    const stoneField = new StoneField(terrain, config);
    const system = new WorldStoneSystem(this.scene, stoneField, config, false, true, appearance);
    const groundMesh = this.buildTerrainMesh(terrain, config);
    this.scene.add(groundMesh);

    this.world = { terrain, stoneField, system, groundMesh };
    return this.world;
  }

  public get worldResources(): WorldModeResources | null {
    return this.world;
  }

  public exitWorldMode(): void {
    if (this.world === null) {
      return;
    }
    this.world.system.dispose();
    this.scene.remove(this.world.groundMesh);
    this.world.groundMesh.geometry.dispose();
    this.world = null;
    this.floor.mesh.visible = true;
  }

  public clearStones(): void {
    this.dressing.cancel();
    this.massif.clear();
    for (const child of [...this.stoneGroup.children]) {
      if (child instanceof THREE.Mesh) {
        this.stoneGroup.remove(child);
        child.geometry.dispose();
      }
    }
  }

  /** Give the stones on stage another material without rebuilding them. */
  public restyleStones(material: THREE.Material, outline?: THREE.Material): void {
    for (const child of [...this.stoneGroup.children]) {
      if (child instanceof THREE.Mesh) {
        this.stoneGroup.remove(child);
        if (child.name !== OUTLINE_NAME) {
          child.material = material;
          this.addStoneMesh(child, outline);
        }
      }
    }
  }

  /** Compile what these stones need for a look, without holding up the page. */
  public async precompile(
    stones: readonly THREE.Mesh[],
    material: THREE.Material,
    { style, sky }: SurfaceSettings
  ): Promise<void> {
    if (stones.length === 0) {
      return;
    }
    const group = new THREE.Group();
    group.add(...stones.map(({ geometry }) => new THREE.Mesh(geometry, material)));
    const environment = isPhysicalStyle(style) ? await this.loadSky(sky).catch(() => null) : null;
    // Lighting and tone mapping are part of the program, so borrow the look's own.
    const present = { toneMapping: this.renderer.toneMapping, environment: this.scene.environment };
    this.renderer.toneMapping = TONE_MAPPINGS[LOOKS_CONFIG.looks[style].toneMapping ?? 'neutral'];
    this.scene.environment = environment;
    const compiled = this.renderer.compileAsync(group, this.camera, this.scene);
    this.renderer.toneMapping = present.toneMapping;
    this.scene.environment = present.environment;
    await compiled;
  }

  /**
   * Dispose a replaced material once its successor has been drawn. Until then it
   * keeps their shared program alive, which saves compiling it again.
   */
  public retire(material: THREE.Material): void {
    this.retired.push({ material, frames: 0 });
  }

  public addStoneMesh(mesh: THREE.Mesh, outline?: THREE.Material): void {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.stoneGroup.add(mesh);
    if (outline !== undefined) {
      const shell = new THREE.Mesh(mesh.geometry, outline);
      shell.name = OUTLINE_NAME;
      shell.position.copy(mesh.position);
      shell.quaternion.copy(mesh.quaternion);
      shell.scale.copy(mesh.scale);
      this.stoneGroup.add(shell);
    }
  }

  public collectExportMeshes(): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    const visit = (root: THREE.Object3D): void => {
      root.traverse((object) => {
        if (
          object instanceof THREE.Mesh &&
          object !== this.floor.mesh &&
          object.name !== OUTLINE_NAME &&
          object.name !== DRESSING_NAME &&
          object.name !== FIGURE_NAME &&
          object.name !== SKY_NAME &&
          object.name !== WEATHER_NAME &&
          object.name !== POWDER_NAME &&
          object.name !== SETTLEMENT_NAME &&
          object.name !== 'lab-terrain' &&
          !object.name.startsWith(CAVE_NAME)
        ) {
          meshes.push(object);
        }
      });
    };
    if (this.world !== null) {
      visit(this.scene);
    } else {
      visit(this.stoneGroup);
    }
    return meshes;
  }

  /** The scene alone, centred, with its longer side at the given number of pixels. */
  public snapshotPng(longEdge: number): string {
    const ratio = this.renderer.getPixelRatio();
    const { clientWidth: width, clientHeight: height } = this.host;
    this.camera.clearViewOffset();
    this.renderer.setPixelRatio(longEdge / Math.max(width, height));
    this.renderer.setSize(width, height, false);
    this.draw();
    const image = this.canvas.toDataURL('image/png');
    this.renderer.setPixelRatio(ratio);
    this.resize();
    return image;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.exitWorldMode();
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.dressing.dispose();
    this.floor.dispose();
    this.massif.dispose();
    this.cave.dispose();
    this.ridge.dispose();
    this.skyDome.dispose();
    this.weather.dispose();
    this.powder.dispose();
    this.falls.dispose();
    this.grains.dispose();
    this.chain?.dispose();
    this.highlight.dispose();
    this.renderer.dispose();
  }

  private buildTerrainMesh(terrain: TerrainField, config: WorldConfig): THREE.Mesh {
    const radiusChunks = config.stoneRadiusDesktop;
    const extent = (radiusChunks + 1) * config.chunkSize * 2;
    const segments = Math.min(196, Math.max(48, Math.round(extent / 2)));
    const geometry = new THREE.PlaneGeometry(extent, extent, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    const positions = geometry.getAttribute('position');
    for (let index = 0; index < positions.count; index += 1) {
      const x = positions.getX(index);
      const z = positions.getZ(index);
      positions.setY(index, terrain.sampleHeight(x, z));
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, this.floor.mesh.material);
    mesh.name = 'lab-terrain';
    mesh.receiveShadow = true;
    return mesh;
  }

  private configureShadow(halfExtent: number, near = 1): void {
    this.sun.shadow.camera.left = -halfExtent;
    this.sun.shadow.camera.right = halfExtent;
    this.sun.shadow.camera.top = halfExtent;
    this.sun.shadow.camera.bottom = -halfExtent;
    this.sun.shadow.camera.near = near;
    this.sun.shadow.camera.far = this.sun.position.length() + halfExtent * 2;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 3;
    this.sun.shadow.bias = -0.0008;
  }

  /** Half the width that casts shadows; scenes grown past their design reach out behind the sun. */
  public setShadowExtent(halfExtent: number, size = 1): void {
    this.configureShadow(halfExtent, size > 1 ? 1 - halfExtent * 2 : 1);
  }

  private readonly resizeObserver = new ResizeObserver(() => this.resize());

  private readonly resize = (): void => {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.centreView();
    // Resizing clears the canvas, so draw before the browser shows it empty.
    this.draw();
    this.highlight.render(this.renderer, this.camera);
  };

  /** Keep the subject in the middle of the part of the canvas left uncovered. */
  public setInsets(insets: ViewInsets): void {
    this.insets = insets;
    this.centreView();
  }

  /** Whether a point of the scene shows in the part of the canvas left uncovered. */
  public isInView(point: THREE.Vector3): boolean {
    const { top, right, bottom, left } = this.insets;
    const { clientWidth: width, clientHeight: height } = this.host;
    this.camera.updateMatrixWorld();
    const { x, y, z } = point.clone().project(this.camera);
    const across = ((x + 1) / 2) * width;
    const down = ((1 - y) / 2) * height;
    return z < 1 && across > left && across < width - right && down > top && down < height - bottom;
  }

  private centreView(): void {
    const { top, right, bottom, left } = this.insets;
    const { clientWidth: width, clientHeight: height } = this.host;
    if (top === bottom && left === right) {
      this.camera.clearViewOffset();
    } else {
      this.camera.setViewOffset(
        width,
        height,
        (right - left) / 2,
        (bottom - top) / 2,
        width,
        height
      );
    }
    this.camera.updateProjectionMatrix();
  }

  /** How much further back to stand for a subject spanning the view by width and by height. */
  private framingScale(closeness: number): { readonly wide: number; readonly high: number } {
    const { top, right, bottom, left } = this.insets;
    const height = Math.max(1, this.host.clientHeight);
    const openHeight = Math.max(0.2, (height - top - bottom) / height);
    const openWidth = Math.max(0.2, (this.host.clientWidth - left - right) / height);
    const span = 1 / (closeness * Math.tan((this.camera.fov * DEGREE) / 2));
    return {
      wide: Math.max(1, Math.min(span, FRAME_FILL) / Math.min(openWidth, openHeight)),
      high: Math.max(1, FRAME_FILL / openHeight)
    };
  }

  /** Keep drawing at full pace for a while; anything that changes the picture calls this. */
  public wake(): void {
    this.awakeUntil = performance.now() + PERFORMANCE_CONFIG.idle.afterMs;
  }

  /** Decides when to draw and how sharply; `tick` draws. */
  private readonly loop = (): void => {
    const now = performance.now();
    const elapsed = now - this.lastFrameStart;
    const moving =
      this.steering || this.turntable || this.weather.moving || this.powder.moving || this.falls.moving || this.grains.moving || this.floor.streaming || this.settlement.moving || this.cave.shown || this.updateListener !== null;
    const active = moving || this.world !== null || this.frameListener !== null;
    const asleep = !active && now > this.awakeUntil;
    if (asleep && this.asleep && elapsed < PERFORMANCE_CONFIG.idle.frameMs) {
      return;
    }
    if (asleep !== this.asleep) {
      this.asleep = asleep;
      this.frameCount = 0;
      this.statsWindowStart = now;
      this.governor.restart();
    }
    if (moving && !asleep && this.governor.sample(elapsed)) {
      this.strainListener?.();
    }
    const ratio = this.fullPixelRatio * (moving ? this.governor.scale : 1);
    if (Math.abs(this.renderer.getPixelRatio() - ratio) > 1e-3) {
      this.renderer.setPixelRatio(ratio);
    }
    // Shadows of rocks that stand still need no new map every frame.
    const { shadowMap } = this.renderer;
    const still = this.updateListener === null && !this.turntable && this.world === null && !this.asleep && this.sun.shadow.map !== null;
    this.shadowAge = still ? (this.shadowAge + 1) % PERFORMANCE_CONFIG.shadowEvery : 0;
    shadowMap.autoUpdate = this.shadowAge === 0;
    this.tick();
    shadowMap.autoUpdate = true;
  };

  private readonly tick = (): void => {
    const frameStart = performance.now();
    const elapsed = frameStart - this.lastFrameStart;
    this.lastFrameStart = frameStart;
    if (this.turntable) {
      this.stoneGroup.rotation.y += TURN_RATE * Math.min(elapsed, LONGEST_STEP);
    }
    this.weather.advance(Math.min(elapsed, LONGEST_STEP) / 1000);
    this.powder.advance(Math.min(elapsed, LONGEST_STEP) / 1000);
    this.falls.advance(Math.min(elapsed, LONGEST_STEP) / 1000);
    this.grains.advance(Math.min(elapsed, LONGEST_STEP) / 1000);
    this.settlement.advance(Math.min(elapsed, LONGEST_STEP) / 1000);
    if (this.floor.streaming) {
      blowSnow(Math.min(elapsed, LONGEST_STEP) / 1000);
    }
    if (!this.asleep) {
      this.chain?.stir();
    }
    this.updateListener?.(elapsed / 1000);
    this.floor.tracks.refresh();
    this.controls.update();
    this.keepAboveGround();
    // Behind a walker the camera only comes closer for the moment; it falls back again where there is room.
    const wanted = this.follower === null ? undefined : this.camera.position.clone();
    if (this.follower !== null) {
      this.follower(this.camera.position, Math.min(elapsed, LONGEST_STEP) / 1000);
      this.camera.lookAt(this.controls.target);
    }
    if (this.cave.shown) {
      this.cave.advance(Math.min(elapsed, LONGEST_STEP) / 1000);
      const target = this.follower === null ? this.controls.target : this.controls.target.clone();
      this.cave.confine(this.camera.position, target);
      this.camera.lookAt(this.controls.target);
      this.cave.flare(this.camera);
    }
    if (this.world !== null) {
      this.world.system.update(this.camera.position, performance.now() + 6);
    }
    this.followWithSun();
    const updated = performance.now();
    this.gpuTimer.begin();
    this.draw();
    this.gpuTimer.end();
    if (wanted !== undefined) {
      this.camera.position.copy(wanted);
    }
    const finished = performance.now();
    this.disposeRetired();

    const { calls, triangles } = this.renderer.info.render;
    this.highlight.render(this.renderer, this.camera);
    this.frameListener?.({
      frameMs: elapsed,
      cpuMs: finished - frameStart,
      updateMs: updated - frameStart,
      drawCalls: calls,
      triangles
    });

    this.frameCount += 1;
    if (!this.asleep && finished - this.statsWindowStart >= 500 && this.statsListener !== null) {
      this.statsListener({
        fps: (this.frameCount * 1000) / (finished - this.statsWindowStart),
        frameMs: finished - frameStart,
        drawCalls: calls,
        triangles
      });
      this.frameCount = 0;
      this.statsWindowStart = finished;
    }
  };

  /** One picture on the canvas, through the effects while any of them is on. */
  private draw(): void {
    if (this.painter === null) {
      this.paint();
    } else {
      this.painter(() => this.paint());
    }
  }

  private paint(): void {
    const { post, renderer, scene, camera } = this;
    const plan = post === null ? null : planPost(post, this.richTier);
    if (post === null || plan === null || !plan.active) {
      this.chain?.dispose();
      this.chain = null;
      renderer.render(scene, camera);
      return;
    }
    this.chain ??= new PostChain();
    const view = {
      camera,
      sun: this.sun.position.clone().sub(this.sun.target.position),
      light: this.airLight,
      distance: camera.position.distanceTo(this.controls.target)
    };
    this.chain.render(renderer, scene, view, post, plan);
  }

  private disposeRetired(): void {
    for (const entry of this.retired) {
      entry.frames += 1;
      if (entry.frames > RETIRE_FRAMES) {
        entry.material.dispose();
      }
    }
    this.retired = this.retired.filter(({ frames }) => frames <= RETIRE_FRAMES);
  }

  /** Height of the ground, of the floor or of the mountainside. */
  private landAt(x: number, z: number): number {
    return Math.max(this.floor.landAt(x, z), this.massif.heightAt(x, z));
  }

  private keepAboveGround(): void {
    if (this.world === null && !this.cave.shown) {
      const { position } = this.camera;
      position.y = Math.max(position.y, this.landAt(position.x, position.z) + CAMERA_CLEARANCE);
    }
  }

  /** Keep the shadow map centred on what the camera looks at. */
  private followWithSun(): void {
    if (this.world === null && this.follower === null) {
      return;
    }
    const offset = this.sun.position.clone().sub(this.sun.target.position);
    this.sun.target.position.copy(this.controls.target);
    this.sun.position.copy(this.controls.target).add(offset);
  }

  /** Follow a moving subject with the shadow map and an eye that `keepInSight` moves, or keep to the stage centre. */
  public setFollower(keepInSight: ((eye: THREE.Vector3, elapsed: number) => void) | null): void {
    this.follower = keepInSight;
    if (keepInSight === null) {
      this.sun.position.sub(this.sun.target.position);
      this.sun.target.position.set(0, 0, 0);
    }
  }
}
