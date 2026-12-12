import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolve } from 'node:path';

export default defineConfig({
  base: '/composicao-corporal/',
  build: {
    // debug.html é só para desenvolvimento: fica fora do build
    rollupOptions: { input: resolve(import.meta.dirname, 'index.html') },
  },
  plugins: [
    VitePWA({
      // Versão nova só entra quando o usuário toca em "Atualizar" (src/pwa.ts).
      registerType: 'prompt',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'Composição Corporal',
        short_name: 'Gordura %',
        description: 'Estimativa de gordura corporal por fotos, 100% no seu celular.',
        lang: 'pt-BR',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/composicao-corporal/',
        scope: '/composicao-corporal/',
        theme_color: '#0d9488',
        background_color: '#0d9488',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        // debug.html não entra no build; modelos e wasm precisam estar no precache para uso offline
        globPatterns: ['**/*.{js,css,html,png,wasm,task}'],
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024,
      },
    }),
  ],
});
