import { SNOW_CONFIG } from '../config/snowConfig';
import type { Drag, Step } from './layTracks';

/** Metres between steps, and between the left and the right foot. */
const STRIDE = { walk: 0.68, run: 1.05 } as const;
const GAUGE = 0.2;
const RUNNING = 3.2;
/** Highest that feet may be over the snow and still mark it, in metres. */
const CONTACT = 0.25;
/** A move longer than this is a jump back to the start. */
const LEAP = 2.5;

interface Walker {
  readonly feet: { readonly x: number; readonly y: number; readonly z: number };
  readonly velocity: { readonly x: number; readonly z: number };
  readonly grounded: boolean;
}

/** What feet do to the ground. */
export interface FootMarks {
  /** A foot comes down, or sinks deeper where it stands; `first` tells them apart. */
  tread(step: Step, first: boolean): void;
  /** A foot is pulled through the snow. */
  drag(stretch: Drag): void;
}

/** Turns the way somebody walks into steps, left and right in turn, and what the feet do between them. */
export class Footsteps {
  private last: { x: number; z: number } | null = null;
  private left = false;
  private heading = 0;
  /** Where the right and the left foot last stood. */
  private readonly stood: [Step | undefined, Step | undefined] = [undefined, undefined];
  /** The foot on its way: where the furrow has got to, and the share of the way. */
  private swing: { readonly x: number; readonly z: number; readonly share: number } | null = null;
  /** The foot that is still sinking in, and how far it has. */
  private sinking: { readonly step: Step; readonly share: number; readonly marked: number } | null = null;

  public constructor(
    private readonly groundAt: (x: number, z: number) => number,
    private readonly marks: FootMarks
  ) {}

  /**
   * Whether the walker stands on the snow. Both feet mark the spot where it is first met, or landed on.
   * With the time that has gone by, marks grow as the feet move; without it they are made whole at once.
   */
  public follow({ feet, velocity, grounded }: Walker, seconds?: number): boolean {
    this.sink(seconds);
    if (!grounded || Math.abs(feet.y - this.groundAt(feet.x, feet.z)) > CONTACT) {
      this.last = null;
      this.swing = null;
      return false;
    }
    const { x, z } = feet;
    if (this.last === null) {
      this.heading = Math.hypot(velocity.x, velocity.z) > 0 ? Math.atan2(velocity.x, velocity.z) : this.heading;
      this.stood.fill(undefined);
      this.set(x, z);
      this.set(x, z);
      this.last = { x, z };
      return true;
    }
    const gone = Math.hypot(x - this.last.x, z - this.last.z);
    const stride = Math.hypot(velocity.x, velocity.z) > RUNNING ? STRIDE.run : STRIDE.walk;
    if (gone < stride) {
      if (seconds !== undefined) {
        this.pull(x, z, gone / stride);
      }
      return true;
    }
    if (gone < LEAP) {
      this.heading = Math.atan2(x - this.last.x, z - this.last.z);
      if (seconds !== undefined) {
        this.pull(x, z, 1);
      }
      this.set(x, z, seconds !== undefined);
    } else {
      this.stood.fill(undefined);
    }
    this.swing = null;
    this.last = { x, z };
    return true;
  }

  /** Where the foot whose turn it is comes down for somebody at a place. */
  private standAt(x: number, z: number, heading: number): Step {
    const aside = (this.left ? GAUGE : -GAUGE) / 2;
    return { x: x + Math.cos(heading) * aside, z: z - Math.sin(heading) * aside, heading };
  }

  /** Draw the furrow on to where the moving foot is by now. */
  private pull(x: number, z: number, share: number): void {
    const start = this.stood[this.left ? 1 : 0];
    if (start === undefined) {
      return;
    }
    const from = this.swing ?? { x: start.x, z: start.z, share: 0 };
    const goal = this.standAt(x, z, this.heading);
    const to = { x: start.x + (goal.x - start.x) * share, z: start.z + (goal.z - start.z) * share };
    if (share < 1 && (share <= from.share || Math.hypot(to.x - from.x, to.z - from.z) < SNOW_CONFIG.wade.stretch)) {
      return;
    }
    this.marks.drag({ ...to, from: { x: from.x, z: from.z }, swing: [from.share, share] });
    this.swing = { ...to, share };
  }

  /** Press the foot that came down last deeper into the snow. */
  private sink(seconds: number | undefined): void {
    if (this.sinking === null) {
      return;
    }
    const { step, share: before, marked } = this.sinking;
    const { settle, stages } = SNOW_CONFIG.wade;
    const share = seconds === undefined ? 1 : Math.min(1, before + seconds / settle);
    if (share < 1 && share - marked < 1 / stages) {
      this.sinking = { step, share, marked };
      return;
    }
    this.marks.tread({ ...step, share }, false);
    this.sinking = share < 1 ? { step, share, marked: share } : null;
  }

  /** Set down the foot whose turn it is. */
  private set(x: number, z: number, gradual = false): void {
    const foot = this.left ? 1 : 0;
    const step = this.standAt(x, z, this.heading);
    // A foot that is still sinking when the next one lands has to get to the bottom.
    this.sink(undefined);
    if (gradual) {
      const share = 1 / SNOW_CONFIG.wade.stages;
      this.marks.tread({ ...step, share }, true);
      this.sinking = { step, share, marked: share };
    } else {
      this.marks.tread({ ...step, from: this.stood[foot] }, true);
    }
    this.stood[foot] = step;
    this.left = !this.left;
  }
}
