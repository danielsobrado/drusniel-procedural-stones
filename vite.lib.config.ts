import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const THIRD_PARTY = [['three-mesh-bvh', 'LICENSE'], ['meshoptimizer', 'LICENSE.md']] as const;

/** Ships the licences of the code that ends up in the chunks. */
function thirdPartyLicences(): Plugin {
  return {
    name: 'third-party-licences',
    generateBundle() {
      const licences = THIRD_PARTY.map(([name, file]) => {
        return `${name}\n\n${readFileSync(new URL(`./node_modules/${name}/${file}`, import.meta.url), 'utf8')}`;
      });
      this.emitFile({
        type: 'asset',
        fileName: 'THIRD_PARTY_LICENSES.txt',
        source: licences.join('\n\n')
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
        webgpu: fileURLToPath(new URL('./src/library/webgpu/index.ts', import.meta.url)),
        pack: fileURLToPath(new URL('./src/pack/index.ts', import.meta.url)),
        'pack-worker': fileURLToPath(new URL('./src/pack/packWorker.ts', import.meta.url)),
        presets: fileURLToPath(new URL('./src/library/presets.ts', import.meta.url)),
        collision: fileURLToPath(new URL('./src/library/collision.ts', import.meta.url)),
        mining: fileURLToPath(new URL('./src/mining/index.ts', import.meta.url)),
        'mining-webgpu': fileURLToPath(new URL('./src/library/webgpu/mining/index.ts', import.meta.url)),
        splats: fileURLToPath(new URL('./src/splats/index.ts', import.meta.url)),
        physics: fileURLToPath(new URL('./src/mining/physics/index.ts', import.meta.url)),
        worker: fileURLToPath(new URL('./src/library/worker.ts', import.meta.url))
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`
    },
    rolldownOptions: {
      external: ['three', 'three/tsl', 'three/webgpu', '@dimforge/rapier3d-compat']
    }
  }
});
