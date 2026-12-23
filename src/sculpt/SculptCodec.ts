import type { SculptLayer } from './SculptMesh';

/** Metres per stored step; sixteen bits then reach a little over three metres. */
const QUANTUM = 1e-4;
const LIMIT = 32767;
const CHUNK = 0x8000;

export function encodeSculpt(key: string, offsets: Float32Array): SculptLayer {
  const steps = Int16Array.from(offsets, (value) =>
    Math.max(-LIMIT, Math.min(LIMIT, Math.round(value / QUANTUM)))
  );
  const bytes = new Uint8Array(steps.buffer);
  let binary = '';
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return { key, offsets: btoa(binary) };
}

/** Offsets of a stored layer, or undefined when it does not fit the topology. */
export function decodeSculpt(
  layer: SculptLayer | null,
  key: string,
  vertexCount: number
): Float32Array | undefined {
  if (layer === null || layer.key !== key) {
    return undefined;
  }
  const bytes = Uint8Array.from(atob(layer.offsets), (character) => character.charCodeAt(0));
  if (bytes.length !== vertexCount * 3 * Int16Array.BYTES_PER_ELEMENT) {
    return undefined;
  }
  return Float32Array.from(new Int16Array(bytes.buffer), (step) => step * QUANTUM);
}

export function isSculptLayer(value: unknown): value is SculptLayer {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { key, offsets } = value as Record<string, unknown>;
  return typeof key === 'string' && typeof offsets === 'string' && /^[A-Za-z0-9+/=]*$/.test(offsets);
}
