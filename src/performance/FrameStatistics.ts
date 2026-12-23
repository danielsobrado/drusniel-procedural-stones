export interface FrameSummary {
  readonly average: number;
  readonly median: number;
  readonly p95: number;
  readonly p99: number;
  readonly worst: number;
}

const EMPTY: FrameSummary = { average: 0, median: 0, p95: 0, p99: 0, worst: 0 };

/** Nearest-rank percentile of an ascending list. */
export function percentile(sorted: readonly number[], share: number): number {
  const rank = Math.ceil(share * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
}

export function summarise(samples: readonly number[]): FrameSummary {
  if (samples.length === 0) {
    return EMPTY;
  }
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    average: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
    median: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    worst: sorted[sorted.length - 1]
  };
}

/** Fixed-size history that forgets its oldest sample first. */
export class SampleWindow {
  private readonly samples: number[] = [];

  public constructor(private readonly capacity: number) {}

  public push(value: number): void {
    this.samples.push(value);
    if (this.samples.length > this.capacity) {
      this.samples.shift();
    }
  }

  public values(): readonly number[] {
    return this.samples;
  }

  public clear(): void {
    this.samples.length = 0;
  }
}

export type BudgetState = 'good' | 'warning' | 'critical';

export interface Budget {
  readonly good: number;
  readonly warning: number;
}

export function rateAgainst(value: number, budget: Budget): BudgetState {
  if (value <= budget.good) {
    return 'good';
  }
  return value <= budget.warning ? 'warning' : 'critical';
}
