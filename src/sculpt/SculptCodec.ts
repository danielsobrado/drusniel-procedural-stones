import type { SculptLayer } from './SculptMesh';

/** Usual metres per stored step; sixteen bits then reach a little over three metres. */
const QUANTUM = 1e-4;
const LIMIT = 32767;
const CHUNK = 0x8000;

export function encodeSculpt(key: string, offsets: Float32Array): SculptLayer {
  const farthest = offsets.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const step = Math.max(QUANTUM, farthest / LIMIT);
  const steps = Int16Array.from(offsets, (value) => Math.round(value / step));
  const bytes = new Uint8Array(steps.buffer);
  let binary = '';
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return { key, offsets: btoa(binary), ...(step > QUANTUM && { step }) };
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
  const { step = QUANTUM } = layer;
  return Float32Array.from(new Int16Array(bytes.buffer), (steps) => steps * step);
}

export function isSculptLayer(value: unknown): value is SculptLayer {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { key, offsets, step } = value as Record<string, unknown>;
  const measured = step === undefined || (typeof step === 'number' && step > 0 && step < 1);
  return measured && typeof key === 'string' && typeof offsets === 'string' && /^[A-Za-z0-9+/=]*$/.test(offsets);
}
