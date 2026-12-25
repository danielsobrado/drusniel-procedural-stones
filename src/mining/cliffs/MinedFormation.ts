import { CLIFF_CONFIG } from '../../config/cliffConfig';
import { MATERIAL_CONFIG } from '../../config/materialConfig';
import type { FormationControls, FormationId } from '../../config/formationConfig';
import type { PathPlan } from '../../settlement/PathSettings';
import type { StoneMeshData } from '../../world/stones/StoneGeometry';
import { StoneRandom } from '../../world/stones/StoneRandom';
import { formationSolids, type FormationPiece, type FormationSolids } from '../../world/stones/formation/FormationMesh';
import { breakSolid } from '../breakSolid';
import type { Point, RockShard, Solid, Strike } from '../MiningTypes';
import { Rubble } from '../Rubble';
import { MANTLE_MARK } from '../../world/stones/StoneMantle';
import { finishShard } from '../ShardMesh';
import { meshVolume } from '../strikeRock';
import { biteShape, type Bite, type CliffGrain } from './biteShape';
import { cellMesh, connected, type CellMesh } from './cellMesh';
import { LatticeSolid, type CellTriangle, type Cutter } from './LatticeSolid';
import { bodiesOf, meshPart } from './looseBodies';
import { Support, type Fall } from './Support';
import { surfaceCracks } from './surfaceCracks';

/** What a formation is planned from. */
export interface FormationSource {
  readonly id: FormationId;
  readonly seed: number;
  /** Controls as the recipe has them; `detail` is the density of the level to mine. */
  readonly controls: FormationControls;
  readonly paths?: PathPlan;
}

/** A mesh of the formation, in the order in which the formation or its scene has them. */
export interface CliffPiece extends Pick<FormationPiece, 'mesh' | 'place' | 'grid' | 'worn' | 'home'> {
  /** Crystals and lumps that stand on the rock: they go with it, but are no rock themselves. */
  readonly grown?: boolean;
  /** By vertex, if the host baked it: how closed in the surface is. */
  readonly occlusion?: Float32Array;
}

/** A spike or block of ice that a blow has knocked off by itself. */
export interface Snap {
  readonly kind: 'snap';
  readonly point: Point;
  readonly direction: Point;
}

/** `open` marks what went through trails and homes. */
export type Cut = (({ readonly kind: 'bite' } & Bite) | ({ readonly kind: 'fall' } & Fall) | Snap) & { readonly open?: boolean };

/** Everything that has to be saved about a mined formation; plain JSON. */
export interface FormationDamage {
  /** What the rock was mined as, which shapes its chunks. */
  readonly material: string;
  readonly cuts: readonly Cut[];
  /** Blows that have not freed a chunk yet. */
  readonly strain: readonly { readonly point: Point; readonly work: number }[];
}

/** Rock that came out in one go. */
export interface FormationChunk {
  /** Pieces in the space of the formation, ready for `strikeRock` and a `BreakAnimator`. */
  readonly shards: readonly RockShard[];
  readonly volume: number;
  /** The blow with the way out of the cliff, for a `BreakAnimator`; absent for what falls. */
  readonly strike?: Strike;
}

export interface FormationBiteResult {
  readonly damage: FormationDamage;
  /** Why nothing came out, if nothing did. */
  readonly refused?: 'weak' | 'trail' | 'home' | 'miss';
  /** 0 to 1: how near the rock is to letting a chunk go. */
  readonly strain: number;
  readonly chunk?: FormationChunk;
  /** Parts that lost their hold, in the order in which they come down. */
  readonly falls: readonly FormationChunk[];
  readonly change?: FormationChange;
  /** Stretches of the cracks round the chunk, on the rock as it was before; `CRACK_STRIDE` numbers each. */
  readonly cracks?: Float32Array;
}

/** What a host has to draw anew, by the index of the piece in the formation. */
export interface FormationChange {
  readonly pieces: readonly {
    readonly piece: number;
    /** Triangles that are left of the piece's own; its vertices stay as they were. */
    readonly indices: Uint16Array | Uint32Array;
    /** Everything new on it so far, in the space of the formation; replaces the last one. */
    readonly patch?: CellMesh;
    /** Triangles of something grown that came off with this blow. */
    readonly gone?: Uint32Array;
  }[];
  /** Box around everything that changed. */
  readonly min: Point;
  readonly max: Point;
}

interface Body {
  readonly solid: LatticeSolid;
  readonly piece: number;
  readonly mantle: boolean;
}

function joined(lists: readonly Uint32Array[]): Uint32Array {
  const all = new Uint32Array(lists.reduce((sum, list) => sum + list.length, 0));
  let at = 0;
  for (const list of lists) {
    all.set(list, at);
    at += list.length;
  }
  return all;
}

const PRECISION = 1e4;
/** Step at which the way a cliff faces is felt, in metres. */
const FEEL = 0.3;
/** Chunks smaller than this share of the smallest piece are dust. */
const DUST = 0.1;
/** Chunks up to so many of the smallest pieces come out whole. */
const CRUMB = 3;
const MOST_FALLS = 4;
/** Blows closer than this work on the same chunk. */
const SAME = 0.8;
/** A layer over a chunk comes off a little beyond its rim. */
const OVERLAP = 0.05;
/** How near a blow must come to a spike of ice to snap it off. */
const SNAP = 0.1;

const rounded = (value: readonly number[]): Point => value.map((entry) => Math.round(entry * PRECISION) / PRECISION) as unknown as Point;

/** Edge of the chunk that a tool frees with one full blow, in metres. */
export function biteSize(material: string, tool: string, force = 1): number {
  const { work, size: [, most] } = CLIFF_CONFIG.chunk;
  const { hardness } = MATERIAL_CONFIG.materials[material];
  // Work goes into new surface, so the edge grows with its square root.
  return Math.min(most, Math.sqrt((MATERIAL_CONFIG.tools[tool].power * force) / (work * hardness)));
}

function snapBox([x, y, z]: Point): Cutter {
  return { min: [x - SNAP, y - SNAP, z - SNAP], max: [x + SNAP, y + SNAP, z + SNAP], distance: (px, py, pz) => Math.hypot(px - x, py - y, pz - z) - SNAP };
}

/** A formation that chunks can be taken out of. */
export class MinedFormation {
  private readonly bodies: Body[] = [];
  /** Pieces that are heaps of stones, with the triangles of each. */
  private readonly heaps: { readonly piece: number; readonly stones: readonly { readonly indices: Uint32Array; readonly min: Point; readonly max: Point }[]; readonly gone: Set<number> }[] = [];
  private readonly solids: FormationSolids;
  private readonly boxes: { readonly min: Point; readonly max: Point }[] = [];
  /** What has been made anew on every piece, as it was last shown. */
  private readonly patch = new Map<number, CellMesh>();
  private support: Support | undefined;
  private cuts: Cut[] = [];
  /** Grown things that the blow under way has taken off. */
  private readonly off = new Map<number, Uint32Array[]>();
  private strain: FormationDamage['strain'] = [];
  private readonly grain: CliffGrain;
  private readonly seed: number;

  /** `source` tells what the pieces were made from, which are left as they are. */
  public constructor(source: FormationSource, private readonly material: string, private readonly all: readonly CliffPiece[]) {
    const { id, seed, controls, paths } = source;
    this.solids = formationSolids(id, seed, controls, paths);
    this.seed = seed;
    const { wind } = this.solids;
    this.grain = {
      seed: seed | 0,
      azimuth: StoneRandom.fromSeed(seed).fork('cliff-joints').range(0, Math.PI),
      dip: wind === undefined ? [0, 0] : [wind.dipX, wind.dipZ]
    };
    const { finest, most, mantle: mantleParts } = CLIFF_CONFIG.lattice;
    all.forEach(({ grid, place, mesh, grown }, index) => {
      const mantle = grid?.mantle;
      if (place !== undefined && grid !== undefined && grown !== true) {
        const field = mantle === undefined ? this.solids.bodies[place].field : this.solids.mantle(mantle, place);
        const parts = Math.min(mantle === undefined ? most : mantleParts, Math.max(1, Math.round(grid.cell / finest)));
        this.bodies.push({ solid: new LatticeSolid(field, grid, mesh, parts), piece: index, mantle: mantle !== undefined });
      }
    });
    this.minable = this.bodies.filter(({ mantle, piece }) => !mantle && !this.solids.bodies[all[piece].place!].distant);
  }

  private readonly minable: readonly Body[];

  /** Whether there is rock here that chunks can be taken out of. */
  public get canBeMined(): boolean {
    return this.minable.length > 0;
  }

  private heapList(): MinedFormation['heaps'] {
    if (this.heaps.length === 0) {
      this.all.forEach(({ grid, place, worn, home, mesh, grown }, piece) => {
        if ((grid === undefined || place === undefined || grown === true) && worn !== true && home === undefined) {
          this.heaps.push({ piece, stones: bodiesOf(mesh), gone: new Set() });
        }
      });
    }
    return this.heaps;
  }

  public get damage(): FormationDamage {
    return { material: this.material, cuts: this.cuts, strain: this.strain };
  }

  /** Signed distance to the rock that is left, loose stones aside. */
  public readonly distance = (x: number, y: number, z: number): number => {
    let nearest = Infinity;
    for (const { solid } of this.minable) {
      nearest = Math.min(nearest, solid.distance(x, y, z));
    }
    return nearest;
  };

  private weighed(): Support {
    if (this.support === undefined) {
      const near = this.minable.map(({ piece }) => this.solids.bodies[this.all[piece].place!].field.bounds);
      const edge = (side: 'min' | 'max'): Point => [0, 1, 2].map((axis) => Math[side](...near.map((bounds) => bounds[side][axis]))) as unknown as Point;
      this.support = new Support({ min: edge('min'), max: edge('max') }, this.distance, (x, y, z) => this.minable.reduce((least, { solid }) => (least < 0 ? least : Math.min(least, solid.whole(x, y, z))), Infinity));
      this.boxes.forEach((box) => this.support!.cut(box));
    }
    return this.support;
  }

  /** Weigh the formation ahead of the first blow; it takes about a second. */
  public prepare(): void {
    if (this.minable.length > 0) {
      this.weighed();
    }
  }

  /** What would fall now; nothing does in a formation that has settled. */
  public unsettled(): Fall | undefined {
    const { density, hardness } = MATERIAL_CONFIG.materials[this.material];
    return this.minable.length === 0 ? undefined : this.weighed().next(this.boxes, density, hardness);
  }

  /** Indices of the trails whose ground has been broken. */
  public brokenTrails(): number[] {
    const { trails } = this.solids;
    if (trails === undefined || this.boxes.length === 0) {
      return [];
    }
    return trails.plan.trails.flatMap(({ points }, index) => {
      const broken = points.some(({ x, y, z }) => {
        const near = this.boxes.some(({ min, max }) => x > min[0] && x < max[0] && y > min[1] - 1 && y < max[1] + 1 && z > min[2] && z < max[2]);
        // The bed lies on rock or on made ground; only rock that was there can be missing.
        return near && [0.35, 0.7].some((below) => this.minable.some(({ solid }) => solid.whole(x, y - below, z) < -0.05) && this.distance(x, y - below, z) > 0.05);
      });
      return broken ? [index] : [];
    });
  }

  /** Way out of the rock at a point of its surface. */
  private facingAt([x, y, z]: Point): Point {
    const { distance } = this;
    const way = [
      distance(x + FEEL, y, z) - distance(x - FEEL, y, z),
      distance(x, y + FEEL, z) - distance(x, y - FEEL, z),
      distance(x, y, z + FEEL) - distance(x, y, z - FEEL)
    ];
    const size = Math.hypot(way[0], way[1], way[2]);
    return size > 1e-6 ? [way[0] / size, way[1] / size, way[2] / size] : [0, 1, 0];
  }

  /** How far a point is from rock that carries a trail or a home; negative within it. */
  private guard(x: number, y: number, z: number): number {
    const { trails } = this.solids;
    if (trails === undefined) {
      return Infinity;
    }
    const { beside, below, above } = CLIFF_CONFIG.guard;
    let nearest = Infinity;
    const { min, max } = trails.bed.bounds;
    if (x > min[0] - 2 && x < max[0] + 2 && z > min[2] - 2 && z < max[2] + 2) {
      const { edge, height } = trails.bed.at(x, z);
      nearest = Math.max(edge - beside, height - below - y, y - height - above);
    }
    for (const { x: hx, y: hy, z: hz, wide, deep, size } of trails.plan.homes) {
      nearest = Math.min(nearest, Math.max(Math.hypot(x - hx, z - hz) - (Math.max(wide, deep) * size) / 2 - beside, hy - below - y, y - hy - above * 2));
    }
    return nearest;
  }

  private guarded(cutter: Cutter): Cutter {
    if (this.solids.trails === undefined) {
      return cutter;
    }
    return { ...cutter, distance: (x, y, z) => Math.max(cutter.distance(x, y, z), -this.guard(x, y, z)) };
  }

  /** Land a blow. `open` lets it go through trails and homes. */
  public bite(strike: Strike, open = false): FormationBiteResult {
    const { chunk: { size: [least, most] } } = CLIFF_CONFIG;
    const still = (refused: FormationBiteResult['refused'], strain = 0): FormationBiteResult => ({ damage: this.damage, refused, strain, falls: [] });
    const material = MATERIAL_CONFIG.materials[this.material];
    const tool = MATERIAL_CONFIG.tools[strike.tool];
    if (material === undefined || tool === undefined) {
      throw new RangeError(`Unknown ${material === undefined ? `rock material "${this.material}"` : `tool "${strike.tool}"`}.`);
    }
    const [x, y, z] = strike.point;
    const snapped = tool.tier < material.tier ? undefined : this.snap(strike);
    if (snapped !== undefined) {
      return snapped;
    }
    if (this.minable.length === 0 || Math.abs(this.distance(x, y, z)) > 0.6) {
      return still('miss');
    }
    if (tool.tier < material.tier) {
      return still('weak');
    }
    if (!open && this.guard(x, y, z) < 0.05) {
      const home = this.solids.trails!.plan.homes.some((place) => Math.hypot(place.x - x, place.z - z) < Math.max(place.wide, place.deep) * place.size);
      return still(home ? 'home' : 'trail');
    }
    const near = this.strain.find(({ point }) => Math.hypot(point[0] - x, point[1] - y, point[2] - z) < SAME);
    const work = (near?.work ?? 0) + tool.power * Math.max(0, strike.force ?? 1);
    const others = this.strain.filter((entry) => entry !== near);
    const size = Math.min(most, Math.sqrt(work / (CLIFF_CONFIG.chunk.work * material.hardness)));
    if (size < least) {
      this.strain = [...others, { point: near?.point ?? rounded(strike.point), work: Math.round(work * PRECISION) / PRECISION }].slice(-24);
      const { point } = this.strain[this.strain.length - 1];
      return { ...still(undefined, (size / least) ** 2), damage: this.damage, cracks: this.cracksOf(this.biteAt(point, strike, least), open) };
    }
    this.strain = others;
    const bite = this.biteAt(near?.point ?? strike.point, strike, size);
    const cracks = this.cracksOf(bite, open);
    const cut: Cut = { kind: 'bite', ...bite };
    this.off.clear();
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const touched = new Set<number>();
    const note = (done: { readonly box: Pick<Cutter, 'min' | 'max'>; readonly touched: ReadonlySet<number> }): void => {
      done.touched.forEach((piece) => touched.add(piece));
      for (let axis = 0; axis < 3; axis += 1) {
        min[axis] = Math.min(min[axis], done.box.min[axis]);
        max[axis] = Math.max(max[axis], done.box.max[axis]);
      }
    };
    const taken = this.apply(cut, open, true);
    if (taken === undefined) {
      return still('miss');
    }
    note(taken);
    const falls: FormationChunk[] = [];
    for (let round = 0; round < MOST_FALLS; round += 1) {
      const fall = this.weighed().next(this.boxes, material.density, material.hardness);
      if (fall === undefined || (!open && this.carriesTrail(fall))) {
        break;
      }
      const down = this.apply({ kind: 'fall', ...fall }, open, true);
      if (down === undefined) {
        break;
      }
      note(down);
      if (down.chunk.shards.length > 0) {
        falls.push(down.chunk);
      }
    }
    return {
      damage: this.damage,
      strain: 0,
      cracks,
      chunk: { ...taken.chunk, strike: { ...strike, facing: bite.facing } },
      falls,
      change: { ...this.changeOf([...touched].sort((a, b) => a - b)), min: min as unknown as Point, max: max as unknown as Point }
    };
  }

  /** Knock off a spike or block of clear ice that stands free, and nothing else. */
  private snap({ point, direction, ...strike }: Strike): FormationBiteResult | undefined {
    const cutter = snapBox(point);
    const [x, y, z] = point;
    const struck = this.heapList().some(({ piece, stones, gone }) => {
      const { mesh: { ice, positions }, grown } = this.all[piece];
      return ice !== undefined && grown !== true && stones.some(({ indices, min, max }, index) =>
        !gone.has(index) && point.every((value, axis) => value > min[axis] - SNAP && value < max[axis] + SNAP) &&
        indices.some((vertex) => Math.hypot(positions[vertex * 3] - x, positions[vertex * 3 + 1] - y, positions[vertex * 3 + 2] - z) < SNAP));
    });
    if (!struck) {
      return undefined;
    }
    this.off.clear();
    const taken = this.apply({ kind: 'snap', point: rounded(point), direction: rounded(direction) }, false, true);
    return taken && {
      damage: this.damage,
      strain: 0,
      chunk: { ...taken.chunk, strike: { ...strike, point, direction, facing: rounded(direction.map((value) => -value)) } },
      falls: [],
      change: { ...this.changeOf([...taken.touched]), min: cutter.min, max: cutter.max }
    };
  }

  private biteAt(point: Point, { direction }: Strike, size: number): Bite {
    return { point: rounded(point), facing: rounded(this.facingAt(point)), direction: rounded(direction), size: Math.round(size * 1e3) / 1e3 };
  }

  private cracksOf(bite: Bite, open: boolean): Float32Array {
    const cutter = this.cutterOf({ kind: 'bite', ...bite }, open);
    return Float32Array.from(
      this.minable.filter(({ solid }) => solid.overlaps(cutter.min, cutter.max)).flatMap(({ solid, piece }) => {
        const own = surfaceCracks(this.all[piece].mesh, cutter, bite, solid.standing);
        const { patch } = this;
        const made = patch.get(piece);
        return made === undefined ? own : [...own, ...surfaceCracks(made.mesh, cutter, bite)];
      })
    );
  }

  /** Rock under a trail stays up, however little holds it. */
  private carriesTrail(fall: Fall): boolean {
    return this.solids.trails !== undefined && fall.seeds.some(([x, y, z]) => this.guard(x, y, z) < 1.5);
  }

  /** Repeat everything in a damage on an untouched formation. The pieces are not made again. */
  public replay(damage: FormationDamage): FormationChange | undefined {
    const touched = new Set<number>();
    for (const cut of damage.cuts) {
      // Protection has shaped the bites already, so it applies to them again.
      this.apply(cut, cut.open === true, false)?.touched.forEach((piece) => touched.add(piece));
    }
    this.strain = damage.strain;
    if (this.boxes.length === 0) {
      return undefined;
    }
    const edge = (side: 'min' | 'max'): Point => [0, 1, 2].map((axis) => Math[side](...this.boxes.map((box) => box[side][axis]))) as unknown as Point;
    return { ...this.changeOf([...touched].sort((a, b) => a - b)), min: edge('min'), max: edge('max') };
  }

  private cutterOf(cut: Cut, open: boolean): Cutter {
    if (cut.kind === 'snap') {
      return snapBox(cut.point);
    }
    const shape = cut.kind === 'bite' ? biteShape(cut, this.material, this.grain) : this.weighed().regionOf(cut, this.seed + this.cuts.length * 31);
    return open ? shape : this.guarded(shape);
  }

  private apply(cut: Cut, open: boolean, wanted: boolean): { readonly chunk: FormationChunk; readonly touched: ReadonlySet<number>; readonly box: Cutter } | undefined {
    const cutter = this.cutterOf(cut, open);
    const overlaps = (solid: LatticeSolid, box: Cutter): boolean => solid.overlaps(box.min, box.max);
    const near = cut.kind === 'snap' ? [] : this.minable.filter(({ solid }) => overlaps(solid, cutter));
    const touched = new Set<number>();
    const parts: { readonly body: Body; readonly triangles: readonly CellTriangle[] }[] = [];
    // Every body is cut against the others as they were before this blow.
    const pending = near.map((body) => {
      const rest = near.filter((other) => other !== body);
      return { body, others: rest.length === 0 ? undefined : (x: number, y: number, z: number): number => {
        let least = Infinity;
        for (const { solid } of rest) {
          least = Math.min(least, solid.before(x, y, z));
        }
        return least;
      } };
    });
    near.forEach(({ solid }) => solid.hold());
    for (const { body, others } of pending) {
      const triangles = body.solid.take(cutter, others);
      if (triangles.length > 0 || body.solid.changed) {
        touched.add(body.piece);
        parts.push({ body, triangles });
      }
    }
    near.forEach(({ solid }) => solid.release());
    const name = this.cuts.length;
    const shards: RockShard[] = [];
    let volume = 0;
    if (parts.length === 0 && cut.kind !== 'snap') {
      return undefined;
    }
    const { breaking } = MATERIAL_CONFIG;
    if (wanted) {
      for (const { body, triangles } of parts) {
        for (const part of connected(triangles)) {
          const { mesh, fresh, occlusion } = cellMesh(body.solid, part, this.material, this.seed, this.all[body.piece].occlusion);
          const own = meshVolume(mesh);
          volume += own;
          if (own > breaking.smallest * DUST) {
            shards.push(...this.shardsOf(mesh, fresh, `${name}-${shards.length}`, cut, occlusion));
          }
        }
      }
      volume += this.heapsIn(cutter, `${name}`, cut, shards, touched);
    } else {
      this.heapsIn(cutter, `${name}`, cut, undefined, touched);
    }
    // A layer goes with the rock under it, also where it lies a little above.
    const over: Cutter = {
      min: [cutter.min[0] - OVERLAP, cutter.min[1] - OVERLAP, cutter.min[2] - OVERLAP],
      max: [cutter.max[0] + OVERLAP, cutter.max[1] + 0.8, cutter.max[2] + OVERLAP],
      distance: (x, y, z) => Math.min(cutter.distance(x, y, z), cutter.distance(x, y - 0.3, z), cutter.distance(x, y - 0.6, z)) - OVERLAP
    };
    for (const body of this.bodies) {
      if (body.mantle && overlaps(body.solid, over)) {
        const triangles = body.solid.take(over);
        if (triangles.length > 0) {
          touched.add(body.piece);
        }
      }
    }
    this.cuts = [...this.cuts, open && cut.open !== true ? { ...cut, open: true } : cut];
    this.boxes.push({ min: cutter.min, max: cutter.max });
    if (cut.kind !== 'snap') {
      this.support?.cut(cutter);
    }
    return { chunk: { shards, volume }, touched, box: cutter };
  }

  private shardsOf(mesh: StoneMeshData, fresh: Float32Array, id: string, cut: Cut, occlusion?: Float32Array): RockShard[] {
    const solid: Solid = { mesh, fresh, material: this.material, seed: (this.seed * 31 + this.cuts.length * 7919 + 1) >>> 0, generation: 0, id, occlusion: occlusion ?? new Float32Array(fresh.length) };
    if (meshVolume(mesh) < MATERIAL_CONFIG.breaking.smallest * CRUMB) {
      const rubble = new Rubble(mesh, fresh, solid.occlusion);
      return rubble.whole().map((lump, index) => finishShard(solid, rubble, lump, `${id}.${index}`, index, []));
    }
    const strike = cut.kind !== 'fall' ? { point: cut.point, direction: cut.direction, tool: '' } : undefined;
    return breakSolid(solid, { strike });
  }

  /** Loose stones that lie where rock came out. */
  private heapsIn(cutter: Cutter, name: string, cut: Cut, shards: RockShard[] | undefined, touched: Set<number>): number {
    let volume = 0;
    for (const { piece, stones, gone } of this.heapList()) {
      const { mesh, grown } = this.all[piece];
      stones.forEach(({ indices, min, max }, index) => {
        if (gone.has(index) || min.some((value, axis) => value > cutter.max[axis]) || max.some((value, axis) => value < cutter.min[axis])) {
          return;
        }
        let inside = false;
        for (let at = 0; at < indices.length && !inside; at += 1) {
          const vertex = indices[at] * 3;
          inside = cutter.distance(mesh.positions[vertex], mesh.positions[vertex + 1], mesh.positions[vertex + 2]) < 0;
        }
        if (!inside) {
          return;
        }
        gone.add(index);
        touched.add(piece);
        if (grown === true) {
          this.off.set(piece, [...(this.off.get(piece) ?? []), indices]);
          return;
        }
        if (shards !== undefined) {
          const stone = meshPart(mesh, indices);
          const own = meshVolume(stone);
          if (own > MATERIAL_CONFIG.breaking.smallest * DUST) {
            volume += own;
            shards.push(...this.shardsOf(stone, new Float32Array(stone.tones.length), `${name}-${shards.length}`, cut));
          }
        }
      });
    }
    return volume;
  }

  private changeOf(touched: readonly number[]): Pick<FormationChange, 'pieces'> {
    return {
      pieces: touched.map((piece) => {
        const { mesh, grid } = this.all[piece];
        const body = this.bodies.find((other) => other.piece === piece);
        if (body === undefined) {
          const { stones, gone } = this.heapList().find((heap) => heap.piece === piece)!;
          const indices = joined(stones.filter((_, index) => !gone.has(index)).map((stone) => stone.indices));
          const off = this.off.get(piece);
          return { piece, indices, ...(off && { gone: joined(off) }) };
        }
        const { solid, mantle } = body;
        const kept = mesh.indices.filter((_, at) => solid.standing[Math.floor(at / 3)] === 1);
        const made = [...solid.madeFaces()];
        if (made.length === 0) {
          return { piece, indices: kept };
        }
        const patch = this.shaded(cellMesh(solid, made, this.material, this.seed, this.all[piece].occlusion));
        if (!mantle) {
          this.patch.set(piece, patch);
        }
        // Broken snow is snow all through.
        const own = mantle ? { mesh: { ...patch.mesh, mosses: patch.mesh.mosses.map(() => MANTLE_MARK[grid!.mantle!]) }, occlusion: patch.occlusion, fresh: new Float32Array(patch.fresh.length) } : patch;
        return { piece, indices: kept, patch: own };
      })
    };
  }

  /** Fresh rock deep in a hole gets little light. */
  private shaded(patch: CellMesh): CellMesh {
    const { positions, normals } = patch.mesh;
    const support = this.weighed();
    patch.fresh.forEach((value, vertex) => {
      if (value > 0) {
        const at = vertex * 3;
        patch.occlusion[vertex] = support.closedAt(positions[at], positions[at + 1], positions[at + 2], normals[at], normals[at + 1], normals[at + 2]);
      }
    });
    return patch;
  }

  /** The formation as it is now: untouched pieces as they were, the others with what is left and what is new. */
  public pieces<Piece extends CliffPiece>(all: readonly Piece[]): readonly (Piece & { readonly fresh?: Float32Array; readonly occlusion?: Float32Array })[] {
    const cut = new Set([...this.bodies.filter(({ solid }) => solid.touched).map(({ piece }) => piece), ...this.heaps.filter(({ gone }) => gone.size > 0).map(({ piece }) => piece)]);
    const changes = new Map(this.changeOf([...cut]).pieces.map((entry) => [entry.piece, entry]));
    return all.flatMap((piece, index) => {
      const change = changes.get(index);
      if (change === undefined) {
        return [piece];
      }
      const { indices, patch } = change;
      const left = { ...piece, mesh: { ...piece.mesh, indices: indices as Uint16Array, metrics: { ...piece.mesh.metrics, triangleCount: indices.length / 3 } } };
      return [...(indices.length > 0 ? [left] : []), ...(patch === undefined ? [] : [{ ...piece, mesh: patch.mesh, fresh: patch.fresh, occlusion: patch.occlusion }])];
    });
  }
}
