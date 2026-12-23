interface TimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

const NANOSECONDS = 1e6;
const MAX_PENDING = 4;

/** Asynchronous GPU timing; results arrive a few frames late, where supported. */
export class GpuTimer {
  private readonly extension: TimerExtension | null;
  private readonly pending: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;

  public constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly onResult: (milliseconds: number) => void
  ) {
    this.extension = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  }

  public get supported(): boolean {
    return this.extension !== null;
  }

  public begin(): void {
    if (this.extension === null || this.pending.length >= MAX_PENDING) {
      return;
    }
    this.active = this.gl.createQuery();
    if (this.active !== null) {
      this.gl.beginQuery(this.extension.TIME_ELAPSED_EXT, this.active);
    }
  }

  public end(): void {
    if (this.extension === null) {
      return;
    }
    if (this.active !== null) {
      this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);
      this.pending.push(this.active);
      this.active = null;
    }
    this.collect(this.extension);
  }

  private collect(extension: TimerExtension): void {
    const { gl } = this;
    const [query] = this.pending;
    if (query === undefined || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      return;
    }
    this.pending.shift();
    if (!gl.getParameter(extension.GPU_DISJOINT_EXT)) {
      this.onResult(gl.getQueryParameter(query, gl.QUERY_RESULT) / NANOSECONDS);
    }
    gl.deleteQuery(query);
  }
}
