import { MINING_CONFIG, type SwungTool } from '../config/miningConfig';
import { DEFAULT_PHASES } from '../mining/BreakPhases';
import type { Impact } from '../mining/BreakAnimator';
import { RUBBLE_CONFIG } from '../config/rubbleConfig';

const GRAVITY = 9.81;
const STEP = 1 / 480;
/** Share of the way back at which the tool is driven forward. */
const FAR_ENOUGH = 0.93;
/** A head that went in at least this deep, in metres, sticks and has to be worked loose. */
const STICKS = 0.012;
/** Seconds that it takes for each metre, the most of them, and how far it is rocked, in radians. */
const PULL = { slow: 5, most: 0.3, rock: 0.05, rate: 34 } as const;
/** Hard rock leaves the handle ringing: turns per second, how fast that dies, and its reach in radians. */
const RING = { rate: 190, fade: 13, reach: 0.045 } as const;

/**
 * A heavy head on a handle, turning about the grip. It is drawn back, driven
 * into the rock, and thrown back by it; the angle is 0 where it touches.
 */
export class ToolSwing {
  private phase: 'draw' | 'drive' | 'stuck' | 'back' | 'rest' = 'rest';
  private turned = MINING_CONFIG.swing.rest;
  private speed = 0;
  private left = 0;
  /** Seconds since it landed, how long it sticks, and how hard it was thrown back. */
  private since = Infinity;
  private stuck = 0;
  private depth = 0;
  private thrown = 0;

  private readonly feel: SwungTool;

  public constructor(private readonly tool: string, private readonly material: string) {
    this.feel = MINING_CONFIG.tools[tool] as SwungTool;
  }

  public get angle(): number {
    return this.turned;
  }

  /** Tremble of the handle after a blow on hard rock, in radians to the side. */
  public get ringing(): number {
    return this.since > 1 ? 0 : RING.reach * this.thrown * Math.exp(-this.since * RING.fade) * Math.sin(this.since * RING.rate);
  }

  /** Whether it has landed and is free to swing again. */
  public get ready(): boolean {
    return this.phase === 'rest';
  }

  public begin(): void {
    this.phase = 'draw';
  }

  /** Move on by some seconds; gives the contact when the head lands. */
  public advance(elapsed: number): Impact | null {
    let landed: Impact | null = null;
    this.left += elapsed;
    while (this.left >= STEP) {
      this.left -= STEP;
      landed = this.step() ?? landed;
    }
    return landed;
  }

  private step(): Impact | null {
    const { handle, rest, draw, return: back } = MINING_CONFIG.swing;
    const { torque, drawn } = this.feel;
    this.since += STEP;
    if (this.phase === 'stuck') {
      // Rocked to and fro, wider each time, until the rock lets go.
      const share = this.since / this.stuck;
      this.turned = this.depth * (1 - share * 0.6) + PULL.rock * share * Math.max(0, Math.sin(this.since * PULL.rate));
      if (share >= 1) {
        this.phase = 'back';
        this.speed = 2.2;
      }
      return null;
    }
    if (this.phase === 'drive') {
      const inertia = RUBBLE_CONFIG.tools[this.tool].mass * handle * handle;
      this.speed -= (torque / inertia + (GRAVITY / handle) * Math.sin(this.turned)) * STEP;
      this.turned += this.speed * STEP;
      if (this.turned > 0) {
        return null;
      }
      // Hard rock throws the head back; soft rock lets it in and holds it.
      const impact = DEFAULT_PHASES.contact(this.tool, this.material, -this.speed * handle);
      this.speed *= -impact.rebound;
      this.turned = -impact.bite / handle;
      this.since = 0;
      this.depth = this.turned;
      this.thrown = impact.bite > STICKS ? 0 : impact.rebound / 0.34;
      this.stuck = Math.min(PULL.most, impact.bite * PULL.slow);
      this.phase = impact.bite > STICKS ? 'stuck' : 'back';
      return impact;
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
