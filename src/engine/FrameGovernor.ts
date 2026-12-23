export interface GovernorSettings {
  /** Average frame time that asks for less work, and the one that allows more. */
  readonly slowMs: number;
  readonly smoothMs: number;
  /** Longer frames are pauses, not a measure of drawing. */
  readonly pauseMs: number;
  readonly samples: number;
  readonly step: number;
  readonly smallest: number;
  /** Wait before trying a sharper picture; doubles each time that fails. */
  readonly retryMs: number;
}

/** Trades resolution for frame rate from the measured time between frames. */
export class FrameGovernor {
  private current = 1;
  private total = 0;
  private count = 0;
  private smoothFor = 0;
  private wait: number;
  private raised = false;

  public constructor(private readonly settings: GovernorSettings) {
    this.wait = settings.retryMs;
  }

  /** Share of the full resolution to draw while things move. */
  public get scale(): number {
    return this.current;
  }

  /** Add a frame; true when it is too slow even at the lowest resolution. */
  public sample(frameMs: number): boolean {
    const { slowMs, smoothMs, pauseMs, samples, step, smallest } = this.settings;
    if (frameMs > pauseMs) {
      this.restart();
      return false;
    }
    this.total += frameMs;
    this.count += 1;
    if (this.count < samples) {
      return false;
    }
    const average = this.total / this.count;
    const elapsed = this.total;
    this.restart();
    if (average > slowMs) {
      const strained = this.current <= smallest;
      this.current = Math.max(smallest, this.current * step);
      this.smoothFor = 0;
      if (this.raised) {
        this.wait *= 2;
        this.raised = false;
      }
      return strained;
    }
    this.smoothFor = average <= smoothMs ? this.smoothFor + elapsed : 0;
    if (this.current < 1 && this.smoothFor >= this.wait) {
      this.current = Math.min(1, this.current / step);
      this.smoothFor = 0;
      this.raised = true;
    }
    return false;
  }

  /** Drop unfinished measurements, after a pause or a change of scene. */
  public restart(): void {
    this.total = 0;
    this.count = 0;
  }
}
