import type * as THREE from 'three';
import { GLTFExporter, type GLTFExporterPlugin, type GLTFWriter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { downloadBlob } from '../utils/download';

export const GLB_TYPE = 'model/gltf-binary';

/** Objects as binary glTF. */
export async function writeGlb(
  objects: readonly THREE.Object3D[],
  plugins: readonly ((writer: GLTFWriter) => GLTFExporterPlugin)[] = [],
  maxTextureSize = Infinity
): Promise<ArrayBuffer> {
  if (objects.length === 0) {
    throw new Error('Nothing to export.');
  }
  const exporter = new GLTFExporter();
  plugins.forEach((plugin) => exporter.register(plugin));
  const result = await exporter.parseAsync(objects as THREE.Object3D[], {
    binary: true,
    onlyVisible: true,
    maxTextureSize
  });
  if (!(result instanceof ArrayBuffer)) {
    throw new Error('GLB export did not produce binary output.');
  }
  return result;
}

/**
 * Export objects as binary glTF. Vertex colors survive; the GLSL growth
 * shading is approximated by the baked vertex colors and Lambert response.
 */
export async function exportGlb(objects: readonly THREE.Object3D[], filename: string): Promise<void> {
  downloadBlob(new Blob([await writeGlb(objects)], { type: GLB_TYPE }), filename);
}

export function exportPngDataUrl(dataUrl: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = dataUrl;
  anchor.download = filename;
  anchor.click();
}
