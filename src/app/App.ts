import type { StateChangeReason } from './AppState';
import { AppState } from './AppState';
import type { StoneStageKind } from '../stones/StoneStages';
import {
  buildClusterPreview,
  buildSinglePreview,
  fieldWorldConfig,
  formationRequest,
  settingsFromProject,
  type StonePreviewResult
} from '../stones/StonePreview';
import {
  createStoneMaterial,
  labGrainTexture,
  stoneMaterialSignature,
  type StoneAppearance
} from '../stones/StoneMaterial';
import { loadFormation, readyFormation, type FormationRequest } from '../stones/FormationLoader';
import { isModelReady, loadModel } from '../stones/ImportedModels';
import { torSheeting } from '../world/stones/formation/TorLayout';
import { buildStoneGeometry } from '../stones/StonePipeline';
import { generateStoneFormMesh } from '../stones/StoneGeneration';
import { resolveCarpet, resolveSnow, resolveStoneLayers } from '../stones/StoneLayerSettings';
import { surfaceMaps } from '../stones/SurfaceMaps';
import type { StoneMaterial } from '../world/stones/StoneGrowthShader';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';
import { WALK_CONFIG } from '../config/walkConfig';
import { SculptController, type BrushState } from '../engine/SculptController';
import { WalkMode } from '../engine/WalkMode';
import { Benchmark } from '../performance/Benchmark';
import { PerformanceScreen } from '../performance/PerformanceScreen';
import { WalkPanel } from '../ui/WalkPanel';
import {
  buildCourse,
  buildSceneCollision,
  platformMatrix,
  type BuiltCourse
} from '../walk/CourseBuilder';
import { applyLook, applyPresetToDraft } from './PresetDraft';
import { LOOKS_CONFIG } from '../config/looksConfig';
import { isFacetedRockId, FACETED_ROCK_CONFIG } from '../config/facetedRockConfig';
import { ScaleFigure } from '../engine/ScaleFigure';
import { FORMATION_CONFIG, isFormationId } from '../config/formationConfig';
import { createOutlineMaterial } from '../engine/OutlineMaterial';
import { isPhysicalStyle, type StoneStyle } from '../world/stones/StoneLayerShader';
import { analyseWalkability } from '../walk/Walkability';
import type { StonePreset } from '../stones/presets';
import { LabRenderer } from '../engine/LabRenderer';
import {
  Inspector,
  type InspectorAction,
  type SettingSection,
  type SettingValue
} from '../ui/Inspector';
import { LibraryPanel } from '../ui/LibraryPanel';
import { Shell } from '../ui/Shell';
import { StageStrip } from '../ui/StageStrip';
import { downloadJson, readFileAsText } from '../utils/download';
import { createTexturedExport } from '../export/TexturedStoneExport';
import { exportGlb, exportPngDataUrl } from '../export/exporters';
import type { ClusterSettings, FieldSettings, LabMode, ProjectState } from './ProjectState';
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
  'shade',
  'mound',
  'wear'
]);
const FIELD_RADIUS = 60;
const WALK_REACH = 26;
const CLUSTER_CLOSENESS = 2.3;

export class App {
  private readonly shell: Shell;
  private readonly state: AppState;
  private readonly renderer: LabRenderer;
  private readonly library: LibraryPanel;
  private readonly inspector: Inspector;
  private readonly stages: StageStrip;
  private readonly sculptor: SculptController;
  private readonly performanceScreen: PerformanceScreen;
  private walk: { readonly mode: WalkMode; readonly panel: WalkPanel } | null = null;
  private readonly outline = createOutlineMaterial();
  private readonly figure = new ScaleFigure();
  /** A formation slider is being dragged, so a coarse mesh is enough. */
  private shapingFormation = false;
  private stageRadius = 1;
  private floorShape = '';
  private material: StoneMaterial;
  private materialSignature: string;
  private rebuildFrame = 0;
  private fieldRebuildTimer: number | null = null;
  private panelFrame = 0;
  private pendingPanel: ProjectState | null = null;
  private pendingInspector = false;
  private pendingLibrary = false;
  private pendingStages = false;
  private framedKey = '';
  private lastMode: LabMode | null = null;
  private lastFieldKey = '';

  public constructor(root: HTMLElement) {
    this.shell = new Shell(root);
    this.state = new AppState();
    this.renderer = new LabRenderer(this.shell.elements.viewport);
    this.renderer.onStats((stats) => this.shell.setPerformanceStats(stats));

    const appearance = this.appearance(this.state.state);
    this.materialSignature = stoneMaterialSignature(appearance);
    this.material = createStoneMaterial(appearance);
    this.sculptor = new SculptController(
      this.renderer.canvas,
      this.renderer.camera,
      this.renderer.controls,
      this.renderer.scene,
      (layer) =>
        this.state.update('sculpt', (draft) => {
          draft.sculptLayer = layer;
        })
    );
    this.performanceScreen = new PerformanceScreen(root, {
      renderer: this.renderer,
      textures: () => this.texturesInUse(),
      benchmark: (onProgress) => {
        const { state } = this.state;
        return new Benchmark({
          renderer: this.renderer.renderer,
          scene: this.renderer.scene,
          settings: settingsFromProject(state),
          appearance: this.appearance(state)
        }).run(onProgress);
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
      onPreset: (preset) => this.applyPreset(preset),
      onLoadPresetFile: () => this.shell.elements.presetInput.click(),
      onSavePresetFile: () => this.savePresetFile()
    });

    this.inspector = new Inspector(this.shell.elements.inspector, {
      onStoneNumber: (key, value, commit) => {
        this.state.update('stone', (draft) => {
          draft[key] = value;
        }, { coalesce: !commit });
      },
      onQuality: (value) => {
        this.state.update('stone', (draft) => {
          draft.quality = value;
        });
      },
      onFormationPair: (value) => {
        this.state.update('stone', (draft) => {
          draft.formationPair = value;
        });
      },
      onPalette: (key) => {
        this.state.update('stone', (draft) => {
          draft.paletteKey = key;
        });
      },
      onTexture: (key) => {
        this.state.update('stages', (draft) => {
          draft.textureKey = key;
        });
      },
      onStageParam: (kind, key, value, commit) => {
        this.state.update('stages', (draft) => {
          const stage = draft.stages.find((entry) => entry.kind === kind);
          if (stage !== undefined) {
            stage.params[key] = value;
          }
        }, { coalesce: !commit });
      },
      onClusterNumber: (key, value, commit) => {
        this.state.update('cluster', (draft) => {
          if (Object.prototype.hasOwnProperty.call(draft.cluster, key)) {
            draft.cluster[key as keyof ClusterSettings] = value;
          }
        }, { coalesce: !commit });
      },
      onFieldNumber: (key, value, commit) => {
        this.state.update('field', (draft) => {
          if (Object.prototype.hasOwnProperty.call(draft.field, key)) {
            draft.field[key as keyof FieldSettings] = value;
          }
        }, { coalesce: !commit });
      },
      onEnvironment: (value) => {
        this.state.update('viewport', (draft) => {
          draft.environment = value;
        });
      },
      onSetting: (section, key, value, commit) => this.applySetting(section, key, value, commit),
      onAction: (action) => this.runInspectorAction(action)
    });

    this.stages = new StageStrip(this.shell.elements.layers, {
      onSelect: (kind) => this.state.selectStage(kind),
      onToggle: (kind) => this.toggleStage(kind)
    });

    this.state.subscribe((project, reason) => this.handleStateChange(project, reason));
    this.bindCommands();
    this.bindFiles();
    this.bindKeyboard();
    this.library.render(this.state.state);
    this.inspector.render(this.state.state);
    this.stages.render(this.state.state);
    this.syncChrome(this.state.state, true);
    this.rebuildPreview(this.state.state, true);
  }

  private handleStateChange(project: ProjectState, reason: StateChangeReason): void {
    const inspect =
      reason === 'project' ||
      reason === 'selection' ||
      reason === 'mode' ||
      reason === 'sculpt' ||
      reason === 'viewport';
    const library = reason === 'project' || reason === 'stone' || reason === 'mode';
    const strip = reason !== 'viewport';
    this.schedulePanels(project, { inspector: inspect, library, stages: strip });
    this.syncChrome(project, reason === 'mode' || reason === 'project');

    if (reason === 'light' || (reason === 'viewport' && project.mode === this.lastMode)) {
      this.applyLighting(project);
      this.renderer.setTurntable(project.turntable);
      this.renderer.setWireframe(project.wireframe);
      this.sculptor.setBrush(this.brushState(project));
      return;
    }

    if (reason === 'floor' && !this.floorShapeChanged(project)) {
      this.applyFloorSurface(project);
      return;
    }
    this.scheduleRebuild();
  }

  private floorShapeChanged({ floor }: ProjectState): boolean {
    const shape = JSON.stringify(
      Object.entries(floor).filter(([key]) => FLOOR_SHAPE_KEYS.has(key))
    );
    const changed = shape !== this.floorShape;
    this.floorShape = shape;
    return changed;
  }

  private schedulePanels(
    state: ProjectState,
    panels: { inspector?: boolean; library?: boolean; stages?: boolean }
  ): void {
    this.pendingPanel = state;
    this.pendingInspector ||= panels.inspector === true;
    this.pendingLibrary ||= panels.library === true;
    this.pendingStages ||= panels.stages === true;
    if (this.panelFrame !== 0) {
      return;
    }
    this.panelFrame = window.requestAnimationFrame(() => {
      this.panelFrame = 0;
      const next = this.pendingPanel;
      const inspector = this.pendingInspector;
      const library = this.pendingLibrary;
      const stages = this.pendingStages;
      this.pendingPanel = null;
      this.pendingInspector = false;
      this.pendingLibrary = false;
      this.pendingStages = false;
      if (next === null) {
        return;
      }
      if (inspector) {
        this.inspector.render(next);
      }
      if (library) {
        this.library.render(next);
      }
      if (stages) {
        this.stages.render(next);
      }
    });
  }

  private syncChrome(state: ProjectState, refreshLabel: boolean): void {
    this.shell.setMode(state.mode);
    this.shell.setPressed('sculpt', state.sculpt.active && state.mode === 'single');
    this.shell.setPressed('turntable', state.turntable);
    this.shell.setPressed('wireframe', state.wireframe);
    const name =
      state.modelKey === null
        ? stoneFormLabel(state.archetype)
        : ROCK_TEXTURE_CONFIG.models[state.modelKey].label;
    if (refreshLabel) {
      const label =
        state.mode === 'single'
          ? name
          : state.mode === 'cluster'
            ? isFormationId(state.archetype)
              ? name
              : 'Cluster'
            : state.mode === 'walk'
              ? 'Walking test'
              : 'Stone field';
      this.shell.setObjectLabel(label);
    }
    this.shell.setStatus(
      state.mode === 'single'
        ? `${name}${state.modelKey === null ? ` · seed ${state.seed}` : ''}`
        : state.mode === 'cluster'
          ? isFormationId(state.archetype)
            ? `${name} · seed ${state.seed}`
            : `Cluster · ${Math.round(state.cluster.budget)} stones`
          : state.mode === 'walk'
            ? `Walk · ${name}`
            : `Field · seed ${Math.trunc(state.field.seed)}`
    );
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
    const hasCarvedCracks =
      state.mode !== 'field' && state.modelKey === null && isFacetedRockId(state.archetype);
    return {
      stages: hasCarvedCracks
        ? state.stages.filter(({ kind }) => kind !== 'fissures')
        : state.stages,
      textureKey: state.textureKey,
      style: state.surface.style,
      bands: LOOKS_CONFIG.toon.bands,
      debugView: state.surface.debugView,
      maxSlope: state.walk.maxSlope,
      sheets:
        state.archetype === 'granite-tor' && state.modelKey === null
          ? torSheeting(state.formation)
          : undefined,
      rich: this.renderer.qualityTier(state.surface.quality).rich,
      floor: this.renderer.floor.stoneUniforms
    };
  }

  private applyLighting(state: ProjectState): void {
    this.renderer.setLighting(state.environment, state.light, state.surface, this.stageRadius);
  }

  private applyFloorSurface(state: ProjectState): void {
    this.renderer.floor.applySurface(state.floor, resolveSnow(state.stages)?.amount ?? 0);
  }

  /** Occlusion, moss fronds and ground cover for what stands on stage. */
  private dress(state: ProjectState, floor: ProjectState['floor'], reach: number): void {
    const { surface, sculpt, mode } = state;
    const sculpting = sculpt.active && mode === 'single';
    const plainStage = surface.debugView !== 'none';
    const bare = sculpting || plainStage;
    this.renderer.dressStage(
      bare ? { ...floor, cover: 0 } : floor,
      bare ? undefined : resolveCarpet(state.stages, surface.style),
      {
        reach,
        physical: isPhysicalStyle(surface.style),
        tier: this.renderer.qualityTier(surface.quality),
        sheets: this.appearance(state).sheets
      }
    );
  }

  /** Plain backdrops keep their level studio floor. */
  private stageFloor({ floor, surface }: ProjectState): ProjectState['floor'] {
    return surface.backdrop === 'sky' ? floor : { ...floor, hills: 0, bank: 0, mound: 0 };
  }

  private refreshMaterial(state: ProjectState): void {
    const appearance = this.appearance(state);
    const signature = stoneMaterialSignature(appearance);
    if (signature !== this.materialSignature) {
      this.material.dispose();
      this.material = createStoneMaterial(appearance);
      this.materialSignature = signature;
    }
  }

  private brushState(state: ProjectState): BrushState | null {
    const { active, tool, symmetry } = state.sculpt;
    return active && state.mode === 'single'
      ? { tool, symmetry, radius: state.brush.radius, strength: state.brush.strength }
      : null;
  }

  private rebuildPreview(state: ProjectState, forceFrame: boolean): void {
    this.renderer.setTurntable(state.turntable && !state.sculpt.active);
    this.renderer.setQuality(this.renderer.qualityTier(state.surface.quality));
    this.applyFloorSurface(state);
    this.refreshMaterial(state);
    if (state.mode !== 'walk') {
      this.leaveWalk();
    }

    if (state.mode === 'field') {
      this.sculptor.attach(null, null);
      this.stageRadius = FIELD_RADIUS;
      this.applyLighting(state);
      this.scheduleFieldRebuild(state, forceFrame);
      return;
    }

    if (this.fieldRebuildTimer !== null) {
      window.clearTimeout(this.fieldRebuildTimer);
      this.fieldRebuildTimer = null;
    }
    this.lastFieldKey = '';
    if (state.mode === 'single' && state.modelKey !== null && !isModelReady(state.modelKey)) {
      this.awaitModel(state.modelKey);
      return;
    }

    const showsScene = state.mode === 'cluster' || (state.mode === 'walk' && state.arena.place === 'scene');
    const formation = showsScene ? formationRequest(state, this.formationDetail(state)) : undefined;
    if (formation !== undefined && readyFormation(formation) === undefined) {
      this.awaitFormation(formation);
      return;
    }

    this.renderer.showSingleMode();
    this.renderer.clearStones();
    if (state.mode === 'walk') {
      this.enterWalk(state);
      return;
    }

    const preview =
      state.mode === 'cluster'
        ? buildClusterPreview(state, this.material, this.formationDetail(state))
        : buildSinglePreview(state, this.material);
    for (const mesh of preview.meshes) {
      this.addStone(mesh, state);
    }
    const floor = this.stageFloor(state);
    this.figure.show(this.renderer.stoneGroup, state.surface.figure ? preview.stand : undefined);
    this.renderer.settleFloor(floor, preview.bounds.radius);
    this.dress(state, floor, preview.bounds.radius);
    this.renderer.setWireframe(state.wireframe);
    this.sculptor.attach(preview.sculpt ?? null, this.brushState(state));
    if (state.mode === 'single') {
      this.describeStone(state, preview.meshes[0]);
    }
    this.frame(state, preview, forceFrame);
    this.applyLighting(state);
    this.lastMode = state.mode;
  }

  private addStone(mesh: THREE.Mesh, state: ProjectState): void {
    this.renderer.addStoneMesh(mesh, state.surface.style === 'toon' ? this.outline : undefined);
  }

  /** Name the stone and how much of it a walker can use. */
  private describeStone(state: ProjectState, mesh: THREE.Mesh): void {
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const { area, levels } = analyseWalkability(
      {
        positions: geometry.getAttribute('position').array as Float32Array,
        indices: geometry.getIndex()?.array as Uint16Array
      },
      mesh.scale.x,
      state.walk.maxSlope
    );
    const name =
      state.modelKey === null
        ? stoneFormLabel(state.archetype)
        : ROCK_TEXTURE_CONFIG.models[state.modelKey].label;
    const count = levels.length;
    this.shell.setObjectLabel(
      `${name} · ${area.toFixed(1)} m² walkable · ${count} ${count === 1 ? 'level' : 'levels'}`
    );
  }

  private frame(state: ProjectState, { bounds, view }: StonePreviewResult, forceFrame: boolean): void {
    this.stageRadius = bounds.radius;
    const frameKey = `${state.mode}:${state.modelKey}:${state.archetype}:${state.seed}:${state.cluster.seed}:${state.cluster.radius}`;
    if (forceFrame || frameKey !== this.framedKey || this.lastMode !== state.mode) {
      this.framedKey = frameKey;
      if (view !== undefined) {
        this.renderer.frameView(view);
      } else {
        this.renderer.frameStone(
          bounds.radius,
          bounds.height,
          state.mode === 'cluster' ? CLUSTER_CLOSENESS : undefined
        );
      }
      this.renderer.setShadowExtent(Math.max(bounds.radius * 1.6, 4));
    }
  }

  /** Mesh density the device can afford, and less while a slider moves. */
  private formationDetail({ surface }: ProjectState): number {
    const { rockDetail } = this.renderer.qualityTier(surface.quality);
    return rockDetail * (this.shapingFormation ? FORMATION_CONFIG.mesh.farDetail : 1);
  }

  /** The scene on stage stays until its successor is built. */
  private awaitFormation(request: FormationRequest): void {
    void loadFormation(request)
      .then(() => this.scheduleRebuild())
      .catch((error: unknown) => {
        this.shell.toast(
          error instanceof Error ? error.message : 'The formation could not be built.',
          'error'
        );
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

  private enterWalk(state: ProjectState): void {
    this.leaveWalk();
    this.sculptor.attach(null, null);
    const { walk } = state;
    const floor = { ...this.stageFloor(state), relief: 0, bank: 0, mound: 0 };
    const course =
      state.arena.place === 'scene'
        ? this.buildWalkScene({ ...state, floor })
        : this.buildWalkCourse(state);
    // The walker collides with a level floor, so the course is shown on one.
    this.renderer.settleFloor(floor, WALK_REACH);
    this.dress(state, floor, WALK_REACH / 3);
    this.renderer.setWireframe(state.wireframe);

    const panel = new WalkPanel(this.shell.elements.viewport, {
      steer: (x, z, run) => this.walk?.mode.steer(x, z, run),
      jump: () => this.walk?.mode.jump(),
      watch: () => this.walk?.mode.watch(),
      analyse: () => this.walk?.mode.analyse(),
      restart: () => this.walk?.mode.restart()
    });
    const mode = new WalkMode(
      course,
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
    this.renderer.onUpdate((elapsed) => mode.update(elapsed));
    this.renderer.setFollowTarget(true);
    this.renderer.setShadowExtent(9);
    this.stageRadius = WALK_REACH / 4;
    this.applyLighting(state);
    this.lastMode = 'walk';
  }

  private buildWalkCourse(state: ProjectState): BuiltCourse {
    const settings = settingsFromProject(state);
    const course = buildCourse(
      (index) => generateStoneFormMesh({ ...settings, seed: state.seed + index }),
      state.walk
    );
    for (const { platform, mesh } of course.platforms) {
      const stone = new THREE.Mesh(buildStoneGeometry(mesh, settings), this.material);
      stone.name = platform.label;
      stone.applyMatrix4(platformMatrix(platform));
      this.addStone(stone, state);
    }
    return course;
  }

  private buildWalkScene(state: ProjectState): BuiltCourse {
    const { meshes, bounds } = buildClusterPreview(state, this.material, this.formationDetail(state));
    for (const mesh of meshes) {
      this.addStone(mesh, state);
    }
    return buildSceneCollision(meshes, bounds.radius);
  }

  private leaveWalk(): void {
    if (this.walk === null) {
      return;
    }
    this.renderer.onUpdate(null);
    this.renderer.setFollowTarget(false);
    this.walk.mode.dispose();
    this.walk.panel.dispose();
    this.walk = null;
  }

  private applySetting(
    section: SettingSection,
    key: string,
    value: SettingValue,
    commit: boolean
  ): void {
    const reason = section === 'brush' ? 'viewport' : section;
    this.shapingFormation = section === 'formation' && !commit;
    this.state.update(
      reason === 'viewport' && key === 'resolution' ? 'sculpt' : reason,
      (draft) => {
        (draft[section] as unknown as Record<string, SettingValue>)[key] = value;
        if (section === 'sculpt' && key === 'tool') {
          draft.sculpt.active = true;
        }
        if (section === 'brush' && key === 'resolution') {
          draft.sculptLayer = null;
        }
      },
      { coalesce: !commit }
    );
  }

  private runInspectorAction(action: InspectorAction): void {
    if (action !== 'clear-sculpt') {
      this.state.update('project', (draft) => {
        applyLook(draft, action.slice('look:'.length) as StoneStyle);
      });
    } else {
      this.state.update('sculpt', (draft) => {
        draft.sculptLayer = null;
      });
    }
  }

  private toggleSculpt(): void {
    this.state.update('project', (draft) => {
      draft.sculpt.active = draft.mode !== 'single' || !draft.sculpt.active;
      draft.mode = 'single';
    });
  }

  private *texturesInUse(): Generator<THREE.Texture> {
    const { state } = this.state;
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
    if (this.renderer.scene.environment !== null) {
      yield this.renderer.scene.environment;
    }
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
        surfaceTexture: resolveSurfaceTexture(state.stages, state.textureKey),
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
        const { paletteKey, textureKey, defaults } = FORMATION_CONFIG.kinds[archetype];
        draft.paletteKey = paletteKey;
        draft.textureKey = textureKey;
        draft.mode = 'cluster';
        draft.floor.relief = 0;
        Object.assign(draft.formation, defaults);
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
    this.state.update('project', (draft) => applyPresetToDraft(draft, preset));
    this.shell.toast(`Loaded ${preset.name}.`);
  }

  private toggleStage(kind: StoneStageKind): void {
    this.state.update('stages', (draft) => {
      const stage = draft.stages.find((entry) => entry.kind === kind);
      if (stage === undefined) {
        return;
      }
      stage.enabled = !stage.enabled;
    });
  }

  private bindCommands(): void {
    this.shell.onCommand('undo', () => {
      if (!this.state.undo()) {
        this.shell.toast('Nothing to undo.');
      }
    });
    this.shell.onCommand('redo', () => {
      if (!this.state.redo()) {
        this.shell.toast('Nothing to redo.');
      }
    });
    this.shell.onCommand('open-project', () => this.shell.elements.projectInput.click());
    this.shell.onCommand('save-project', () => {
      downloadJson(this.state.state, 'procedural-stone-lab.json');
      this.shell.toast('Project saved.');
    });
    this.shell.onCommand('export-glb', () => {
      void this.exportCurrentGlb();
    });
    this.shell.onCommand('sculpt', () => this.toggleSculpt());
    this.shell.onCommand('performance', () => this.performanceScreen.toggle());
    this.shell.onCommand('reroll', () => this.reroll());
    this.shell.onCommand('turntable', () => {
      this.state.update('viewport', (draft) => {
        draft.turntable = !draft.turntable;
      });
    });
    this.shell.onCommand('wireframe', () => {
      this.state.update('viewport', (draft) => {
        draft.wireframe = !draft.wireframe;
      });
    });
    this.shell.onCommand('snapshot', () => {
      exportPngDataUrl(this.renderer.snapshotPng(), 'stone-lab.png');
      this.shell.toast('PNG saved.');
    });
    this.shell.onModeChange((mode) => {
      this.state.update('mode', (draft) => {
        draft.mode = mode;
      });
    });
  }

  private bindFiles(): void {
    this.shell.elements.projectInput.addEventListener('change', () => {
      const file = this.shell.elements.projectInput.files?.[0];
      this.shell.elements.projectInput.value = '';
      if (file !== undefined) {
        void this.openProjectFile(file);
      }
    });
    this.shell.elements.presetInput.addEventListener('change', () => {
      const file = this.shell.elements.presetInput.files?.[0];
      this.shell.elements.presetInput.value = '';
      if (file !== undefined) {
        void this.openPresetFile(file);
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
      if (key === 'p') {
        this.performanceScreen.toggle();
        return;
      }
      if (this.state.state.mode === 'walk') {
        return;
      }
      if (key === 'e') {
        this.toggleSculpt();
        return;
      }
      if (key === 'r') {
        event.preventDefault();
        this.reroll();
        return;
      }
      if (key === 'w') {
        event.preventDefault();
        this.state.update('viewport', (draft) => {
          draft.wireframe = !draft.wireframe;
        });
      }
    });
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
      const raw = JSON.parse(await readFileAsText(file)) as unknown;
      this.state.replaceProject(raw);
      this.shell.toast('Project opened.');
    } catch (error) {
      this.shell.toast(error instanceof Error ? error.message : 'Could not open project.', 'error');
    }
  }

  private async openPresetFile(file: File): Promise<void> {
    try {
      const raw = JSON.parse(await readFileAsText(file)) as unknown;
      this.state.replaceProject(raw);
      this.shell.toast('Preset loaded.');
    } catch (error) {
      this.shell.toast(error instanceof Error ? error.message : 'Could not open preset.', 'error');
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

  private async exportCurrentGlb(): Promise<void> {
    try {
      const { mode, stages, textureKey } = this.state.state;
      const meshes = this.renderer.collectExportMeshes();
      const filename = `stone-lab-${mode}.glb`;
      const surface = resolveSurfaceTexture(stages, textureKey);
      if (surface === undefined) {
        await exportGlb(meshes, filename);
      } else {
        const textured = createTexturedExport(meshes, surface);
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
