import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/** Ships the licence of the ray casting code that ends up in the dressing chunk. */
function thirdPartyLicences(): Plugin {
  return {
    name: 'third-party-licences',
    generateBundle() {
      const licence = readFileSync(
        new URL('./node_modules/three-mesh-bvh/LICENSE', import.meta.url),
        'utf8'
      );
      this.emitFile({
        type: 'asset',
        fileName: 'THIRD_PARTY_LICENSES.txt',
        source: `three-mesh-bvh\n\n${licence}`
      });
    }
  };
}

export default defineConfig({
  publicDir: false,
  plugins: [thirdPartyLicences()],
  build: {
    outDir: 'package-dist',
    emptyOutDir: true,
    lib: {
      entry: {
        index: fileURLToPath(new URL('./src/library/index.ts', import.meta.url)),
        three: fileURLToPath(new URL('./src/library/three/index.ts', import.meta.url)),
        presets: fileURLToPath(new URL('./src/library/presets.ts', import.meta.url)),
        collision: fileURLToPath(new URL('./src/library/collision.ts', import.meta.url)),
        mining: fileURLToPath(new URL('./src/mining/index.ts', import.meta.url)),
        splats: fileURLToPath(new URL('./src/splats/index.ts', import.meta.url)),
        physics: fileURLToPath(new URL('./src/mining/physics/index.ts', import.meta.url)),
        worker: fileURLToPath(new URL('./src/library/worker.ts', import.meta.url))
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`
    },
    rolldownOptions: {
      external: ['three', '@dimforge/rapier3d-compat']
    }
  }
});
