import { MINING_CONFIG, type SwungTool } from '../config/miningConfig';

const GRAVITY = 9.81;
const STEP = 1 / 480;
/** Share of the way back at which the tool is driven forward. */
const FAR_ENOUGH = 0.93;

export interface Contact {
  /** Speed of the head as it lands, in metres per second, and the energy behind it in joules. */
  readonly speed: number;
  readonly energy: number;
}

/**
 * A heavy head on a handle, turning about the grip. It is drawn back, driven
 * into the rock, and thrown back by it; the angle is 0 where it touches.
 */
export class ToolSwing {
  private phase: 'draw' | 'drive' | 'back' | 'rest' = 'rest';
  private turned = MINING_CONFIG.swing.rest;
  private speed = 0;
  private left = 0;

  public constructor(private readonly tool: SwungTool, private readonly hardness: number) {}

  public get angle(): number {
    return this.turned;
  }

  /** Whether it has landed and is free to swing again. */
  public get ready(): boolean {
    return this.phase === 'rest';
  }

  public begin(): void {
    this.phase = 'draw';
  }

  /** Move on by some seconds; gives the contact when the head lands. */
  public advance(elapsed: number): Contact | null {
    let landed: Contact | null = null;
    this.left += elapsed;
    while (this.left >= STEP) {
      this.left -= STEP;
      landed = this.step() ?? landed;
    }
    return landed;
  }

  private step(): Contact | null {
    const { handle, rest, draw, return: back, rebound, bite } = MINING_CONFIG.swing;
    const { mass, torque, drawn } = this.tool;
    if (this.phase === 'drive') {
      const inertia = mass * handle * handle;
      this.speed -= (torque / inertia + (GRAVITY / handle) * Math.sin(this.turned)) * STEP;
      this.turned += this.speed * STEP;
      if (this.turned > 0) {
        return null;
      }
      const speed = -this.speed * handle;
      // Hard rock throws the head back; soft rock lets it in and holds it.
      this.speed *= -Math.min(0.6, rebound * this.hardness);
      this.turned = -Math.min(0.06, bite / this.hardness ** 2) / handle;
      this.phase = 'back';
      return { speed, energy: 0.5 * mass * speed * speed };
    }
    const [goal, pace] = this.phase === 'draw' ? [drawn, draw] : [rest, back];
    this.speed += ((goal - this.turned) * pace * pace - 2 * pace * this.speed) * STEP;
    this.turned += this.speed * STEP;
    if (this.phase === 'draw' && this.turned > drawn * FAR_ENOUGH) {
      this.phase = 'drive';
    } else if (this.phase === 'back' && this.turned > rest * 0.8 && Math.abs(this.speed) < 1.5) {
      this.phase = 'rest';
    }
    return null;
  }
}
