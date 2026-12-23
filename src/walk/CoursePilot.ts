import { WALK_CONFIG } from '../config/walkConfig';
import type { CollisionWorld } from './CollisionWorld';
import type { PlacedPlatform } from './WalkCourse';
import type { WalkerBody, WalkerInput } from './WalkerBody';

const JUMP_COOLDOWN = 0.35;
const FALLEN_MARGIN = 0.35;
const RUN_UP_GAP = 0.6;
const HEAD_START = 0.05;
const RUN_GAP = 1.3;
const BRAKE_DISTANCE = 0.9;

export interface LegResult {
  readonly platform: PlacedPlatform;
  readonly passed: boolean;
  readonly seconds: number;
  readonly jumps: number;
  readonly steepest: number;
  readonly airTime: number;
}

/** Walks the course platform by platform and records how each leg went. */
export class CoursePilot {
  public readonly results: LegResult[] = [];

  private target = 1;
  private seconds = 0;
  private jumps = 0;
  private steepest = 0;
  private airTime = 0;
  private stalled = 0;
  private cooldown = 0;

  public constructor(
    private readonly body: WalkerBody,
    private readonly world: CollisionWorld,
    private readonly platforms: readonly PlacedPlatform[]
  ) {
    this.standOn(platforms[0]);
  }

  public get finished(): boolean {
    return this.target >= this.platforms.length;
  }

  public update(delta: number): void {
    if (this.finished) {
      return;
    }
    const { pilot } = WALK_CONFIG;
    const { body } = this;
    const platform = this.platforms[this.target];
    this.seconds += delta;
    this.cooldown -= delta;
    this.airTime += body.grounded ? 0 : delta;
    if (body.grounded) {
      this.steepest = Math.max(this.steepest, body.slope);
    }

    const previousX = body.feet.x;
    const previousZ = body.feet.z;
    const input = this.steer(platform);
    body.update(delta, input);
    const travelled = Math.hypot(body.feet.x - previousX, body.feet.z - previousZ);
    const expected = body.settings.walkSpeed * delta;
    this.stalled = body.grounded && travelled < expected * 0.3 ? this.stalled + delta : 0;

    const remaining = Math.hypot(platform.x - body.feet.x, platform.z - body.feet.z);
    const onTop = body.feet.y > platform.top - FALLEN_MARGIN - this.tiltAllowance(platform);
    if (body.grounded && onTop && remaining < pilot.arriveDistance) {
      this.finishLeg(platform, true);
      return;
    }
    const lowest = Math.min(this.platforms[this.target - 1].top, platform.top);
    const fallen =
      body.grounded && body.feet.y < lowest - FALLEN_MARGIN * 2 - this.tiltAllowance(platform) * 2;
    if (fallen || this.seconds > pilot.legTimeout || body.feet.y < WALK_CONFIG.walker.killDepth) {
      this.finishLeg(platform, false);
      this.standOn(platform);
    }
  }

  private tiltAllowance(platform: PlacedPlatform): number {
    const previous = this.platforms[Math.max(0, this.target - 1)];
    return Math.max(...[platform, previous].map(({ radius, slope }) =>
      Math.abs(Math.tan((slope * Math.PI) / 180)) * radius
    ));
  }

  private steer(platform: PlacedPlatform): WalkerInput {
    const { pilot } = WALK_CONFIG;
    const { feet, grounded } = this.body;
    const dx = platform.x - feet.x;
    const dz = platform.z - feet.z;
    const distance = Math.hypot(dx, dz) || 1;
    const x = dx / distance;
    const z = dz / distance;
    const probe = this.world.drop(
      feet.x + x * pilot.probeDistance,
      feet.y + this.body.settings.stepHeight + HEAD_START,
      feet.z + z * pilot.probeDistance
    );
    const edgeAhead = probe > this.body.settings.stepHeight + pilot.probeDrop;
    const dropsToTarget = platform.rise < -pilot.probeDrop / 2 && platform.gap < RUN_UP_GAP;
    const blocked = this.stalled > pilot.stallTime;
    const jump =
      grounded && this.cooldown <= 0 && ((edgeAhead && !dropsToTarget) || blocked);
    if (jump) {
      this.jumps += 1;
      this.cooldown = JUMP_COOLDOWN;
      this.stalled = 0;
    }
    const throttle = grounded ? 1 : Math.min(1, distance / BRAKE_DISTANCE);
    return { x: x * throttle, z: z * throttle, run: platform.gap >= RUN_GAP, jump };
  }

  private finishLeg(platform: PlacedPlatform, passed: boolean): void {
    this.results.push({
      platform,
      passed,
      seconds: this.seconds,
      jumps: this.jumps,
      steepest: this.steepest,
      airTime: this.airTime
    });
    this.target += 1;
    this.seconds = 0;
    this.jumps = 0;
    this.steepest = 0;
    this.airTime = 0;
    this.stalled = 0;
    this.cooldown = 0;
  }

  private standOn(platform: PlacedPlatform): void {
    const above = platform.top + 2;
    const drop = this.world.drop(platform.x, above, platform.z);
    this.body.teleport(platform.x, above - (Number.isFinite(drop) ? drop : 0) + 0.15, platform.z);
  }
}
