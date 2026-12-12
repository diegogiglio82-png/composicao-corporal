import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: '/composicao-corporal/',
  build: {
    // debug.html é só para desenvolvimento: fica fora do build
    rollupOptions: { input: resolve(import.meta.dirname, 'index.html') },
  },
});
