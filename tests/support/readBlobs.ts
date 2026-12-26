/** The exporter reads its blobs the way browsers do. */
export function readBlobs(): void {
  globalThis.FileReader ??= class {
    public result: ArrayBuffer | null = null;
    public onloadend: (() => void) | null = null;
    public readAsArrayBuffer(blob: Blob): void {
      void blob.arrayBuffer().then((buffer) => {
        this.result = buffer;
        this.onloadend?.();
      });
    }
  } as unknown as typeof FileReader;
}
