import * as THREE from 'three';
import type { CapsuleShape, CollisionWorld } from './CollisionWorld';

const COYOTE_TIME = 0.08;
const SNAP_SHARE = 0.7;
const PROBE_STEP = 0.02;
const STEP_ADVANCE = 0.12;
const BLOCKED_SHARE = 0.5;
const GROUND_PRESS = -1;

export interface WalkerSettings extends CapsuleShape {
  readonly walkSpeed: number;
  readonly runSpeed: number;
  readonly acceleration: number;
  readonly airControl: number;
  readonly gravity: number;
  readonly jumpHeight: number;
  readonly stepHeight: number;
  /** Degrees. */
  readonly maxSlope: number;
  readonly substep: number;
}

export interface WalkerInput {
  /** World-space direction with length up to one. */
  readonly x: number;
  readonly z: number;
  readonly run: boolean;
  readonly jump: boolean;
}

/** Capsule walker with step climbing, slope limits and ground snapping. */
export class WalkerBody {
  public readonly feet = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();
  public grounded = false;
  /** Degrees under the feet at the last supporting contact. */
  public slope = 0;

  private airTime = 0;
  private readonly before = new THREE.Vector3();
  private readonly trial = new THREE.Vector3();
  private readonly minimumSupportY: number;

  public constructor(
    private readonly world: CollisionWorld,
    public readonly settings: WalkerSettings
  ) {
    this.minimumSupportY = Math.cos(THREE.MathUtils.degToRad(settings.maxSlope));
  }

  public teleport(x: number, y: number, z: number): void {
    this.feet.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.airTime = 0;
  }

  public update(delta: number, input: WalkerInput): void {
    const steps = Math.max(1, Math.ceil(delta / this.settings.substep));
    for (let step = 0; step < steps; step += 1) {
      this.advance(delta / steps, input, step === 0 && input.jump);
    }
  }

  private advance(delta: number, input: WalkerInput, jump: boolean): void {
    const { settings, velocity, feet } = this;
    const speed = input.run ? settings.runSpeed : settings.walkSpeed;
    const change = settings.acceleration * (this.grounded ? 1 : settings.airControl) * delta;
    const wantedX = input.x * speed - velocity.x;
    const wantedZ = input.z * speed - velocity.z;
    const wanted = Math.hypot(wantedX, wantedZ);
    if (wanted > 0) {
      const share = Math.min(1, change / wanted);
      velocity.x += wantedX * share;
      velocity.z += wantedZ * share;
    }

    const canJump = this.grounded || this.airTime < COYOTE_TIME;
    const jumping = jump && canJump;
    if (jumping) {
      velocity.y = Math.sqrt(2 * settings.gravity * settings.jumpHeight);
      this.airTime = COYOTE_TIME;
    } else if (this.grounded) {
      velocity.y = GROUND_PRESS;
    } else {
      velocity.y -= settings.gravity * delta;
    }

    const wasGrounded = this.grounded && !jumping;
    this.before.copy(feet);
    feet.addScaledVector(velocity, delta);
    const contact = this.world.resolve(feet, settings, this.minimumSupportY);
    this.grounded = contact.standing && velocity.y <= 0;
    if (contact.standing) {
      this.setSlope(contact.supportY);
    }

    if (wasGrounded) {
      this.climbStep(delta);
      if (!this.grounded) {
        this.snapDown();
      }
    } else if (velocity.y > 0 && feet.y < this.before.y + velocity.y * delta * BLOCKED_SHARE) {
      velocity.y = 0;
    }
    this.airTime = this.grounded ? 0 : this.airTime + delta;
  }

  private setSlope(supportY: number): void {
    this.slope = THREE.MathUtils.radToDeg(Math.acos(Math.min(1, supportY)));
  }

  /** Lift over a low obstacle when walking into it made too little progress. */
  private climbStep(delta: number): void {
    const { velocity, feet, settings } = this;
    const speed = Math.hypot(velocity.x, velocity.z);
    const wanted = speed * delta;
    const progress =
      wanted === 0
        ? 0
        : ((feet.x - this.before.x) * velocity.x + (feet.z - this.before.z) * velocity.z) / speed;
    if (wanted < 1e-5 || progress > wanted * BLOCKED_SHARE) {
      return;
    }
    this.trial.set(
      this.before.x + (velocity.x / speed) * STEP_ADVANCE,
      this.before.y + settings.stepHeight,
      this.before.z + (velocity.z / speed) * STEP_ADVANCE
    );
    if (this.world.overlaps(this.trial, settings)) {
      return;
    }
    if (this.lower(this.trial, settings.stepHeight)) {
      feet.copy(this.trial);
      this.grounded = true;
    }
  }

  /** Follow the ground down small drops instead of launching off them. */
  private snapDown(): void {
    this.trial.copy(this.feet);
    if (this.lower(this.trial, this.settings.stepHeight * SNAP_SHARE)) {
      this.feet.copy(this.trial);
      this.grounded = true;
    }
  }

  private lower(position: THREE.Vector3, reach: number): boolean {
    for (let travelled = 0; travelled <= reach; travelled += PROBE_STEP) {
      position.y -= PROBE_STEP;
      if (this.world.overlaps(position, this.settings)) {
        const contact = this.world.resolve(position, this.settings, this.minimumSupportY);
        if (contact.standing) {
          this.setSlope(contact.supportY);
        }
        return contact.standing;
      }
    }
    return false;
  }
}
