import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  resolve: {
    dedupe: ['three']
  },
  optimizeDeps: {
    include: ['three', '@dimforge/rapier3d-compat', '@sparkjsdev/spark', 'meshoptimizer'],
    // Finds its WebAssembly beside its own file.
    exclude: ['ktx2-encoder']
  },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 90_000
  }
});
