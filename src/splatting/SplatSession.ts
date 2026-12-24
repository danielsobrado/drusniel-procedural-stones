import * as THREE from 'three';
import type { ProjectState } from '../app/ProjectState';
import { SPLAT_CONFIG } from '../config/splatConfig';
import type { LabRenderer } from '../engine/LabRenderer';
import { zipFiles, type ExportFile } from '../export/LevelExport';
import { joinClouds, pickSplats, placeCloud, thinnedCloud, writePly, writeSplatGlb, writeSpz, type SplatCloud } from '../splats';
import { glbSize } from '../splats/gltf';
import { plySize } from '../splats/ply';
import { SplatBar } from '../ui/SplatBar';
import { megabytes, SplatExportDialog, type SplatExportChoice, type SplatFormat } from '../ui/SplatExportDialog';
import { downloadBlob } from '../utils/download';
import { makeSplats, solidOf, type MadeSplats } from './makeSplats';
import type { SkinCarrier } from '../mine/SkinCarrier';
import { MinedSplats } from './MinedSplats';
import { SplatFiles } from './SplatFiles';
import type { ShownSplats, SplatStage } from './SplatStage';

export interface SplatHost {
  readonly renderer: LabRenderer;
  readonly viewport: HTMLElement;
  readonly root: HTMLElement;
  project(): ProjectState;
  /** Whether the stage shows what the project asks for. */
  settled(): boolean;
  /** Whether splats can stand for what is on stage: a stone or a scene, and nothing being shaped or walked on. */
  ready(): boolean;
  /** Whether the rocks are being mined. */
  mining(): boolean;
  /** Builds the stage again, for a walk over a file that has just been read. */
  restage(): void;
  stones(): readonly THREE.Mesh[];
  /** How clear the rock is, from 0 to 1. */
  clearness(): number;
  /** Metres by which snow raises level ground on the rocks. */
  snowLift(): number;
  /** The usual mesh export of this scene, all levels in one file. */
  meshFiles(): Promise<readonly ExportFile[]>;
  name(): string;
  /** Changes the project without rebuilding the scene. */
  change(mutate: (draft: ProjectState) => void): void;
  tell(fact: string): void;
  say(message: string): void;
  complain(message: string): void;
}

/** Parts of a project that leave the look of its rocks alone. */
const ASIDE: ReadonlySet<string> = new Set(['views', 'sculpt', 'brush', 'wireframe', 'turntable', 'selectedStageKind', 'post', 'weather', 'walk', 'arena', 'levels', 'splats', 'ambience', 'materials']);
/** Haze is drawn over splats as over everything else, so it is not part of them. */
const HAZE: ReadonlySet<string> = new Set(['haze', 'air', 'airStart', 'airGround', 'airGlow', 'veil', 'veilStart', 'veilGround', 'stars', 'aurora', 'auroraHue']);
/** Share of its own clearness at which a material shows light inside. */
const CLEAR_SHARE = 0.7;
/** How much clear rock favours the side that it is looked at from. */
const CLEAR_FOCUS = 6;
const RETRY = 250;

/** Splats of the stage: when they are made, how they are looked at, files that stand in, and what is saved. */
export class SplatSession {
  private stage: SplatStage | null = null;
  private opening: Promise<SplatStage> | null = null;
  private readonly bar: SplatBar;
  private readonly dialog: SplatExportDialog;
  private readonly files = new SplatFiles();
  private made: { readonly key: string; readonly splats: MadeSplats } | null = null;
  /** What is being made or loaded now. */
  private work: { readonly key: string; readonly stop: AbortController; readonly done: Promise<void> } | null = null;
  private timer = 0;
  /** Given up by the person, until something changes. */
  private refused = '';
  private comparing = false;
  private share = 0.5;
  private imported: { readonly key: string; readonly mesh: THREE.Mesh | null } | null = null;
  private missing = '';
  private solidMaterial: THREE.MeshBasicMaterial | null = null;

  public constructor(private readonly host: SplatHost) {
    this.bar = new SplatBar(host.viewport, {
      onCancel: () => this.cancel(),
      onCompare: () => this.compare(!this.comparing),
      onDivide: (share) => {
        this.share = share;
        if (this.stage !== null) {
          this.stage.divider = this.comparing ? share : null;
        }
        host.renderer.wake();
      }
    });
    this.dialog = new SplatExportDialog(host.root, (choice) => void this.save(choice), () => undefined);
  }

  /** Whether the look that the project asks for is on stage. */
  public get settled(): boolean {
    const wanted = this.wanted();
    return this.work === null && (wanted === null || this.onStage() === wanted || this.refused === wanted);
  }

  /** Facts about the splats on stage, for scripted runs. */
  public get report(): MadeSplats | null {
    return this.made?.splats ?? null;
  }

  public get shown(): ShownSplats | null {
    return this.stage?.cloud ?? null;
  }

  /** Solid to walk on in the place of the rocks while a file is shown. */
  public get solid(): THREE.Mesh | null {
    return this.host.project().splats.file === null ? null : (this.imported?.mesh ?? null);
  }

  /** Metres from the origin to the edge of that solid. */
  public get reach(): number {
    const geometry = this.solid?.geometry;
    geometry?.computeBoundingBox();
    const box = geometry?.boundingBox;
    return box == null ? 1 : Math.max(-box.min.x, -box.min.z, box.max.x, box.max.z);
  }

  /** Whether a file of splats stands in the place of the rocks. */
  public get replaced(): boolean {
    const { file } = this.host.project().splats;
    return file !== null && this.imported !== null && file.name !== this.missing;
  }

  /** Makes the splats on stage follow what is mined; undefined when the shader draws the rocks. */
  public carrier(): SkinCarrier | undefined {
    const { stage, made } = this;
    this.followed = false;
    if (this.host.project().mined !== null || stage === null || stage.cloud === null || made === null || stage.replacing || this.onStageKey !== made.key) {
      return undefined;
    }
    this.followed = true;
    this.bar.rest('The skin follows as splats. Broken faces, and loose rocks that you strike, are drawn by the shader.');
    return new MinedSplats(stage, made.splats.cloud, made.splats.owner, this.host.stones());
  }

  /** Resolves when splats are sorted for the present camera. */
  public async sorted(): Promise<void> {
    await this.stage?.sorted();
  }

  /** Bring the splats in step with the project; call this whenever it or the stage has changed. */
  public follow(): void {
    window.clearTimeout(this.timer);
    const wanted = this.wanted();
    if (this.work !== null && this.work.key !== wanted) {
      this.work.stop.abort();
    }
    if (wanted === null) {
      this.rest();
      return;
    }
    if (this.onStage() === wanted) {
      this.present();
      return;
    }
    if (this.stage !== null) {
      this.stage.look = 'shader';
      this.host.renderer.wake();
    }
    if (this.refused === wanted) {
      return;
    }
    this.refused = '';
    this.timer = window.setTimeout(() => void this.make(wanted), SPLAT_CONFIG.settle);
  }

  /** Make the splats of the scene again, even if they are up to date. */
  public again(): void {
    this.made = null;
    this.refused = '';
    this.follow();
  }

  public compare(active: boolean): void {
    this.comparing = active;
    this.present();
  }

  public cancel(): void {
    if (this.work !== null) {
      this.refused = this.work.key;
      this.work.stop.abort();
      this.bar.rest('Stopped. The shader stays on.');
    }
  }

  public async openFile(file: File): Promise<void> {
    this.bar.work(`Reading ${file.name}`, 0.1);
    try {
      const { choice, kept } = await this.files.add(file);
      this.missing = '';
      this.host.change((draft) => {
        draft.splats.file = choice;
        draft.splats.look = draft.splats.look === 'shader' ? 'splats' : draft.splats.look;
      });
      this.host.say(kept ? SPLAT_CONFIG.files.rights : `${SPLAT_CONFIG.files.rights} There is no room to keep it, so it is gone when you close the page.`);
    } catch (error) {
      this.bar.hide();
      this.host.complain(error instanceof Error ? error.message : 'This file could not be read.');
      this.follow();
    }
  }

  public pickFile(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = SPLAT_CONFIG.files.accept;
    input.addEventListener('change', () => {
      const [file] = input.files ?? [];
      if (file !== undefined) {
        void this.openFile(file);
      }
    });
    input.click();
  }

  public static takes(file: File): boolean {
    return SPLAT_CONFIG.files.accept.split(',').some((ending) => file.name.toLowerCase().endsWith(ending));
  }

  /** Make splats if there are none yet, then offer them as files. */
  public async openExport(): Promise<void> {
    this.dialog.open();
    try {
      const parts = await this.partsToSave();
      const levels = [1, ...SPLAT_CONFIG.levels].map((share) => (share === 1 ? parts : parts.map((part) => thinnedCloud(part, Math.ceil(part.count * share)))));
      const clouds = levels.map(joinClouds);
      const small = new Map<number, Uint8Array<ArrayBuffer>>();
      let mesh: readonly ExportFile[] | null = null;
      const shiny = clouds[0].sh1 !== null;
      this.saving = { clouds, small, mesh: async () => (mesh ??= await this.host.meshFiles()) };
      this.dialog.show(
        clouds.map(({ count }, index) => ({ label: index === 0 ? 'All splats' : index === 1 ? 'Lighter, for phones' : 'Lightest, for afar', count })),
        (format: SplatFormat, level: number) =>
          format === 'ply' ? plySize(clouds[level].count, shiny)
            : format === 'glb' ? glbSize(clouds[level].count, shiny)
              : format === 'spz' ? small.get(level)?.length
                : mesh?.reduce((sum, { data }) => sum + data.length, 0)
      );
      for (const [level, cloud] of clouds.entries()) {
        small.set(level, await writeSpz(cloud));
        this.dialog.refresh();
      }
      if (this.host.project().splats.file === null) {
        await this.saving.mesh();
        this.dialog.refresh();
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        console.error(error);
      }
      this.dialog.close();
      this.host.complain(error instanceof Error ? error.message : 'The splats could not be made.');
    }
  }

  private saving: { readonly clouds: readonly SplatCloud[]; readonly small: ReadonlyMap<number, Uint8Array<ArrayBuffer>>; readonly mesh: () => Promise<readonly ExportFile[]> } | null = null;

  /** The files of a choice, ready to be written. */
  public async filesOf({ formats, levels, up }: SplatExportChoice): Promise<ExportFile[]> {
    const { saving } = this;
    if (saving === null) {
      return [];
    }
    const name = this.host.name();
    const files: ExportFile[] = [];
    for (const level of levels) {
      const cloud = saving.clouds[level];
      const title = `${name}-splats${level === 0 ? '' : `-${cloud.count}`}`;
      if (formats.includes('ply')) {
        files.push({ name: `${title}.ply`, data: writePly(cloud, up) });
      }
      if (formats.includes('spz')) {
        files.push({ name: `${title}.spz`, data: saving.small.get(level) ?? (await writeSpz(cloud)) });
      }
      if (formats.includes('glb')) {
        files.push({ name: `${title}.glb`, data: writeSplatGlb(cloud, title) });
      }
    }
    return formats.includes('mesh') ? [...files, ...(await saving.mesh())] : files;
  }

  private async save(choice: SplatExportChoice): Promise<void> {
    this.dialog.setWorking(true);
    try {
      const files = await this.filesOf(choice);
      if (files.length === 1) {
        downloadBlob(new Blob([files[0].data], { type: 'application/octet-stream' }), files[0].name);
      } else if (files.length > 1) {
        downloadBlob(new Blob([zipFiles(files)], { type: 'application/zip' }), `${this.host.name()}-splats.zip`);
      }
      this.dialog.close();
      this.host.say(`Saved ${megabytes(files.reduce((sum, { data }) => sum + data.length, 0))} in ${files.length === 1 ? 'one file' : `${files.length} files`}.`);
    } catch (error) {
      console.error(error);
      this.host.complain(error instanceof Error ? error.message : 'The splats could not be saved.');
    } finally {
      this.dialog.setWorking(false);
    }
  }

  /** The splats of the scene or file, in parts that thin evenly. */
  private async partsToSave(): Promise<SplatCloud[]> {
    const { file } = this.host.project().splats;
    if (file !== null && this.shown !== null) {
      // Files hold their splats in an order of their own, so lighter levels take every nth of them.
      const { cloud } = this.shown;
      const strides = SPLAT_CONFIG.levels.length === 0 ? 1 : 10;
      const order = Uint32Array.from({ length: cloud.count }, (_, index) => index).sort((a, b) => (a % strides) - (b % strides) || a - b);
      return [pickSplats(cloud, order)];
    }
    const wanted = this.madeKey();
    if (this.made?.key !== wanted) {
      await this.bake(wanted);
    }
    if (this.made === null) {
      throw new Error('The splats could not be made.');
    }
    return [this.made.splats.cloud];
  }

  /** Strength of the light inside the rock; at 0 there is nothing for the hybrid look to add. */
  private strength(): number {
    return Math.min(1, Math.max(0, this.host.clearness() * CLEAR_SHARE + this.host.project().splats.inner));
  }

  /** Everything that decides how the splats of the scene look. */
  private madeKey(): string {
    const project = this.host.project();
    const { look, count, shine, detail, inner, depth } = project.splats;
    const own = look === 'hybrid' ? [inner, depth] : [shine, detail];
    const seen = Object.entries(project).filter(([key]) => !ASIDE.has(key));
    return JSON.stringify([seen, look === 'hybrid', count, own], (key, value: unknown) => (HAZE.has(key) ? undefined : value));
  }

  private fileKey(): string {
    const { look, count, shine, detail, inner, depth, ...placed } = this.host.project().splats;
    void [look, count, shine, detail, inner, depth];
    return `file:${JSON.stringify(placed)}`;
  }

  /** What should be on stage, or null while the shader draws everything. */
  private wanted(): string | null {
    const { splats: { look, file }, mode, arena, mined } = this.host.project();
    if (this.host.mining()) {
      // Splats made before the first blow follow it; there is no making new ones meanwhile.
      return file === null && look !== 'shader' && (mined === null || this.followed) ? this.onStageKey : null;
    }
    this.followed = false;
    if (mode === 'field' || (mode === 'walk' && arena.place === 'course')) {
      return null;
    }
    if (file !== null) {
      return file.name === this.missing ? null : this.fileKey();
    }
    if (look === 'shader' || !this.host.ready() || (look === 'hybrid' && this.strength() === 0)) {
      return null;
    }
    return this.madeKey();
  }

  /** The splats on stage follow what is mined. */
  private followed = false;
  private onStageKey: string | null = null;

  private onStage(): string | null {
    return this.stage === null || this.stage.cloud === null ? null : this.onStageKey;
  }

  private async open(): Promise<SplatStage> {
    this.opening ??= import('./SplatStage').then(({ SplatStage: Stage }) => new Stage(this.host.renderer));
    this.stage = await this.opening;
    return this.stage;
  }

  private rest(): void {
    if (this.stage !== null) {
      this.stage.dispose();
      this.stage = null;
      this.opening = null;
      this.onStageKey = null;
    }
    this.bar.hide();
    this.comparing = false;
    const solid = this.host.project().splats.look === 'hybrid' && this.strength() === 0;
    this.host.tell(solid ? 'This rock is not clear, so there is nothing to add inside. The shader draws it.' : 'The shader draws the scene.');
  }

  private present(): void {
    const { stage, host } = this;
    const { look, file } = host.project().splats;
    if (stage === null || stage.cloud === null) {
      return;
    }
    stage.look = file !== null && look === 'shader' ? 'splats' : look;
    stage.replacing = file !== null;
    stage.divider = this.comparing ? this.share : null;
    this.bar.compare(this.comparing ? SPLAT_CONFIG.looks[stage.look].label : null, this.share);
    const { cloud } = stage.cloud;
    const text = look === 'hybrid' && file === null
      ? `${cloud.count.toLocaleString('en')} splats inside`
      : `${cloud.count.toLocaleString('en')} splats`;
    this.bar.rest(text);
    host.tell(text);
    host.renderer.wake();
  }

  private async make(wanted: string): Promise<void> {
    if (this.wanted() !== wanted) {
      return;
    }
    if (this.work !== null || !this.host.settled()) {
      this.timer = window.setTimeout(() => void this.make(wanted), RETRY);
      return;
    }
    try {
      if (this.host.project().splats.file !== null) {
        await this.run(wanted, (signal) => this.showFile(wanted, signal));
      } else {
        if (this.made?.key !== wanted) {
          await this.bake(wanted);
        }
        if (this.made !== null && this.wanted() === wanted) {
          const stage = await this.open();
          const { cloud, spacing } = this.made.splats;
          stage.show({ cloud, spacing, depth: this.host.project().splats.depth });
          this.onStageKey = wanted;
        }
      }
      this.follow();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        this.follow();
        return;
      }
      console.error(error);
      this.refused = wanted;
      this.bar.hide();
      this.host.complain(error instanceof Error ? error.message : 'The splats could not be made.');
    }
  }

  private async run(key: string, task: (signal: AbortSignal) => Promise<void>): Promise<void> {
    await this.work?.done.catch(() => undefined);
    const stop = new AbortController();
    const done = task(stop.signal).finally(() => {
      this.work = null;
    });
    this.work = { key, stop, done };
    await done;
  }

  private async bake(key: string): Promise<void> {
    const { host } = this;
    const { surface: { quality }, splats, seed } = host.project();
    const tiers = ['low', 'medium', 'high'] as const;
    const tier = tiers.find((level) => host.renderer.qualityTier(level) === host.renderer.qualityTier(quality)) ?? 'high';
    await this.run(key, async (signal) => {
      const made = await makeSplats(
        host.renderer,
        host.stones(),
        {
          tier,
          count: splats.count === 0 ? SPLAT_CONFIG.automatic[tier] : splats.count,
          detail: splats.detail,
          shine: splats.shine,
          inner: splats.look === 'hybrid' ? this.strength() : 0,
          innerDepth: splats.depth,
          ...(host.clearness() > 0 ? { focus: host.clearness() * CLEAR_FOCUS } : {}),
          seed,
          snowLift: host.snowLift()
        },
        signal,
        ({ stage, share }) => {
          this.bar.work(stage, share);
          this.dialog.tell(`${stage}, ${Math.round(share * 100)} %`);
        }
      );
      this.made = { key, splats: made };
    });
    if (host.project().splats.look === 'shader') {
      this.bar.hide();
    }
  }

  private async showFile(key: string, signal: AbortSignal): Promise<void> {
    const { file, fileSize, fileTurn, fileTilt, fileLift, cropWide, cropHigh, cropDeep } = this.host.project().splats;
    if (file === null) {
      return;
    }
    this.bar.work(`Reading ${file.label}`, 0.2);
    const whole = await this.files.load(file);
    signal.throwIfAborted();
    if (whole === null) {
      this.missing = file.name;
      this.host.complain(SPLAT_CONFIG.files.missing);
      return;
    }
    const cloud = placeCloud(whole, { size: fileSize, turn: fileTurn, tilt: fileTilt, lift: fileLift, keep: [cropWide, cropHigh, cropDeep] });
    this.bar.work('Finding the ground in it', 0.6);
    const solid = cloud.count === 0 ? null : await solidOf({ kind: 'solid', cloud, options: SPLAT_CONFIG.solid }, signal);
    const stage = await this.open();
    signal.throwIfAborted();
    stage.show({ cloud, spacing: 0, depth: 0 });
    this.onStageKey = key;
    this.imported?.mesh?.geometry.dispose();
    let mesh: THREE.Mesh | null = null;
    if (solid !== null && solid.index.length > 0) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(solid.position, 3));
      geometry.setIndex(new THREE.BufferAttribute(solid.index, 1));
      geometry.computeVertexNormals();
      this.solidMaterial ??= new THREE.MeshBasicMaterial();
      mesh = new THREE.Mesh(geometry, this.solidMaterial);
    }
    this.imported = { key, mesh };
    if (this.host.project().mode === 'walk') {
      this.host.restage();
    }
  }
}
