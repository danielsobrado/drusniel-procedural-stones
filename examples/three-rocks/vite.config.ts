import { defineConfig } from 'vite';

export default defineConfig({
  // The linked package lies outside this folder.
  server: { fs: { allow: ['../..'] } }
});
