/** A stretch of the work between asking for a scene and seeing it, in milliseconds of `performance.now()`. */
export interface Milestone {
  /** Number of the request that the work was done for. */
  readonly request: number;
  readonly stage: 'queue' | 'build' | 'delivery' | 'unpack' | 'images' | 'textures' | 'compile' | 'stage';
  readonly from: number;
  readonly to: number;
  /** Whether the scene was a rough first look. */
  readonly draft: boolean;
}

/** Tells a benchmark where the time of a request goes. Nothing is kept, and without a listener nothing is told. */
export class Milestones {
  public listener: ((milestone: Milestone) => void) | null = null;
  private count = 0;

  public next(): number {
    this.count += 1;
    return this.count;
  }

  public record(request: number, stage: Milestone['stage'], draft: boolean, from: number, to: number = performance.now()): void {
    this.listener?.({ request, stage, draft, from, to });
  }
}
