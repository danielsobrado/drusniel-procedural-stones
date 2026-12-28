import { LevelsSuperseded, LevelStore, type BuiltLevels } from '../preview/LevelStore';
import { LevelView, type LevelChoice, type ShownLevel } from '../engine/LevelView';
import { LevelBar } from '../ui/LevelBar';
import { ExportDialog, type ExportChoice } from '../ui/ExportDialog';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { exportCave } from '../cave/CaveExport';
import { isShut } from '../cave/CaveView';
import { EXPORT_CONFIG } from '../config/exportConfig';
import { treeNodes } from '../export/treeNodes';
import { buildModel, type Model } from '../export/ModelExport';
import { buildPack } from '../export/packExport';
import { countText, sizeText } from '../ui/ExportDialog';
import { exportLevels, trianglesOf, zipFiles, type ExportFile } from '../export/LevelExport';
import { withAddedLevel } from '../stones/DetailLevels';
import { floorAtSize, recipeAtSize, viewAtSize } from '../stones/SceneSize';
import { LIBRARY_CONFIG } from '../config/libraryConfig';
import { serializeRockRecipe } from '../library/RockRecipe';
import { AppState, type ProjectSlot, type StateChangeReason } from './AppState';
import {
  fieldWorldConfig,
  settingsFromProject
} from '../stones/StonePreview';
import {
  createStoneMaterial,
  withoutDrawnCracks,
  stoneMaterialSignature,
  type StoneAppearance
} from '../stones/StoneMaterial';
import { loadPieces, piecesOf, readyPieces } from '../stones/DetailPieces';
import { isModelReady, loadModel } from '../stones/ImportedModels';
import { resolveCarpet, resolveSheeting, resolveSnow, resolveStoneLayers } from '../stones/StoneLayerSettings';
import { labGrainTexture, surfaceMaps } from '../stones/SurfaceMaps';
import { MATERIAL_IMAGES } from '../stones/MaterialImages';
import { imagesOf, materialFromJson, materialToJson } from '../mining/OwnMaterials';
import { MATERIAL_CONFIG, type TexturedPart, type TextureMap } from '../config/materialConfig';
import { addMaterial, copyMaterial, deleteMaterial, editTextures, guessMap, restoreMaterial } from './MaterialShelf';
import { MATERIAL_COMMANDS } from '../ui/MaterialControls';
import { followShelf } from '../ui/MaterialTiles';
import { STONE_PRESETS } from '../stones/presets';
import type { StoneMaterial } from '../world/stones/StoneGrowthShader';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';
import { WALK_CONFIG } from '../config/walkConfig';
import { placeOf, RockPicker } from '../engine/RockPicker';
import { SculptController, type BrushState } from '../engine/SculptController';
import { WalkMode } from '../engine/WalkMode';
import { kinOf, skinOf } from '../mine/CliffInside';
import { MINING_CONFIG } from '../config/miningConfig';
import { Footsteps } from '../snow/Footsteps';
import { isLivelySnow } from '../snow/SnowSettings';
import { normalizeMaterial, type MaterialSettings } from '../mining/MaterialSettings';
import { MineSession } from '../mine/MineSession';
import { formationSourceOf } from '../library/minedScene';
import { onTrail } from '../walk/TrailWalk';
import { Benchmark } from '../performance/Benchmark';
import { PerformanceScreen } from '../performance/PerformanceScreen';
import { PresetMenu } from '../ui/PresetMenu';
import { WalkPanel } from '../ui/WalkPanel';
import { CameraRig } from '../engine/CameraRig';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { LAB_CONFIG } from '../config/labConfig';
import { canPickRocks, choosePieces, followScene, hasOwnKit } from './PieceKits';
import { recipeFromProject } from './ProjectRecipe';
import { randomise } from './Randomise';
import { createShareLink, type SharedProject } from './ShareLink';
import {
  buildSceneCollision,
  platformMatrix,
  type WalkableCourse
} from '../walk/CourseBuilder';
import { applyPresetToDraft, isOnPreset, startFormation } from './PresetDraft';
import { createStarterProject } from './StarterProject';
import { LOOKS_CONFIG } from '../config/looksConfig';
import { isFacetedRockId, FACETED_ROCK_CONFIG } from '../config/facetedRockConfig';
import { levelFloor } from '../floor/FloorSystem';
import { canCarve, CarveSession } from './CarveSession';
import { mineObstacle, rocksOf } from '../mine/mineObstacle';
import { FACING, ScaleFigure, type FigurePosition } from '../engine/ScaleFigure';
import { FORMATION_CONFIG, isCaveId, isFormationId, type FormationView } from '../config/formationConfig';
import { createOutlineMaterial, OUTLINE_NAME } from '../engine/OutlineMaterial';
import { isPhysicalStyle } from '../world/stones/StoneLayerShader';
import type { WalkabilityReport } from '../walk/Walkability';
import { PreviewBuilder } from '../preview/PreviewBuilder';
import { Milestones } from '../utils/Milestones';
import { geometryKey, groundKey, isSameScene, modelKeyOf } from '../preview/previewKey';
import { WALK_REACH } from '../preview/previewJobs';
import { unpackGeometry, unpackMesh, type CoursePacket, type PreviewPacket } from '../preview/PreviewPacket';
import type { StonePreset } from '../stones/presets';
import { LabRenderer } from '../engine/LabRenderer';
import { Inspector } from '../ui/Inspector';
import {
  BRUSH_CONTROLS,
  controlGroups,
  fitCommand,
  levelFact,
  resetGroup,
  SCENE_FACT,
  setStage,
  snapToRange,
  writeControl,
  type Control,
  type ControlValue,
  WALK_IN_SNOW
} from '../ui/ParameterCatalog';
import { pieceCredits } from '../ui/credits';
import { RockBar } from '../ui/RockBar';
import { SculptBar } from '../ui/SculptBar';
import { piecesNeeded, type SourceKind } from '../stones/RockSource';
import { SplatSession } from '../splatting/SplatSession';
import { SPLAT_COMMANDS, SPLAT_FACT } from '../ui/SplatControls';
import { UiPreferences } from '../ui/UiPreferences';
import { LibraryPanel } from '../ui/LibraryPanel';
import { Shell } from '../ui/Shell';
import { downloadBlob, downloadJson, readFileAsText } from '../utils/download';
import { createTexturedExport } from '../export/TexturedStoneExport';
import { exportGlb, exportPngDataUrl, GLB_TYPE } from '../export/exporters';
import { minedKey, stageSize, type CameraView, type LabMode, type ProjectState } from './ProjectState';
import { fracturedRockFamily, isFracturedRockId } from '../config/fracturedRockConfig';
import { resolveSurfaceTexture } from '../stones/RockTextures';
import { stoneFormLabel, type StoneFormId } from '../stones/StoneForm';
import * as THREE from 'three';

function isTextEditingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/** Material inputs that change the ground's shape rather than its look. */
/** Metres from which a crystal stands in the way of a walker. */
const SOLID_CRYSTAL = 0.6;
const FLOOR_SHAPE_KEYS = new Set([
  'key',
  'relief',
  'berm',
  'bermWidth',
  'apronWidth',
  'cover',
  'coverSize',
  'hills',
  'bank',
  'bankBearing',
  'massif',
  'massifStart',
  'massifBearing',
  'massifArc',
  'massifCrags',
  'massifSnow',
  'shade',
  'mound',
  'wear',
  'dunes',
  'duneLength',
  'windBearing',
  'drift',
  'driftReach',
  'scoop',
  'scoopWidth',
  'growth',
  'duneSoftness',
  'water',
  'waterLevel',
  'waterBearing',
  'waterStart',
  'trees',
  'treeSize',
  'treeStart',
  'treeBearing',
  'treeArc',
  'treeSnow',
  'front'
]);
const FIELD_RADIUS = 60;

/** What people call the rock on stage: its preset, as long as it is that one, or its shape. */
function stageName(state: ProjectState): string {
  const preset = isOnPreset(state) ? STONE_PRESETS.find(({ id }) => id === state.presetId) : undefined;
  return preset?.name ?? (state.modelKey === null ? stoneFormLabel(state.archetype) : ROCK_TEXTURE_CONFIG.models[state.modelKey].label);
}

/** Whoever stands less than this above the ground stands on the ground, in metres. */
const GROUND_REACH = 0.6;
const CLUSTER_CLOSENESS = 2.3;
/** Share by which a key changes the reach of the brush. */
const BRUSH_STEP = 0.15;
/** Builds spent on a wanted number of triangles, and how near is near enough. */
const FIT_ATTEMPTS = 3;
const FIT_TOLERANCE = 0.04;

/** The meshes on stage and what they were built from. */
interface ShownScene {
  key: string;
  readonly packet: PreviewPacket;
  /** Sculpted in place since it was built, so its shading signals are out of date. */
  sculpted: boolean;
}

export class App {
  private readonly shell: Shell;
  private readonly state: AppState;
  private readonly renderer: LabRenderer;
  private readonly library: LibraryPanel;
  private readonly inspector: Inspector;
  private readonly sculptBar: SculptBar;
  private readonly rockBar: RockBar;
  /** Place of the rock last picked; a matter of view, so projects and undo leave it out. */
  private chosenRock: number | null = null;
  private readonly preferences = new UiPreferences();
  private readonly camera: CameraRig;
  /** The version off stage while two are compared. */
  private compared: { slot: ProjectSlot; side: 'a' | 'b' } | null = null;
  private readonly sculptor: SculptController;
  private readonly performanceScreen: PerformanceScreen;
  private walk: { readonly mode: WalkMode; readonly panel: WalkPanel } | null = null;
  private readonly mining: MineSession;
  private readonly splats: SplatSession;
  /** Mean colour of the rock on stage. */
  private skinTone: readonly [number, number, number] = [0.5, 0.5, 0.5];
  private readonly outline = createOutlineMaterial();
  private readonly figure = new ScaleFigure();
  private readonly presetMenu: PresetMenu;
  private readonly carving: CarveSession;
  private readonly levels = new LevelStore();
  /** Trial meshes of a fit, which must not take the levels on stage away. */
  private readonly trials = new LevelStore();
  private readonly levelView: LevelView;
  private readonly levelBar: LevelBar;
  private readonly exportDialog: ExportDialog;
  private measuring = 0;
  private model: { readonly key: string; readonly made: Promise<Model> } | null = null;
  /** Level of detail looked at, or null while the stage shows its own stones. */
  private levelChoice: LevelChoice | null = null;
  /** A formation slider is being dragged, so a coarse mesh is enough. */
  private shapingFormation = false;
  private stageRadius = 1;
  private readonly builder = new PreviewBuilder();
  public readonly milestones = new Milestones();
  /** What the preview was last asked to show. */
  private wanted: ProjectState | null = null;
  /** Detail pieces are on their way. */
  private fetching = false;
  private shown: ShownScene | null = null;
  private stagings = 0;
  private staging = false;
  private reframe = false;
  private committingStroke = false;
  /** Formation that already stands on stage as a coarse mesh. */
  private roughed = '';
  private floorShape = '';
  /** Trails and homes of the scene on stage. */
  private trails: PreviewPacket['trails'];
  private dressed = '';
  private opened = (): void => undefined;
  /** Resolves when there is something to look at. */
  public readonly ready = new Promise<void>((resolve) => {
    this.opened = resolve;
  });
  private material: StoneMaterial;
  private materialSignature: string;
  private missingImages = '';
  private rebuildFrame = 0;
  private fieldRebuildTimer: number | null = null;
  private panelFrame = 0;
  private pendingPanel: ProjectState | null = null;
  private pendingLibrary = false;
  private framedKey = '';
  private framedSize = 1;
  private lastMode: LabMode | null = null;
  private lastFieldKey = '';
  /** Camera to restore after the next rebuild, instead of framing it. */
  private keptView: CameraView | null = null;

  public constructor(root: HTMLElement, shared: SharedProject | null = null) {
    this.shell = new Shell(root);
    this.state = new AppState();
    if (shared !== null) {
      this.state.replaceProject(shared.project);
    }
    this.renderer = new LabRenderer(this.shell.elements.viewport);
    this.camera = new CameraRig(this.renderer.camera, this.renderer.controls);
    this.shell.onInsets((insets) => this.renderer.setInsets(insets));
    this.renderer.onStrain(() => {
      if (this.state.state.surface.quality === 'auto' && this.renderer.lowerAutomaticQuality()) {
        this.scheduleRebuild();
      }
    });
    this.renderer.onStats((stats) => this.shell.setPerformanceStats(stats));

    const appearance = this.appearance(this.state.state);
    this.materialSignature = stoneMaterialSignature(appearance);
    this.material = createStoneMaterial(appearance, MATERIAL_IMAGES);
    this.sculptor = new SculptController(
      this.renderer.canvas,
      this.renderer.camera,
      this.renderer.controls,
      this.renderer.scene,
      (layer) => {
        this.committingStroke = true;
        this.state.update('sculpt', (draft) => {
          draft.sculptLayer = layer;
        });
        this.committingStroke = false;
      },
      (reach) => this.setReach(reach)
    );
    this.mining = new MineSession({
      renderer: this.renderer,
      viewport: this.shell.elements.viewport,
      project: () => this.state.state,
      stones: () => this.stonesOnStage().filter(({ userData }) => userData.home === undefined && userData.worn !== true),
      radius: () => this.stageRadius,
      carrier: () => this.splats.carrier(),
      standing: () => this.stonesOnStage().filter(({ userData }) => userData.home !== undefined || userData.worn === true),
      createMaterial: (material) => {
        const appearance = this.appearance(this.state.state);
        return appearance.cave
          ? this.renderer.cave.freeze(createStoneMaterial(appearance, MATERIAL_IMAGES), appearance.cave)
          : createStoneMaterial({ ...appearance, material }, MATERIAL_IMAGES);
      },
      formation: () => {
        const { state } = this.state;
        const packet = this.shown?.packet;
        return packet === undefined || state.mode === 'single' || state.source.kind === 'pieces' ? undefined : formationSourceOf(recipeFromProject(state));
      },
      damage: () => this.state.state.mined?.damage ?? null,
      keepDamage: (damage) =>
        this.state.adjust('mined', (draft) => {
          draft.mined = damage && { key: minedKey(draft), damage };
        }),
      say: (message) => this.shell.toast(message),
      complain: (message) => this.shell.toast(message, 'error')
    });
    this.performanceScreen = new PerformanceScreen(root, {
      renderer: this.renderer,
      textures: () => this.texturesInUse(),
      levels: () => this.levels.ready(this.state.state)?.levels.map(({ triangles }) => triangles) ?? [],
      benchmark: (onProgress, signal) => {
        const { state } = this.state;
        return new Benchmark({
          renderer: this.renderer.renderer,
          scene: this.renderer.scene,
          settings: settingsFromProject(state),
          appearance: this.appearance(state)
        }).run(onProgress, signal);
      }
    });

    this.library = new LibraryPanel(this.shell.elements.library, {
      onArchetype: (archetype) => this.setArchetype(archetype),
      onModel: (key) => {
        this.state.update('project', (draft) => {
          draft.modelKey = key;
          draft.sculptLayer = null;
          draft.mode = 'single';
        });
      },
      onPreset: (preset) => this.applyPreset(preset)
    });
    this.presetMenu = new PresetMenu(root, (preset) => this.applyPreset(preset));

    this.inspector = new Inspector(
      this.shell.elements.inspector,
      () => this.state.state,
      () => this.pickedRock(),
      this.preferences,
      {
        onChange: (control, value, commit) => this.changeControl(control, value, commit),
        onToggleStage: (kind, enabled) =>
          this.state.update('stages', (draft) => setStage(draft, kind, enabled)),
        onSelectStage: (kind) => this.state.selectStage(kind),
        onResetGroup: (group) => this.state.update('project', (draft) => resetGroup(draft, group)),
        onRandomise: (groups) =>
          this.state.update('project', (draft) =>
            randomise(draft, groups, this.preferences.locked)
          ),
        onClearSculpt: () =>
          this.state.update('sculpt', (draft) => {
            draft.sculptLayer = null;
          }),
        onFollow: (owner) =>
          this.state.update('stone', (draft) =>
            owner === null ? choosePieces(draft, null, []) : followScene(draft, owner)
          ),
        onImages: (part, files) => void this.takeImages(part, files)
      }
    );
    this.levelView = new LevelView(
      this.renderer.stoneGroup,
      this.renderer.camera,
      (stones) => {
        const { state } = this.state;
        const { sheets } = this.appearance(state);
        const { surface } = state;
        return this.renderer.shadeStones(stones, {
          sheets,
          reach: this.stageRadius,
          physical: isPhysicalStyle(surface.style),
          tier: this.renderer.qualityTier(surface.quality)
        });
      },
      (level) => this.tellLevel(level)
    );
    this.renderer.controls.addEventListener('change', () => this.levelView.update());
    this.levelBar = new LevelBar(this.shell.elements.viewport, {
      onChoose: (choice) => {
        this.levelChoice = choice;
        this.levelBar.mark(choice);
        this.levelView.choose(choice);
        this.renderer.wake();
      },
      onClose: () => this.leaveLevels()
    });
    this.exportDialog = new ExportDialog(root, (choice) => void this.exportChosen(choice), (choice) => this.measureSoon(choice));

    this.splats = new SplatSession({
      renderer: this.renderer,
      viewport: this.shell.elements.viewport,
      root,
      project: () => this.state.state,
      settled: () => this.stageSettled,
      ready: () => this.canSplat(),
      mining: () => this.mining.wanted,
      restage: () => this.scheduleRebuild(),
      stones: () => this.stonesOnStage(),
      clearness: () => this.clearness(),
      snowLift: () => {
        const snow = resolveSnow(this.state.state.stages);
        return snow === undefined ? 0 : snow.amount * snow.thickness;
      },
      meshFiles: () => this.meshFiles(),
      name: () => this.exportName(this.state.state),
      change: (mutate) => this.state.update('splats', mutate),
      tell: (fact) => this.inspector.setFact(SPLAT_FACT, fact),
      say: (message) => this.shell.toast(message),
      complain: (message) => this.shell.toast(message, 'error')
    });

    this.shell.onInspectorTab((tab) => this.inspector.show(tab));

    this.sculptBar = new SculptBar(this.shell.elements.viewport, () => this.state.state, {
      onTool: (tool) =>
        this.state.adjust('viewport', (draft) => {
          draft.sculpt.tool = tool;
        }),
      onBrush: (control, value) =>
        this.state.adjust('viewport', (draft) => control.write(draft, value)),
      onMirror: () =>
        this.state.adjust('viewport', (draft) => {
          draft.sculpt.symmetry = !draft.sculpt.symmetry;
        }),
      onOriginal: (shown) => this.sculptor.showOriginal(shown),
      onDone: () => this.toggleSculpt()
    });

    this.carving = new CarveSession(
      {
        canvas: this.renderer.canvas,
        camera: this.renderer.camera,
        controls: this.renderer.controls,
        scene: this.renderer.scene,
        viewport: this.shell.elements.viewport,
        rocks: () => this.stonesOnStage().filter(({ userData }) => userData.home === undefined && userData.worn !== true),
        extent: () => this.shown?.packet.bounds ?? { radius: 1, height: 1 },
        say: (message) => this.shell.toast(message),
        onActive: () => {
          this.syncChrome(this.state.state, false);
          this.showRocks();
        },
        wake: () => this.renderer.wake()
      },
      this.state
    );
    this.rockBar = new RockBar(this.shell.elements.viewport, {
      onStep: (direction) => this.stepRock(direction),
      onOpen: () => this.shell.openPanel('shape')
    });
    new RockPicker(
      this.renderer.canvas,
      this.renderer.camera,
      INTERFACE_CONFIG.limits.tapTravel,
      () => (canPickRocks(this.state.state) && !this.mining.wanted && !this.carving.active ? this.stonesOnStage() : null),
      (mesh) => this.pickRock(this.placesOnStage().find(({ stones }) => stones.some((stone) => stone === mesh))?.place ?? null)
    );

    this.state.subscribe((project, reason) => this.handleStateChange(project, reason));
    this.bindCommands();
    this.bindFiles();
    this.bindKeyboard();
    this.library.render(this.state.state);
    this.inspector.render();
    this.sculptBar.render(this.state.state);
    this.syncChrome(this.state.state, true);
    this.keptView = shared?.camera ?? null;
    this.rebuildPreview(this.state.state, true);
    if (shared !== null) {
      this.shell.toast('Opened a shared stone. Undo brings back your own.');
    }
  }

  /** Tell the person about something that went wrong before the app was ready. */
  public report(message: string): void {
    this.shell.toast(message, 'error');
  }

  private handleStateChange(project: ProjectState, reason: StateChangeReason): void {
    const library = reason === 'project' || reason === 'stone' || reason === 'mode';
    this.schedulePanels(project, library);
    // A single stone is named once it is built, with what a walker can use of it.
    const named = project.mode === 'single' && reason !== 'mode' && reason !== 'project';
    this.syncChrome(project, !named);
    this.showRocks();
    this.carving.follow();

    this.renderer.wake();
    if (this.committingStroke && this.shown !== null) {
      // The brush has already shaped this mesh; it is shaded afresh when sculpting ends.
      this.shown.key = this.sceneKey(project, false);
      this.shown.sculpted = true;
      return;
    }

    if (reason === 'mined') {
      return;
    }
    if (reason === 'splats') {
      this.splats.follow();
      return;
    }
    if (reason === 'light' || (reason === 'viewport' && project.mode === this.lastMode)) {
      this.applyLighting(project);
      this.renderer.setTurntable(project.turntable);
      this.renderer.setWireframe(project.wireframe);
      this.sculptor.setBrush(this.brushState(project));
      this.splats.follow();
      return;
    }

    this.scheduleRebuild();
  }

  private floorShapeOf(floor: ProjectState['floor']): string {
    return JSON.stringify(Object.entries(floor).filter(([key]) => FLOOR_SHAPE_KEYS.has(key)));
  }

  private schedulePanels(state: ProjectState, library: boolean): void {
    this.pendingPanel = state;
    this.pendingLibrary ||= library;
    if (this.panelFrame !== 0) {
      return;
    }
    this.panelFrame = window.requestAnimationFrame(() => {
      this.panelFrame = 0;
      const next = this.pendingPanel;
      const refreshLibrary = this.pendingLibrary;
      this.pendingPanel = null;
      this.pendingLibrary = false;
      if (next === null) {
        return;
      }
      this.inspector.render();
      this.sculptBar.render(next);
      if (refreshLibrary) {
        this.library.render(next);
        this.presetMenu.render(next);
      }
    });
  }

  private syncChrome(state: ProjectState, refreshLabel: boolean): void {
    this.shell.setMode(this.mining.wanted ? 'mine' : state.mode);
    this.shell.setSource(state.source.kind);
    const carving = this.carving?.active === true;
    const sculpting = carving || (state.sculpt.active && state.mode === 'single');
    this.shell.setPressed('sculpt', sculpting);
    this.shell.setSculpting(sculpting);
    this.shell.setCarving(carving);
    this.shell.setPressed('turntable', state.turntable);
    this.shell.setEnabled('undo', this.state.canUndo());
    this.shell.setEnabled('redo', this.state.canRedo());
    this.shell.setBookmarks(state.views.length);
    this.shell.setTabs(new Set(controlGroups(state).map(({ tab }) => tab)));
    if (refreshLabel) {
      const detail =
        state.mode === 'single'
          ? ''
          : state.mode === 'cluster'
            ? isFormationId(state.archetype)
              ? `Seed ${state.seed}`
              : `Cluster of ${Math.round(recipeAtSize(recipeFromProject(state)).recipe.cluster.budget)}`
            : state.mode === 'walk'
              ? 'Walking test'
              : `World seed ${Math.trunc(state.field.seed)}`;
      const title = state.mode === 'field' ? 'Stone field' : stageName(state);
      this.shell.setObjectLabel(title, detail, this.creditsFor(state));
    }
  }

  private scheduleRebuild(): void {
    if (this.rebuildFrame !== 0) {
      return;
    }
    this.rebuildFrame = window.requestAnimationFrame(() => {
      this.rebuildFrame = 0;
      this.rebuildPreview(this.state.state, false);
    });
  }

  private appearance(state: ProjectState): StoneAppearance {
    // A single block of its ice is shown as any other stone.
    const inCave = (state.mode === 'cluster' || (state.mode === 'walk' && state.arena.place === 'scene')) && isCaveId(state.archetype);
    if (inCave) {
      const { caveRock, caveMouth, caveSkylight } = state.formation;
      return { ...this.caveAppearance(state), cave: { rock: (caveRock ?? 0) > 0.5, shut: isShut({ mouth: caveMouth, skylight: caveSkylight }) } };
    }
    const hasCarvedCracks =
      state.mode !== 'field' && state.modelKey === null && isFacetedRockId(state.archetype);
    return {
      stages: hasCarvedCracks ? withoutDrawnCracks(state.stages) : state.stages,
      textureKey: state.textureKey,
      style: state.surface.style,
      bands: LOOKS_CONFIG.toon.bands,
      debugView: state.surface.debugView,
      maxSlope: state.walk.maxSlope,
      sheets: state.modelKey === null ? resolveSheeting(state.archetype, state.formation) : undefined,
      rich: this.renderer.qualityTier(state.surface.quality).rich,
      material: state.mode === 'field' ? null : state.material ?? this.insideOf(state),
      snowLight: isLivelySnow(state.snow) ? this.renderer.floor.snowUniforms : undefined,
      floor: this.renderer.floor.stoneUniforms
    };
  }

  /** A cave brings its own shader: ice needs nothing under it, and rock only its texture. */
  private caveAppearance(state: ProjectState): StoneAppearance {
    return {
      stages: state.formation.caveRock > 0 ? state.stages.filter(({ kind }) => kind === 'texture') : [], textureKey: state.textureKey, style: 'realistic', bands: LOOKS_CONFIG.toon.bands, debugView: state.surface.debugView,
      maxSlope: state.walk.maxSlope, rich: false, material: null, floor: this.renderer.floor.stoneUniforms
    };
  }

  /** What the broken faces of a plain cliff show, where some of it has been mined. */
  private insideOf({ mined, mode }: ProjectState): MaterialSettings | null {
    const kind = mined === null || mode === 'single' || this.mining?.wanted ? null : normalizeMaterial(mined.damage.material);
    return kind && kinOf(kind, this.skinTone);
  }

  private applyLighting(state: ProjectState): void {
    const { paths, light, seed } = state;
    const sparse = this.renderer.qualityTier(state.surface.quality).rockDetail < 1;
    this.renderer.settlement.show(this.trails, {
      lights: paths.lights,
      villagers: sparse ? Math.ceil(paths.villagers / 2) : paths.villagers,
      sun: light.elevation,
      seed
    });
    this.renderer.setLighting(state.environment, state.light, state.surface, this.stageRadius);
    if (this.renderer.cave.shown) {
      this.renderer.lightCave(state.cave, state.light, this.renderer.qualityLevel(state.surface.quality));
    }
    this.renderer.setAmbience(state.weather, state.post, {
      reach: this.stageRadius,
      windBearing: state.floor.windBearing
    });
  }

  private applyFloorSurface(state: ProjectState): void {
    const lying = resolveSnow(state.stages)?.amount ?? 0;
    this.renderer.floor.applySurface(state.floor, lying);
    this.renderer.floor.applySnow(state.floor, state.snow, this.renderer.qualityLevel(state.surface.quality), lying);
  }

  /** Occlusion, moss fronds and ground cover for what stands on stage. */
  private dress(
    state: ProjectState,
    floor: ProjectState['floor'],
    reach: number,
    rebuilt: boolean,
    view?: FormationView
  ): void {
    const { surface, sculpt, mode } = state;
    const sculpting = sculpt.active && mode === 'single';
    const plainStage = surface.debugView !== 'none';
    const bare = sculpting || plainStage;
    const carpet = bare ? undefined : resolveCarpet(state.stages, surface.style);
    const options = {
      reach,
      view,
      physical: isPhysicalStyle(surface.style),
      tier: this.renderer.qualityTier(surface.quality),
      sheets: this.appearance(state).sheets
    };
    const { trails, tracks, trackBearing, trackAside, trackBend, trackSeed } = state.snow;
    const outfit = JSON.stringify([this.floorShapeOf(floor), bare, carpet, options, trails, tracks, trackBearing, trackAside, trackBend, trackSeed]);
    if (rebuilt || outfit !== this.dressed) {
      this.dressed = outfit;
      this.renderer.dressStage(bare ? { ...floor, cover: 0, trees: 0, front: 0 } : floor, carpet, options);
    }
  }

  /** Plain backdrops keep their level studio floor. */
  private stageFloor(state: ProjectState): ProjectState['floor'] {
    const floor = floorAtSize(state.floor, stageSize(state));
    return state.surface.backdrop === 'sky' ? floor : { ...floor, hills: 0, bank: 0, mound: 0 };
  }

  /** The material on stage, or a new one when the look asks for it. */
  private materialFor(state: ProjectState): StoneMaterial {
    const appearance = this.appearance(state);
    if (stoneMaterialSignature(appearance) === this.materialSignature) {
      return this.material;
    }
    const material = createStoneMaterial(appearance, MATERIAL_IMAGES);
    return appearance.cave ? this.renderer.cave.freeze(material, appearance.cave) : material;
  }

  private adoptMaterial(material: StoneMaterial, state: ProjectState): void {
    if (material !== this.material) {
      this.renderer.retire(this.material);
      this.material = material;
      this.materialSignature = stoneMaterialSignature(this.appearance(state));
    }
  }

  private brushState(state: ProjectState): BrushState | null {
    const { active, tool, symmetry } = state.sculpt;
    return active && state.mode === 'single'
      ? { tool, symmetry, radius: state.brush.radius, strength: state.brush.strength }
      : null;
  }

  private sceneKey(state: ProjectState, draft: boolean): string {
    return `${geometryKey(state, this.formationDetail(state, draft))}${groundKey(state)}${this.toleranceOf(state, draft)}`;
  }

  /** Whether everything asked for is on stage. */
  public get settled(): boolean {
    return this.stageSettled && this.splats.settled;
  }

  private get stageSettled(): boolean {
    const levels = this.levelChoice === null || (!this.levels.busy && this.levelView.settled);
    return levels && !this.builder.busy && !this.staging && !this.fetching && this.rebuildFrame === 0 && this.renderer.settled;
  }

  private rebuildPreview(asked: ProjectState, forceFrame: boolean): void {
    // Mining starts from the whole formation and does its damage again.
    const state = this.mining.wanted ? { ...asked, mined: null } : asked;
    this.wanted = state;
    this.reframe ||= forceFrame;
    if (state.mode === 'field') {
      this.stageField(state);
      return;
    }
    if (this.fieldRebuildTimer !== null) {
      window.clearTimeout(this.fieldRebuildTimer);
      this.fieldRebuildTimer = null;
    }
    this.lastFieldKey = '';
    this.shell.setBusy(true);
    if (state.mode === 'single' && state.modelKey !== null && !isModelReady(state.modelKey)) {
      this.awaitModel(state.modelKey);
      return;
    }
    const needed = piecesOf(state);
    const pieces = readyPieces(needed);
    if (pieces === undefined) {
      this.awaitPieces(needed);
      return;
    }

    const turn = this.renderer.stoneGroup.rotation.y;
    const request = this.milestones.next();
    // Another scene has been asked for since, and its own build is on the way.
    const outdated = (): boolean => this.wanted !== null && !isSameScene(state, this.wanted);
    const failed = (error: Error): void => {
      if (!outdated()) {
        this.reportBuildFailure(error);
      }
    };
    if (state.mode === 'walk' && state.arena.place === 'course') {
      const job = { state: { ...state, floor: levelFloor(state.floor) }, draft: false, detail: this.formationDetail(state, false), turn: 0 };
      this.builder.request('course', job, (course) => {
        if (!outdated()) {
          void this.stageCourse(state, course);
        }
      }, failed);
      return;
    }

    const whole = this.sceneKey(state, false);
    const firstLook =
      state.mode === 'cluster' && isFormationId(state.archetype) && this.roughed !== whole;
    const draft = this.shapingFormation || firstLook;
    const key = this.sceneKey(state, draft);
    const { shown } = this;
    const reshade = shown?.sculpted === true && !state.sculpt.active;
    if (shown?.key === key && !reshade && state.mode !== 'walk') {
      this.builder.cancel();
      void this.stageScene(state, null, key, request);
      return;
    }
    this.builder.request(
      'preview',
      {
        state,
        draft,
        detail: this.formationDetail(state, draft),
        tolerance: this.toleranceOf(state, draft),
        turn,
        pieces
      },
      (packet, { asked: queued, began, ended, received }) => {
        this.milestones.record(request, 'queue', draft, queued, began);
        this.milestones.record(request, 'build', draft, began, ended);
        this.milestones.record(request, 'delivery', draft, ended, received);
        if (outdated()) {
          return;
        }
        void this.stageScene(state, packet, key, request);
        if (draft) {
          this.roughed = whole;
          if (!this.shapingFormation) {
            this.scheduleRebuild();
          }
        }
      },
      failed,
      { here: state.modelKey !== null }
    );
  }

  /** Say once that images of a shared material are not here. */
  private tellMissing(names: readonly string[]): void {
    const key = names.join();
    if (key !== this.missingImages) {
      this.missingImages = key;
      this.inspector.render();
      if (names.length > 0) {
        this.shell.toast('This material wears images that are not on this device. It is shown without them.');
      }
    }
  }

  private open(): void {
    this.renderer.start();
    this.opened();
  }

  private reportBuildFailure(error: Error): void {
    console.error(error);
    this.shell.setBusy(false);
    this.shell.toast('This stone could not be built. Undo brings back the last one.', 'error');
    this.open();
  }

  /** Wait for what a look needs, so that nothing is drawn before its textures arrive. */
  private async prepareLook(
    state: ProjectState,
    stones: readonly THREE.Mesh[],
    passed: (stage: 'images' | 'textures' | 'compile', from: number) => void = () => undefined
  ): Promise<StoneMaterial | null> {
    this.stagings += 1;
    const turn = this.stagings;
    this.staging = true;
    const images = imagesOf(state.material?.own ?? {});
    if (images.length > 0) {
      const from = performance.now();
      await MATERIAL_IMAGES.load(images);
      passed('images', from);
      if (turn !== this.stagings) {
        return null;
      }
      this.tellMissing(MATERIAL_IMAGES.missing(images));
    }
    const material = this.materialFor(state);
    // Asking for a look's textures starts loading them.
    void [...this.texturesFor(state)];
    const fetching = performance.now();
    await Promise.all([
      MATERIAL_IMAGES.ready(),
      this.renderer.skyReady(state.surface.sky)
    ]);
    passed('textures', fetching);
    if (turn === this.stagings && (this.shown === null || material !== this.material)) {
      const from = performance.now();
      await this.renderer.precompile(stones, material, state.surface).catch((error: unknown) => {
        console.error('The look could not be compiled ahead of time.', error);
      });
      passed('compile', from);
    }
    if (turn !== this.stagings) {
      if (material !== this.material) {
        material.dispose();
      }
      return null;
    }
    this.staging = false;
    return material;
  }

  /** Put a built scene on stage, or restyle the one that stands there. */
  private async stageScene(
    state: ProjectState,
    packet: PreviewPacket | null,
    key: string,
    request: number
  ): Promise<void> {
    const placeholder = this.material;
    const draft = packet?.draft === true;
    const unpacking = performance.now();
    const built = packet?.meshes.map((mesh) => unpackMesh(mesh, placeholder));
    if (built !== undefined && state.mined !== null) {
      this.skinTone = skinOf(built.filter(({ userData }) => userData.home === undefined && userData.worn !== true));
    }
    this.milestones.record(request, 'unpack', draft, unpacking);
    const material = await this.prepareLook(state, built ?? this.stonesOnStage(), (stage, from) =>
      this.milestones.record(request, stage, draft, from)
    );
    const staging = performance.now();
    const current = packet ?? this.shown?.packet;
    if (material === null || current === undefined) {
      built?.forEach(({ geometry }) => geometry.dispose());
      return;
    }
    const outline = state.surface.style === 'toon' ? this.outline : undefined;
    this.levelView.close();
    this.leaveWalk();
    this.mining.pause();
    this.renderer.setQuality(this.renderer.qualityTier(state.surface.quality));
    this.renderer.setTurntable(state.turntable && !state.sculpt.active && current.cave === undefined);
    this.applyFloorSurface(state);
    this.adoptMaterial(material, state);
    this.renderer.showSingleMode();
    if (built === undefined) {
      this.renderer.restyleStones(material, outline);
    } else {
      this.renderer.clearStones();
      for (const mesh of built) {
        mesh.material = material;
        this.renderer.addStoneMesh(mesh, outline);
      }
      if (current.massif !== undefined) {
        this.renderer.massif.show(unpackGeometry(current.massif), this.stageFloor(state), state.seed);
      }
      this.shown = { key, packet: current, sculpted: false };
    }
    this.renderer.massif.mesh.material = material;
    this.trails = current.trails;
    if (built !== undefined || (current.cave !== undefined) !== this.renderer.cave.shown) {
      this.renderer.enterCave(current.cave, state.surface.quality);
    }
    if (state.mode === 'walk') {
      const { solid } = this.splats;
      const reach = solid === null ? current.bounds.radius : this.splats.reach;
      const trail = solid === null ? current.trails?.trails[0] : undefined;
      this.enterWalk(state, () => {
        const scene = solid === null && current.cave !== undefined
          ? this.caveCourse(this.stonesOnStage(), reach)
          : this.openCourse(solid === null ? this.stonesOnStage() : [solid], reach);
        return trail === undefined ? scene : onTrail(scene, trail, (x, z) => this.renderer.floor.topAt(x, z));
      }, current);
    } else {
      this.furnish(state, current, built !== undefined);
    }
    this.finishStaging(state);
    this.milestones.record(request, 'stage', current.draft === true, staging);
    this.followLevels(state, current);
    if (!current.draft) {
      this.resumeMining();
    }
  }

  /** Go on mining the rocks that have come on stage, if they can be. */
  private resumeMining(): void {
    const obstacle = this.miningObstacle();
    this.shell.setObstacle('mine', obstacle);
    if (!this.mining.wanted) {
      return;
    }
    if (obstacle === undefined) {
      this.mining.resume();
      return;
    }
    this.mining.leave();
    this.shell.toast(obstacle);
    this.syncChrome(this.state.state, false);
  }

  /** Walk about among rocks, on the ground as it is drawn. */
  private openCourse(meshes: readonly THREE.Mesh[], radius: number): WalkableCourse {
    const { floor } = this.renderer;
    const scene = buildSceneCollision(meshes, radius, [floor.solid(WALK_CONFIG.walker.wade)]);
    scene.spawn.y += floor.topAt(scene.spawn.x, scene.spawn.z);
    return scene;
  }

  /** Walk in from the back of a cave, towards the light. */
  private caveCourse(meshes: readonly THREE.Mesh[], radius: number): WalkableCourse {
    const { cave } = this.renderer;
    const [ground, stones] = cave.solids(0.3, [3, 4], 0.12);
    const crystals = cave.crystalSolid(SOLID_CRYSTAL);
    const { x, y, z } = cave.entrance;
    return {
      ...buildSceneCollision(meshes, radius, [ground, ...(stones ? [stones] : []), ...(crystals ? [crystals] : [])]),
      spawn: new THREE.Vector3(x, y + 0.3, z),
      view: new THREE.Vector3(0.5, 1.7, 3.4)
    };
  }

  /** Credit keys of the outside works that are on stage. */
  private creditsFor({ mode, modelKey, source }: ProjectState): string[] {
    if (mode === 'field') {
      return [];
    }
    const model = mode === 'single' && modelKey !== null ? [modelKey] : [];
    return [...model, ...pieceCredits(piecesNeeded(source))];
  }

  /** The rocks of the scene in order, each with its meshes. */
  private placesOnStage(): { readonly place: number; readonly stones: readonly THREE.Mesh[] }[] {
    const rocks = new Map<number, THREE.Mesh[]>();
    this.stonesOnStage().forEach((stone, index) => {
      if (stone.userData.home !== undefined || stone.userData.worn === true) {
        return;
      }
      const place = placeOf(stone, index);
      rocks.set(place, [...(rocks.get(place) ?? []), stone]);
    });
    return [...rocks].map(([place, stones]) => ({ place, stones })).sort((a, b) => a.place - b.place);
  }

  /** Place of the picked rock, while rocks can be picked. */
  private pickedRock(): number | null {
    return canPickRocks(this.state.state) ? this.chosenRock : null;
  }

  private pickRock(place: number | null): void {
    this.chosenRock = place;
    this.showRocks();
    this.inspector.render();
  }

  private stepRock(direction: 1 | -1): void {
    const rocks = this.placesOnStage();
    const places = rocks.map(({ place }) => place);
    const at = this.chosenRock === null ? -1 : places.indexOf(this.chosenRock);
    const next = at < 0 ? (direction > 0 ? 0 : places.length - 1) : (at + direction + places.length) % places.length;
    const rock = rocks[next];
    if (rock === undefined) {
      return;
    }
    this.pickRock(rock.place);
    const centre = rock.stones
      .reduce((box, stone) => box.expandByObject(stone), new THREE.Box3())
      .getCenter(new THREE.Vector3());
    if (!this.renderer.isInView(centre)) {
      this.camera.shift(centre);
    }
  }

  /** Let go of a rock that the scene no longer has. */
  private settlePick(): void {
    const gone = !this.placesOnStage().some(({ place }) => place === this.chosenRock);
    if (gone && this.chosenRock !== null) {
      this.pickRock(null);
    } else {
      this.showRocks();
    }
  }

  /** Outline the picked rock and those with kits of their own, and name the picked one. */
  private showRocks(): void {
    const { state } = this.state;
    if (!canPickRocks(state) || this.mining.wanted || this.carving?.active === true) {
      this.renderer.highlight.show([], []);
      this.rockBar.hide();
      return;
    }
    const rocks = this.placesOnStage();
    const own = rocks.filter(({ place }) => hasOwnKit(state.source, place));
    const index = rocks.findIndex(({ place }) => place === this.chosenRock);
    this.renderer.highlight.show(
      rocks[index]?.stones ?? [],
      own.flatMap(({ stones }) => stones)
    );
    this.rockBar.show(
      index < 0 ? null : { number: index + 1, own: own.includes(rocks[index]) },
      rocks.length,
      own.length
    );
    this.renderer.wake();
  }

  private stonesOnStage(): THREE.Mesh[] {
    return this.renderer.stoneGroup.children.filter(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh && child.name !== OUTLINE_NAME
    );
  }

  /** Floor, plants, brushes and camera for the scene on stage. */
  private furnish(state: ProjectState, scene: PreviewPacket, rebuilt: boolean): void {
    const { bounds, stand, sculpt, walkability } = scene;
    const floor = this.stageFloor(state);
    this.settleFloor(floor, scene.ground, bounds.radius, rebuilt);
    const figure = state.surface.figure && scene.cave === undefined ? stand : undefined;
    this.layTracks(state, figure);
    this.figure.show(this.renderer.stoneGroup, figure && this.setDown(figure));
    if (scene.draft || scene.cave !== undefined) {
      this.renderer.undress();
    } else {
      this.dress(state, floor, bounds.radius, rebuilt, this.viewOf(state, scene).view);
    }
    this.renderer.setWireframe(state.wireframe);
    const brush = this.brushState(state);
    if (rebuilt || (brush !== null) !== this.sculptor.active) {
      const [mesh] = this.stonesOnStage();
      this.sculptor.attach(sculpt === undefined ? null : { mesh, ...sculpt }, brush);
    } else {
      this.sculptor.setBrush(brush);
    }
    if (walkability !== undefined) {
      this.describeStone(state, walkability);
    }
    this.frame(state, scene);
  }

  private settleFloor(
    floor: ProjectState['floor'],
    ground: PreviewPacket['ground'],
    reach: number,
    rebuilt: boolean
  ): void {
    const shape = this.floorShapeOf(floor);
    if (rebuilt || shape !== this.floorShape) {
      this.floorShape = shape;
      this.renderer.floor.settleField(ground, reach, floor);
    }
  }

  /** Put somebody's feet on the ground as it is drawn, unless a rock carries them. */
  private setDown({ x, y, z }: FigurePosition): FigurePosition {
    const { floor } = this.renderer;
    const top = floor.topAt(x, z);
    return y - top > GROUND_REACH ? { x, y, z } : { x, y: top - floor.give, z };
  }

  private layTracks({ snow, surface }: ProjectState, stands?: FigurePosition): void {
    const { floor } = this.renderer;
    const onGround = stands !== undefined && stands.y - floor.topAt(stands.x, stands.z) <= GROUND_REACH;
    floor.layTracks(snow, this.renderer.qualityLevel(surface.quality), onGround ? { x: stands.x, z: stands.z, heading: FACING } : undefined);
  }

  private finishStaging(state: ProjectState): void {
    if (this.keptView !== null && state.mode !== 'walk') {
      this.camera.set(this.keptView);
    }
    this.keptView = null;
    this.applyLighting(state);
    this.lastMode = state.mode;
    this.settlePick();
    this.renderer.wake();
    this.shell.setBusy(this.builder.busy);
    this.open();
    this.splats.follow();
  }

  /** Splats stand for finished stones and scenes, not for ones being shaped, walked on or mined. */
  private canSplat(): boolean {
    const { mode, sculpt } = this.state.state;
    return (mode === 'single' || mode === 'cluster') && !sculpt.active && !this.mining.wanted && this.shown?.packet.draft === false;
  }

  /** How far light goes into what the rocks are made of. */
  private clearness(): number {
    if (this.renderer.cave.shown) {
      return 1;
    }
    const { material } = this.state.state;
    const own = this.stonesOnStage().reduce((most, { userData }) => Math.max(most, Number(userData.clear ?? 0)), 0);
    return Math.max(own, material === null ? 0 : (material.own ?? MATERIAL_CONFIG.materials[material.key]).look.clear);
  }

  private stageField(state: ProjectState): void {
    this.trails = undefined;
    this.builder.cancel();
    this.shown = null;
    this.floorShape = '';
    this.dressed = '';
    const force = this.reframe;
    this.reframe = false;
    void this.prepareLook(state, []).then((material) => {
      if (material === null) {
        return;
      }
      this.leaveLevels();
      this.leaveWalk();
      this.mining.leave();
      this.renderer.setQuality(this.renderer.qualityTier(state.surface.quality));
      this.applyFloorSurface(state);
      this.adoptMaterial(material, state);
      this.sculptor.attach(null, null);
      this.stageRadius = FIELD_RADIUS;
      this.applyLighting(state);
      this.scheduleFieldRebuild(state, force);
      this.shell.setBusy(false);
      this.open();
      this.splats.follow();
    });
  }

  /** Name the stone and how much of it a walker can use. */
  private describeStone(state: ProjectState, { area, levels }: WalkabilityReport): void {
    const count = levels.length;
    this.shell.setObjectLabel(
      stageName(state),
      `${area.toFixed(1)} m² walkable, ${count} ${count === 1 ? 'level' : 'levels'}`,
      this.creditsFor(state)
    );
  }

  /** The view that shows a scene first, and whether it was set by hand. */
  private viewOf(state: ProjectState, { view: usual, composed: ruled }: PreviewPacket): { readonly view?: FormationView; readonly byHand: boolean } {
    const preset = STONE_PRESETS.find(({ id }) => id === state.presetId);
    // A view that was set by hand fits its own seed only.
    const composed = preset?.archetype === state.archetype && (ruled !== true || preset.seed === state.seed) ? preset.view : undefined;
    return composed === undefined
      ? { view: usual, byHand: false }
      : { view: viewAtSize(composed, stageSize(state) / (preset?.scene?.size ?? 1)), byHand: true };
  }

  private frame(state: ProjectState, scene: PreviewPacket): void {
    const { bounds, cave } = scene;
    const size = stageSize(state);
    const { view, byHand } = this.viewOf(state, scene);
    this.stageRadius = bounds.radius;
    const frameKey = `${state.mode}:${state.modelKey}:${state.archetype}:${state.seed}:${state.cluster.seed}:${state.cluster.radius}:${byHand ? state.presetId : ''}`;
    if (this.reframe || frameKey !== this.framedKey || this.lastMode !== state.mode) {
      this.reframe = false;
      this.framedKey = frameKey;
      if (view !== undefined) {
        // Within a cave there is no stepping back.
        this.renderer.frameView(view, cave === undefined ? bounds.radius : view.distance * 0.01);
      } else {
        this.renderer.frameStone(
          bounds.radius,
          bounds.height,
          state.mode === 'cluster' ? CLUSTER_CLOSENESS : undefined
        );
      }
      this.renderer.setShadowExtent(Math.max(bounds.radius * 1.6, 4), size);
    } else if (size !== this.framedSize) {
      this.camera.scale(size / this.framedSize);
      this.renderer.setShadowExtent(Math.max(bounds.radius * 1.6, 4), size);
    }
    this.framedSize = size;
  }

  /** Mesh density the device can afford, and less for a draft. */
  private formationDetail(state: ProjectState, draft: boolean): number {
    const { surface } = state;
    const finer = this.toleranceOf(state, draft) === 0 ? 1 : DRESSING_CONFIG.thinning.finer[this.renderer.qualityLevel(surface.quality)];
    return this.meshDetail(surface) * (draft ? FORMATION_CONFIG.mesh.farDetail : finer);
  }

  /** How far a formation's surfaces may move to save triangles. Rock that is mined needs its whole lattice. */
  private toleranceOf({ archetype, mode, mined }: ProjectState, draft: boolean): number {
    const thinned = !draft && mode !== 'single' && isFormationId(archetype) && mined === null && !this.mining.wanted;
    return thinned ? DRESSING_CONFIG.thinning.tolerance : 0;
  }

  private meshDetail({ mesh, quality }: ProjectState['surface']): number {
    return DRESSING_CONFIG.meshes[mesh].detail ?? this.renderer.qualityTier(quality).rockDetail;
  }

  private awaitPieces(keys: readonly string[]): void {
    this.fetching = true;
    void loadPieces(keys)
      .finally(() => {
        this.fetching = false;
      })
      .then(() => this.scheduleRebuild())
      .catch((error: unknown) => {
        this.shell.toast(error instanceof Error ? error.message : 'The detail pieces could not be loaded.', 'error');
        this.state.update('source', (draft) => {
          draft.source = { ...draft.source, kind: 'procedural' };
        });
      });
  }

  private awaitModel(key: string): void {
    void loadModel(key)
      .then(() => this.scheduleRebuild())
      .catch((error: unknown) => {
        this.shell.toast(
          error instanceof Error ? error.message : 'The rock model could not be loaded.',
          'error'
        );
        this.state.update('project', (draft) => {
          draft.modelKey = null;
        });
      });
  }

  private async stageCourse(state: ProjectState, course: CoursePacket): Promise<void> {
    const stones = course.platforms.map(({ platform, geometry }) => {
      const stone = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
        unpackGeometry(geometry),
        this.material
      );
      stone.name = platform.label;
      stone.applyMatrix4(platformMatrix(platform));
      return stone;
    });
    const material = await this.prepareLook(state, stones);
    if (material === null) {
      stones.forEach(({ geometry }) => geometry.dispose());
      return;
    }
    this.renderer.setQuality(this.renderer.qualityTier(state.surface.quality));
    this.applyFloorSurface(state);
    this.adoptMaterial(material, state);
    this.trails = undefined;
    this.renderer.showSingleMode();
    this.renderer.clearStones();
    for (const stone of stones) {
      stone.material = material;
      this.renderer.addStoneMesh(stone, state.surface.style === 'toon' ? this.outline : undefined);
    }
    this.enterWalk(
      state,
      () => ({
        platforms: course.platforms,
        collision: unpackGeometry(course.collision),
        spawn: new THREE.Vector3(...course.spawn)
      }),
      { ground: course.ground, bounds: { radius: WALK_REACH } }
    );
    this.finishStaging(state);
  }

  private enterWalk(
    state: ProjectState,
    courseOn: () => WalkableCourse,
    { ground, bounds }: Pick<PreviewPacket, 'ground'> & { readonly bounds: { readonly radius: number } }
  ): void {
    this.leaveLevels();
    this.leaveWalk();
    this.mining.leave();
    this.shown = null;
    this.sculptor.attach(null, null);
    this.renderer.setTurntable(false);
    this.renderer.stoneGroup.rotation.y = 0;
    const { walk } = state;
    const floor = state.arena.place === 'course' ? levelFloor(this.stageFloor(state)) : this.stageFloor(state);
    this.settleFloor(floor, ground, bounds.radius, true);
    this.layTracks(state);
    // Baking shade for a whole course would outlast the walk.
    if (state.arena.place === 'course' || this.renderer.cave.shown) {
      this.renderer.undress();
    } else {
      this.dress(state, floor, bounds.radius, true);
    }
    this.renderer.setWireframe(state.wireframe);

    const panel = new WalkPanel(this.shell.elements.viewport, {
      steer: (x, z, run) => this.walk?.mode.steer(x, z, run),
      jump: () => this.walk?.mode.jump(),
      watch: () => this.walk?.mode.watch(),
      analyse: () => this.walk?.mode.analyse(),
      restart: () => this.walk?.mode.restart()
    });
    const mode = new WalkMode(
      courseOn(),
      {
        ...WALK_CONFIG.walker,
        gravity: walk.gravity,
        jumpHeight: walk.jumpHeight,
        stepHeight: walk.stepHeight,
        maxSlope: walk.maxSlope
      },
      this.renderer.camera,
      this.renderer.controls,
      (walkState) => panel.show(walkState)
    );
    this.walk = { mode, panel };
    this.renderer.scene.add(mode.group);
    const { floor: snowfield } = this.renderer;
    const footsteps = new Footsteps((x, z) => snowfield.topAt(x, z), {
      tread: (step, first) => {
        if (snowfield.tread(step, true) && first) {
          const { velocity } = mode.walker;
          this.renderer.kickUp(step.x, snowfield.topAt(step.x, step.z), step.z, step.heading, Math.min(1, Math.hypot(velocity.x, velocity.z) / WALK_CONFIG.walker.runSpeed + snowfield.tracks.depth));
        }
      },
      drag: (stretch) => snowfield.drag(stretch)
    });
    this.renderer.onUpdate((elapsed) => {
      mode.update(elapsed);
      mode.sinkBy(footsteps.follow(mode.walker, elapsed) ? snowfield.give : 0);
    });
    this.renderer.setFollower(mode.keepInSight);
    this.figure.show(this.renderer.stoneGroup, undefined);
    this.renderer.setShadowExtent(9);
    this.stageRadius = WALK_REACH / 4;
  }

  private leaveWalk(): void {
    if (this.walk === null) {
      return;
    }
    this.renderer.onUpdate(null);
    this.renderer.setFollower(null);
    this.walk.mode.dispose();
    this.walk.panel.dispose();
    this.walk = null;
  }

  private changeControl(control: Control, value: ControlValue, commit: boolean): void {
    this.shapingFormation = control.reason === 'formation' && !commit;
    if (control.id === 'source.scope') {
      // Something to edit, until a rock is picked by hand.
      this.chosenRock ??= this.placesOnStage()[0]?.place ?? null;
    }
    this.state.update(control.reason, (draft) => writeControl(draft, control, value), {
      coalesce: !commit
    });
  }

  /** Say what cannot be mined. */
  private tellFile(): void {
    if (this.state.state.splats.file !== null) {
      this.shell.toast('A file of splats has no inside to mine. The rock of the project stands in for it here.');
    }
  }

  /** Why the rock on stage cannot be mined, for people to read; undefined where it can. */
  private miningObstacle(): string | undefined {
    const { archetype, modelKey, mode, source } = this.state.state;
    const formation = modelKey === null && isFormationId(archetype);
    const scanned = source.kind === 'pieces';
    // Neither a field nor a walking course says anything about the rock that takes its place.
    const rocks = mode === 'field' || mode === 'walk' ? [] : rocksOf(this.stonesOnStage());
    const obstacle = formation && scanned && rocks.length === 0 ? 'scanned' : mineObstacle(rocks, { formation, scanned });
    return obstacle && MINING_CONFIG.obstacles[obstacle];
  }

  /** Mine what stands on stage. A field or a walk gives way to its stone, and part of a formation to the whole. */
  private enterMine(): void {
    if (this.mining.wanted) {
      return;
    }
    const obstacle = this.miningObstacle();
    if (obstacle !== undefined) {
      this.shell.toast(obstacle);
      return;
    }
    this.leaveLevels();
    this.tellFile();
    this.carving.leave();
    this.mining.enter();
    this.splats.follow();
    const { mode, sculpt, archetype, modelKey } = this.state.state;
    const stage = modelKey === null && isFormationId(archetype) ? 'cluster' : 'single';
    if (sculpt.active) {
      this.state.adjust('sculpt', (draft) => {
        draft.sculpt.active = false;
      });
    }
    if (mode === 'field' || mode === 'walk' || (mode === 'single' && stage === 'cluster')) {
      this.state.update('mode', (draft) => {
        draft.mode = stage;
      });
    } else if (this.state.state.mined !== null) {
      this.scheduleRebuild();
    } else if (this.shown !== null && this.shown.packet.draft === false && !sculpt.active) {
      // A thinned formation is built again with its whole lattice.
      if (this.shown.key === this.sceneKey(this.state.state, false)) {
        this.mining.resume();
      } else {
        this.scheduleRebuild();
      }
    }
    this.syncChrome(this.state.state, false);
    this.showRocks();
  }

  /** Edit the rock on stage: a formation is carved, a single rock is sculpted. */
  private editRock(): void {
    if (this.carving.active) {
      this.carving.leave();
    } else if (canCarve(this.state.state) && !this.mining.wanted) {
      this.leaveLevels();
      this.shell.openPanel(null);
      this.carving.enter();
    } else {
      this.toggleSculpt();
    }
  }

  private toggleSculpt(): void {
    this.sculptor.settle();
    this.mining.leave();
    if (this.state.state.mode !== 'single') {
      this.state.update('mode', (draft) => {
        draft.mode = 'single';
      });
    }
    this.leaveLevels();
    this.shell.openPanel(null);
    this.state.adjust('sculpt', (draft) => {
      draft.sculpt.active = !draft.sculpt.active;
    });
  }

  private *texturesInUse(): Generator<THREE.Texture> {
    yield* this.texturesFor(this.state.state);
    if (this.renderer.scene.environment !== null) {
      yield this.renderer.scene.environment;
    }
  }

  private *texturesFor(state: ProjectState): Generator<THREE.Texture> {
    const { grounds, groundDirectory, surfaces, directory } = ROCK_TEXTURE_CONFIG;
    const maps = [
      surfaceMaps(groundDirectory, grounds[state.floor.key].file),
      surfaceMaps(groundDirectory, grounds[state.floor.apron].file)
    ];
    if (state.stages.some(({ kind, enabled }) => kind === 'texture' && enabled)) {
      maps.push(surfaceMaps(directory, surfaces[state.textureKey].file));
    }
    for (const { color, normal, arm } of maps) {
      yield color;
      yield normal;
      yield arm;
    }
    yield labGrainTexture();
  }

  private scheduleFieldRebuild(state: ProjectState, forceFrame: boolean): void {
    const key = JSON.stringify({
      field: state.field,
      surface: this.materialSignature
    });
    if (!forceFrame && key === this.lastFieldKey && this.lastMode === 'field') {
      this.renderer.setWireframe(state.wireframe);
      return;
    }
    if (this.fieldRebuildTimer !== null) {
      window.clearTimeout(this.fieldRebuildTimer);
    }
    const delay = forceFrame || this.lastMode !== 'field' ? 0 : 180;
    this.fieldRebuildTimer = window.setTimeout(() => {
      this.fieldRebuildTimer = null;
      this.enterField(state, forceFrame);
      this.lastFieldKey = key;
    }, delay);
  }

  private enterField(state: ProjectState, forceFrame: boolean): void {
    const config = fieldWorldConfig(state);
    this.renderer.enterWorldMode(
      config,
      state.field.rollingHeight,
      {
        surfaceTexture: resolveSurfaceTexture(state.stages, state.textureKey, MATERIAL_IMAGES),
        layers: resolveStoneLayers(state.stages, { ...this.appearance(state), floor: undefined })
      }
    );
    this.renderer.setWireframe(state.wireframe);
    const viewRadius = Math.min(28, config.chunkSize * 0.42);
    if (forceFrame || this.lastMode !== 'field') {
      this.renderer.frameArea(0, 0, viewRadius, 0.35);
      this.renderer.setShadowExtent(22);
    }
    this.lastMode = 'field';
  }

  private setArchetype(archetype: StoneFormId): void {
    this.state.update('project', (draft) => {
      draft.archetype = archetype;
      draft.modelKey = null;
      draft.sculptLayer = null;
      if (isFacetedRockId(archetype)) {
        draft.paletteKey = FACETED_ROCK_CONFIG.palette;
        return;
      }
      if (isFormationId(archetype)) {
        const { paletteKey, textureKey } = FORMATION_CONFIG.kinds[archetype];
        draft.paletteKey = paletteKey;
        draft.textureKey = textureKey;
        draft.mode = 'cluster';
        draft.floor.relief = 0;
        startFormation(draft, archetype);
        return;
      }
      if (!isFracturedRockId(archetype)) {
        return;
      }
      const family = fracturedRockFamily(archetype);
      draft.paletteKey = family.paletteKey;
      draft.textureKey = family.textureKey;
      const texture = draft.stages.find((stage) => stage.kind === 'texture');
      if (texture !== undefined) {
        texture.enabled = true;
      }
    });
  }

  private applyPreset(preset: StonePreset): void {
    const hadEdits = this.state.state.sculptLayer !== null;
    this.state.update('project', (draft) => {
      applyPresetToDraft(draft, preset);
      draft.sculpt.active &&= draft.mode === 'single';
    });
    this.shell.toast(
      hadEdits ? `Loaded ${preset.name}. Undo brings your sculpting back.` : `Loaded ${preset.name}.`
    );
  }

  private bindCommands(): void {
    this.shell.onCommand('undo', () => this.state.undo());
    this.shell.onCommand('redo', () => this.state.redo());
    this.shell.onCommand('open-project', () => this.shell.elements.projectInput.click());
    this.shell.onCommand('save-project', () => {
      void this.saveProject();
    });
    this.bindMaterials();
    this.shell.onCommand('save-preset', () => this.savePresetFile());
    this.shell.onCommand('start-over', () => {
      this.state.replaceProject(createStarterProject());
      this.shell.toast('Started over. Undo brings your work back.');
    });
    this.shell.onCommand('export-glb', () => void this.exportCurrentGlb());
    this.shell.onCommand('export-recipe', () => {
      const recipe = recipeFromProject(this.state.state);
      downloadJson(recipe, `${recipe.archetype}-${recipe.seed}.stone.json`);
      this.shell.toast('Recipe exported. The library rebuilds this rock from it.');
    });
    this.shell.onCommand('export-splats', () => void this.splats.openExport());
    this.shell.onCommand(WALK_IN_SNOW, () =>
      this.state.update('mode', (draft) => {
        draft.mode = 'walk';
        draft.arena.place = 'scene';
      })
    );
    this.shell.onCommand(SPLAT_COMMANDS.again, () => this.splats.again());
    this.shell.onCommand(SPLAT_COMMANDS.compare, () => this.splats.compare(true));
    this.shell.onCommand(SPLAT_COMMANDS.open, () => this.splats.pickFile());
    this.shell.onCommand(SPLAT_COMMANDS.remove, () =>
      this.state.update('splats', (draft) => {
        draft.splats.file = null;
      })
    );
    this.shell.onCommand('levels-show', () => this.toggleLevels());
    this.shell.onCommand('levels-add', () =>
      this.state.update('surface', (draft) => {
        draft.levels = withAddedLevel(draft.levels);
      })
    );
    this.shell.onCommand('levels-remove', () =>
      this.state.update('surface', (draft) => {
        draft.levels.pop();
      })
    );
    for (const count of LIBRARY_CONFIG.fitTriangles) {
      this.shell.onCommand(fitCommand(count), () => void this.fitTriangles(count));
    }
    this.shell.onCommand('share-link', () => void this.shareLink());
    this.shell.onCommand('snapshot', () => {
      this.sculptor.hideRing();
      const { snapshotLongEdge } = INTERFACE_CONFIG.limits;
      exportPngDataUrl(this.renderer.snapshotPng(snapshotLongEdge), 'stone-lab.png');
      this.shell.toast('Picture saved.');
    });
    this.shell.onCommand('sculpt', () => this.editRock());
    this.shell.onCommand('performance', () => this.performanceScreen.toggle());
    this.shell.onCommand('help', () => this.shell.showDialog('help'));
    this.shell.onCommand('credits', () => this.shell.showDialog('credits'));
    this.shell.onCommand('reroll', () => this.reroll());
    this.shell.onCommand('compare', () => this.toggleCompare());
    this.shell.onCommand('compare-end', () => this.endCompare());
    this.shell.onPick('side', (side) => {
      if (side !== this.compared?.side) {
        this.swapCompared();
      }
    });
    this.shell.onPick('source', (kind) => {
      if (kind === this.state.state.source.kind) {
        return;
      }
      this.state.update('stone', (draft) => {
        draft.source.kind = kind as SourceKind;
      });
      this.shell.toast(
        kind === 'pieces'
          ? 'Rocks are built from detail pieces. Choose them under Shape.'
          : 'Rocks are fully procedural.'
      );
    });
    this.shell.onPick('mode', (mode) => {
      if (mode === 'mine') {
        this.enterMine();
        return;
      }
      this.mining.leave();
      this.state.update('mode', (draft) => {
        if (mode === 'walk' && draft.mode === 'cluster') {
          draft.arena.place = 'scene';
        }
        draft.mode = mode as LabMode;
      });
    });
    this.bindCamera();
  }

  private bindMaterials(): void {
    const { add, copy, open, save, restore, remove } = MATERIAL_COMMANDS;
    const change = (mutate: (draft: ProjectState) => void): void => {
      try {
        this.state.update('stages', mutate);
        followShelf();
        this.inspector.render();
      } catch (error) {
        this.shell.toast(error instanceof Error ? error.message : 'The material could not be changed.', 'error');
      }
    };
    this.shell.onCommand(add, () => change((draft) => copyMaterial(draft, 'My material')));
    this.shell.onCommand(copy, () => change((draft) => copyMaterial(draft)));
    this.shell.onCommand(restore, () => change(restoreMaterial));
    this.shell.onCommand(remove, () => {
      change(deleteMaterial);
      this.shell.toast('Material deleted. Undo brings it back.');
    });
    this.shell.onCommand(save, () => void this.saveMaterial());
    this.shell.onCommand(open, () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.addEventListener('change', () => {
        const [file] = input.files ?? [];
        if (file !== undefined) {
          void this.openMaterialFile(file, change);
        }
      });
      input.click();
    });
    const inUse = this.state.state.materials.flatMap(imagesOf);
    void MATERIAL_IMAGES.sweep(new Set(inUse)).catch(() => undefined);
  }

  private async saveMaterial(): Promise<void> {
    const own = this.state.state.material?.own;
    if (own !== undefined) {
      const name = own.label.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-') || own.key;
      downloadJson(materialToJson(own, await MATERIAL_IMAGES.embed(imagesOf(own))), `${name}.material.json`);
      this.shell.toast('Material exported, with its images.');
    }
  }

  private async openMaterialFile(file: File, change: (mutate: (draft: ProjectState) => void) => void): Promise<void> {
    try {
      const { material, images } = materialFromJson(await this.withImages(JSON.parse(await readFileAsText(file))));
      change((draft) => addMaterial(draft, material));
      const missing = imagesOf(material).filter((name) => !Object.hasOwn(images, name));
      this.shell.toast(missing.length === 0 ? `Added ${material.label}.` : `Added ${material.label}. ${missing.length} of its images are not in the file.`);
    } catch (error) {
      console.error(error);
      this.shell.toast(error instanceof TypeError ? error.message : `${file.name} is not a material file.`, 'error');
    }
  }

  /** Take in the images embedded in a file, and call them by the names they have here. */
  private async withImages(raw: unknown): Promise<unknown> {
    const { images, ...rest } = raw as { readonly images?: Record<string, string> };
    if (images === undefined) {
      return raw;
    }
    const names = await MATERIAL_IMAGES.accept(images);
    // What is on stage may have been made without them.
    this.materialSignature = '';
    this.missingImages = '';
    let text = JSON.stringify(rest);
    for (const [from, to] of names) {
      text = text.replaceAll(JSON.stringify(from), JSON.stringify(to));
    }
    return { ...(JSON.parse(text) as object), images: Object.fromEntries([...names.values()].map((name) => [name, ''])) };
  }

  /** Put pictures on a part of the material, each as the map that its name tells. */
  private async takeImages(part: TexturedPart, files: readonly File[]): Promise<void> {
    this.shell.setBusy(true);
    try {
      const added: Partial<Record<TextureMap, string>> = {};
      let flip: boolean | undefined;
      for (const file of files) {
        const { map, flipNormal } = guessMap(file.name);
        added[map] = await MATERIAL_IMAGES.add(file);
        flip = map === 'normal' ? flipNormal : flip;
      }
      this.materialSignature = '';
      this.missingImages = '';
      this.state.update('stages', (draft) =>
        editTextures(draft, part, (worn) => ({ ...worn, maps: { ...worn.maps, ...added }, flipNormal: flip ?? worn.flipNormal }))
      );
      followShelf();
      this.scheduleRebuild();
    } catch (error) {
      this.shell.toast(error instanceof Error ? error.message : 'The pictures could not be used.', 'error');
    } finally {
      this.shell.setBusy(this.builder.busy);
    }
  }

  private async saveProject(): Promise<void> {
    const { state } = this.state;
    const images = await MATERIAL_IMAGES.embed(state.materials.flatMap(imagesOf));
    downloadJson(Object.keys(images).length === 0 ? state : { ...state, images }, 'procedural-stone-lab.json');
    this.shell.toast('Project saved.');
  }

  private bindCamera(): void {
    this.shell.onCommand('camera', () => this.shell.showMenu('camera-menu'));
    this.shell.onCommand('frame', () => this.rebuildPreview(this.state.state, true));
    this.shell.onCommand('turntable', () =>
      this.state.adjust('viewport', (draft) => {
        draft.turntable = !draft.turntable;
      })
    );
    this.shell.onCommand('bookmark', () => {
      const view = this.camera.view();
      this.state.adjust('viewport', (draft) => {
        draft.views.push(view);
      });
    });
    this.shell.onPick('view', (side) => this.camera.look(side));
    this.shell.onPick('bookmark', (value) => {
      const index = Number(value);
      if (value.startsWith('-')) {
        this.state.adjust('viewport', (draft) => {
          draft.views.splice(-index - 1, 1);
        });
      } else {
        this.camera.fly(this.state.state.views[index]);
      }
    });
  }

  private toggleCompare(): void {
    if (this.compared !== null) {
      this.endCompare();
      return;
    }
    this.compared = { slot: this.state.park(), side: 'b' };
    this.shell.setCompare('b');
    this.shell.toast('A is kept as it is. Change B, then switch between them.');
  }

  private swapCompared(): void {
    if (this.compared === null) {
      return;
    }
    const { slot, side } = this.compared;
    // Both versions are judged from the same spot.
    const view = this.camera.view();
    this.compared = {
      slot: this.state.exchange(slot),
      side: side === 'a' ? 'b' : 'a'
    };
    this.shell.setCompare(this.compared.side);
    this.keptView = view;
  }

  private endCompare(): void {
    if (this.compared !== null) {
      this.shell.toast(`Kept version ${this.compared.side.toUpperCase()}.`);
      this.compared = null;
      this.shell.setCompare(null);
    }
  }

  private async shareLink(): Promise<void> {
    try {
      const url = await createShareLink(window.location.href, this.state.state, this.camera.view());
      if (window.matchMedia('(pointer: coarse)').matches && navigator.share !== undefined) {
        await navigator.share({ title: LAB_CONFIG.app.name, url });
      } else {
        await navigator.clipboard.writeText(url);
        this.shell.toast(
          imagesOf(this.state.state.material?.own ?? {}).length === 0
            ? this.state.state.splats.file === null
              ? 'Link copied. It opens this exact stone and view.'
              : 'Link copied. The file of splats stays here; whoever opens the link is told that it is missing.'
            : 'Link copied. Your images stay here, so it opens without them. A saved project takes them along.'
        );
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        this.shell.toast(error instanceof Error ? error.message : 'Could not make a link.', 'error');
      }
    }
  }

  private bindFiles(): void {
    const { viewport } = this.shell.elements;
    viewport.addEventListener('dragover', (event) => event.preventDefault());
    viewport.addEventListener('drop', (event) => {
      event.preventDefault();
      const [file] = event.dataTransfer?.files ?? [];
      if (file !== undefined && SplatSession.takes(file)) {
        void this.splats.openFile(file);
      } else if (file !== undefined && file.name.toLowerCase().endsWith('.json')) {
        void this.openProjectFile(file);
      }
    });
    this.shell.elements.projectInput.addEventListener('change', () => {
      const file = this.shell.elements.projectInput.files?.[0];
      this.shell.elements.projectInput.value = '';
      if (file !== undefined) {
        void this.openProjectFile(file);
      }
    });
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (event) => {
      if (isTextEditingTarget(event.target)) {
        return;
      }
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          this.state.redo();
        } else {
          this.state.undo();
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'escape' && this.performanceScreen.isOpen) {
        this.performanceScreen.toggle(false);
        return;
      }
      if (key === 'escape' && this.pickedRock() !== null) {
        this.pickRock(null);
        return;
      }
      if (key === 'p') {
        this.performanceScreen.toggle();
        return;
      }
      if (key === '?') {
        this.shell.showDialog('help');
        return;
      }
      if (key === '/') {
        event.preventDefault();
        this.inspector.focusSearch();
        return;
      }
      if (this.mining.wanted && !meta && this.mining.key(event)) {
        event.preventDefault();
        return;
      }
      if (this.state.state.mode !== 'walk' && !meta) {
        this.runShortcut(key);
      }
    });
  }

  private runShortcut(key: string): void {
    switch (key) {
      case 'e':
        this.toggleSculpt();
        break;
      case 'r':
        this.reroll();
        break;
      case 'f':
        this.rebuildPreview(this.state.state, true);
        break;
      case 'x':
        this.swapCompared();
        break;
      case 'w':
        this.state.adjust('viewport', (draft) => {
          draft.wireframe = !draft.wireframe;
        });
        break;
      case '[':
      case ']':
        this.resizeBrush(key === ']' ? 1 : -1);
        break;
    }
  }

  private resizeBrush(direction: 1 | -1): void {
    const { radius } = this.state.state.brush;
    this.setReach(radius + direction * Math.max(LAB_CONFIG.sculpt.radius.step, radius * BRUSH_STEP));
  }

  private setReach(reach: number): void {
    const [size] = BRUSH_CONTROLS;
    this.state.adjust('viewport', (draft) => size.write(draft, snapToRange(reach, size.range)));
  }

  private reroll(): void {
    this.state.update('stone', (draft) => {
      if (draft.mode === 'cluster' && !isFormationId(draft.archetype)) {
        draft.cluster.seed = (draft.cluster.seed + 1 + Math.floor(Math.random() * 97)) % 1000000;
      } else if (draft.mode === 'field') {
        draft.field.seed = (draft.field.seed + 1 + Math.floor(Math.random() * 997)) % 1000000;
      } else {
        draft.seed = (draft.seed + 1 + Math.floor(Math.random() * 97)) % 1000000;
      }
    });
  }

  private async openProjectFile(file: File): Promise<void> {
    try {
      const raw = await this.withImages(JSON.parse(await readFileAsText(file)));
      this.state.replaceProject(raw);
      this.shell.toast(`Opened ${file.name}.`);
    } catch (error) {
      console.error(error);
      this.shell.toast(`${file.name} is not a project or preset file.`, 'error');
    }
  }

  private savePresetFile(): void {
    const state = this.state.state;
    downloadJson(
      {
        format: 'psl-preset',
        version: 1,
        id: `custom-${state.archetype}-${state.seed}`,
        name: `${stoneFormLabel(state.archetype)} ${state.seed}`,
        description: 'User stone preset.',
        tags: [state.archetype, state.paletteKey],
        archetype: state.archetype,
        paletteKey: state.paletteKey,
        seed: state.seed,
        valueScale: state.valueScale,
        textureKey: state.textureKey,
        stages: Object.fromEntries(
          state.stages.map((stage) => [stage.kind, { enabled: stage.enabled, params: stage.params }])
        ),
        quality: state.quality,
        scale: state.scale,
        formationPair: state.formationPair
      },
      `${state.archetype}-${state.seed}.pslpreset.json`
    );
    this.shell.toast('Preset saved.');
  }

  /** Lines about what stands on stage: its extent, and the triangles of its levels. */
  private tellFacts(state: ProjectState, { bounds }: PreviewPacket): void {
    const { radius, height } = bounds;
    this.inspector.setFact(SCENE_FACT, `${(radius * 2).toFixed(1)} m wide, ${height.toFixed(1)} m high`);
    const built = this.levels.ready(state);
    // The density on screen never changes the exported stones.
    const asExported = built !== null || (this.meshDetail(state.surface) === 1 && this.toleranceOf(state, false) === 0);
    state.levels.forEach(({ reach }, index) => {
      const level = built?.levels[index];
      const count = level?.triangles ?? (index === 0 ? trianglesOf(this.stonesOnStage()) : undefined);
      const from = index === 0 ? '' : `, from ${Math.round(reach * Math.max(radius, height))} m`;
      this.inspector.setFact(
        levelFact(index),
        count === undefined ? `not built yet${from}` : `${count.toLocaleString('en')} triangles${asExported || index > 0 ? '' : ' on this screen'}${from}`
      );
    });
  }

  /** Bring the level preview and the facts in step with a scene that has just been staged. */
  private followLevels(state: ProjectState, scene: PreviewPacket): void {
    this.tellFacts(state, scene);
    if (state.mode === 'walk' || this.levelChoice === null || scene.draft) {
      return;
    }
    this.levelBar.open(state.levels.length, this.levelChoice);
    const present = this.levels.ready(state);
    if (present !== null) {
      this.showLevels(present);
      return;
    }
    this.levelBar.tell('Building the levels…');
    void this.levels
      .build(state)
      .then((built) => {
        if (this.levelChoice !== null && this.levels.ready(this.state.state) !== null) {
          this.showLevels(built);
          this.tellFacts(state, scene);
        }
      })
      .catch((error: unknown) => {
        if (error instanceof LevelsSuperseded) {
          return;
        }
        console.error(error);
        this.leaveLevels();
        this.shell.toast('The levels could not be built.', 'error');
      });
  }

  private showLevels(built: BuiltLevels): void {
    if (this.levelChoice !== null) {
      this.levelView.open(built, this.material, this.levelChoice);
      this.renderer.wake();
    }
  }

  private tellLevel({ triangles, vertices, bytes, distance }: ShownLevel): void {
    this.levelBar.tell(`${countText(triangles)} triangles, ${countText(vertices)} vertices, ${sizeText(bytes)} on the graphics card. Seen from ${Math.round(distance)} m`);
  }

  private toggleLevels(): void {
    if (this.levelChoice !== null) {
      this.leaveLevels();
    } else if (this.shown !== null) {
      this.levelChoice = 0;
      this.shell.setPressed('levels-show', true);
      this.followLevels(this.state.state, this.shown.packet);
    }
  }

  private leaveLevels(): void {
    this.levelChoice = null;
    this.levelView.close();
    this.levelBar.close();
    this.shell.setPressed('levels-show', false);
    this.renderer.wake();
  }

  /** Change the densities of all levels alike until the nearest has about this many triangles. */
  private async fitTriangles(target: number): Promise<void> {
    const { state } = this.state;
    const { detail: range } = LAB_CONFIG.levels;
    const present = state.levels[0].detail;
    let detail = present;
    this.shell.setBusy(true);
    try {
      for (let attempt = 0; attempt < FIT_ATTEMPTS; attempt += 1) {
        const { levels } = await this.trials.build({ ...state, levels: [{ detail, reach: 0 }] });
        const ratio = Math.sqrt(target / levels[0].triangles);
        if (Math.abs(ratio - 1) < FIT_TOLERANCE) {
          break;
        }
        detail = snapToRange(detail * ratio, range);
      }
      this.state.update('formation', (draft) => {
        draft.levels = draft.levels.map((level) => ({
          ...level,
          detail: snapToRange((level.detail * detail) / present, range)
        }));
      });
      this.trials.clear();
    } catch (error) {
      // A newer fit has taken over.
      if (error instanceof LevelsSuperseded) {
        return;
      }
      console.error(error);
      this.shell.toast('The mesh could not be fitted.', 'error');
    } finally {
      this.shell.setBusy(this.builder.busy);
    }
  }

  private async openExport(state: ProjectState): Promise<void> {
    this.exportDialog.open(state.levels.length);
    try {
      const { levels } = await this.levels.build(state);
      this.exportDialog.show(
        levels.map(({ triangles }, index) => ({
          label: `Level ${index + 1}`,
          triangles,
          spare: index > 0 && triangles >= levels[index - 1].triangles
        })),
        this.renderer.cave.shown
      );
    } catch (error) {
      this.exportDialog.close();
      if (error instanceof LevelsSuperseded) {
        this.shell.toast('The scene changed while it was being prepared. Export it again.', 'error');
        return;
      }
      console.error(error);
      this.shell.toast('The levels could not be built.', 'error');
    }
  }

  /** Work out how large the chosen model gets, once the choice has settled. */
  private measureSoon(choice: ExportChoice): void {
    window.clearTimeout(this.measuring);
    this.exportDialog.measure(null);
    this.measuring = window.setTimeout(() => {
      const wanted = this.modelFor(choice);
      wanted.then(
        ({ sizes, distances }) => {
          if (this.model?.made === wanted && this.exportDialog.isOpen) {
            this.exportDialog.measure(sizes, distances);
          }
        },
        (error: unknown) => {
          // Of a model that is no longer asked for, nothing needs to be said.
          if (this.model?.made !== wanted) {
            return;
          }
          this.model = null;
          if (error instanceof LevelsSuperseded) {
            return;
          }
          console.error(error);
          this.shell.toast(error instanceof Error ? error.message : 'The model could not be measured.', 'error');
        }
      );
    }, EXPORT_CONFIG.settle);
  }

  /** The model of a choice; what was measured is what gets saved. */
  private modelFor(choice: ExportChoice): Promise<Model> {
    const { state } = this.state;
    const key = modelKeyOf(state, choice);
    if (this.model?.key !== key) {
      const { cave, floor } = this.renderer;
      const made = choice.pack ? buildPack(state, choice, this.exportName(state)) : this.levels.build(state).then(({ levels, size }) => {
        // Ground, trees and trails are taken from the stage, which must still hold the same scene.
        if (modelKeyOf(this.state.state, choice) !== key) {
          throw new LevelsSuperseded();
        }
        return buildModel(
          {
            levels, size, name: this.exportName(state), radius: this.shown?.packet.bounds.radius ?? 1, maxSlope: state.walk.maxSlope,
            cave: cave.shown ? cave : undefined, ground: (reach) => floor.exportMesh(reach),
            snowy: (resolveSnow(state.stages)?.amount ?? 0) > 0,
            trees: () => treeNodes(this.renderer.plants, this.exportName(state)), ...this.exportSkin(state)
          },
          choice
        );
      });
      this.model = { key, made };
    }
    return this.model.made;
  }

  private async exportChosen(choice: ExportChoice): Promise<void> {
    const { state } = this.state;
    window.clearTimeout(this.measuring);
    this.exportDialog.setWorking(true);
    const wanted = this.modelFor(choice);
    try {
      const { files } = await wanted;
      if (files.length === 1) {
        downloadBlob(new Blob([files[0].data], { type: GLB_TYPE }), files[0].name);
      } else {
        const name = this.exportName(state);
        const recipe = new TextEncoder().encode(serializeRockRecipe(recipeFromProject(state)));
        const zip = zipFiles([...files, { name: `${name}.stone.json`, data: recipe }]);
        downloadBlob(new Blob([zip], { type: 'application/zip' }), `${name}-levels.zip`);
      }
      this.exportDialog.close();
      this.shell.toast(choice.pack ? 'Rock pack exported.' : 'Model exported. Growth shading is baked as vertex colour.');
    } catch (error) {
      if (error instanceof LevelsSuperseded) {
        this.shell.toast('The scene changed before the model was ready. Export it again.', 'error');
      } else {
        console.error(error);
        this.shell.toast(error instanceof Error ? error.message : 'GLB export failed.', 'error');
      }
    } finally {
      if (this.model?.made === wanted) {
        this.model = null;
      }
      this.exportDialog.setWorking(false);
    }
  }

  private exportName(state: ProjectState): string {
    const preset = STONE_PRESETS.find(({ id }) => id === state.presetId);
    return preset?.archetype === state.archetype ? preset.id : state.archetype;
  }

  private exportSkin(state: ProjectState) {
    return {
      places: this.trails,
      own: MATERIAL_IMAGES.exportOf(state.material),
      surface: resolveSurfaceTexture(state.stages, state.textureKey, MATERIAL_IMAGES)
    };
  }

  /** The scene as one GLB with all its levels and a mesh to collide with. */
  private async meshFiles(): Promise<ExportFile[]> {
    const { state } = this.state;
    const { levels } = await this.levels.build(state);
    if (this.renderer.cave.shown) {
      return exportCave(levels, this.renderer.cave, { name: this.exportName(state), layout: 'together', collision: 'mesh', lit: true });
    }
    return exportLevels(levels, { name: this.exportName(state), layout: 'together', collision: 'mesh', joined: true, ...this.exportSkin(state) });
  }

  private async exportCurrentGlb(): Promise<void> {
    const { state } = this.state;
    const { mode, stages, textureKey } = state;
    if (mode === 'single' || mode === 'cluster') {
      await this.openExport(state);
      return;
    }
    try {
      const meshes = this.renderer.collectExportMeshes();
      const filename = `stone-lab-${mode}.glb`;
      const surface = resolveSurfaceTexture(stages, textureKey, MATERIAL_IMAGES);
      const own = mode === 'field' ? undefined : MATERIAL_IMAGES.exportOf(state.material);
      if (surface === undefined && own === undefined) {
        await exportGlb(meshes, filename);
      } else {
        const textured = createTexturedExport(meshes, surface, own);
        try {
          await exportGlb(textured.meshes, filename);
        } finally {
          textured.dispose();
        }
      }
      this.shell.toast('GLB exported. Growth shading is baked as vertex colour.');
    } catch (error) {
      this.shell.toast(error instanceof Error ? error.message : 'GLB export failed.', 'error');
    }
  }
}
