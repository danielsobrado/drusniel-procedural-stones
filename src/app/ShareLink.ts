import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { isCameraView, type CameraView, type ProjectState } from './ProjectState';

const HASH_KEY = '#stone=';
const CHUNK = 0x8000;

export interface SharedProject {
  /** Unchecked project data; pass it through `normalizeProject`. */
  readonly project: unknown;
  readonly camera?: CameraView;
}

async function transform(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream
): Promise<Uint8Array<ArrayBuffer>> {
  const result = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(result).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/** A link that opens this project; throws when it would be too long to send. */
export async function createShareLink(
  page: string,
  project: ProjectState,
  camera: CameraView
): Promise<string> {
  const shared: SharedProject = {
    project: { ...project, sculpt: { ...project.sculpt, active: false } },
    camera
  };
  const text = new TextEncoder().encode(JSON.stringify(shared));
  const data = toBase64Url(await transform(text, new CompressionStream('deflate-raw')));
  if (data.length > INTERFACE_CONFIG.limits.shareLink) {
    throw new Error('Too much sculpting for a link. Save the project as a file instead.');
  }
  return `${page.split('#')[0]}${HASH_KEY}${data}`;
}

/** The project in a link's hash, or null when the hash holds none. */
export async function readShareLink(hash: string): Promise<SharedProject | null> {
  if (!hash.startsWith(HASH_KEY)) {
    return null;
  }
  const packed = fromBase64Url(hash.slice(HASH_KEY.length));
  const bytes = await transform(packed, new DecompressionStream('deflate-raw'));
  const shared = JSON.parse(new TextDecoder().decode(bytes)) as SharedProject;
  if (typeof shared.project !== 'object' || shared.project === null) {
    throw new Error('The link holds no project.');
  }
  return {
    project: shared.project,
    camera: isCameraView(shared.camera) ? shared.camera : undefined
  };
}
