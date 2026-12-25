import type { Step } from './layTracks';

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

/** Turns the way somebody walks into steps, left and right in turn. */
export class Footsteps {
  private last: { x: number; z: number } | null = null;
  private left = false;
  private heading = 0;
  /** Where the right and the left foot last stood. */
  private readonly stood: [Step | undefined, Step | undefined] = [undefined, undefined];

  public constructor(
    private readonly groundAt: (x: number, z: number) => number,
    private readonly tread: (step: Step) => void
  ) {}

  /** Whether the walker stands on the snow. Both feet mark the spot where it is first met, or landed on. */
  public follow({ feet, velocity, grounded }: Walker): boolean {
    if (!grounded || Math.abs(feet.y - this.groundAt(feet.x, feet.z)) > CONTACT) {
      this.last = null;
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
    const speed = Math.hypot(velocity.x, velocity.z);
    if (gone < (speed > RUNNING ? STRIDE.run : STRIDE.walk)) {
      return true;
    }
    if (gone < LEAP) {
      this.heading = Math.atan2(x - this.last.x, z - this.last.z);
      this.set(x, z);
    } else {
      this.stood.fill(undefined);
    }
    this.last = { x, z };
    return true;
  }

  /** Set down the foot whose turn it is. */
  private set(x: number, z: number): void {
    const { heading } = this;
    const aside = (this.left ? GAUGE : -GAUGE) / 2;
    const foot = this.left ? 1 : 0;
    const step = { x: x + Math.cos(heading) * aside, z: z - Math.sin(heading) * aside, heading };
    this.tread({ ...step, from: this.stood[foot] });
    this.stood[foot] = step;
    this.left = !this.left;
  }
}
