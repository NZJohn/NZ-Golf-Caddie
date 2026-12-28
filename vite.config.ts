import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative, so the same build works on GitHub Pages, Cloudflare Pages or any folder.
  base: './',
  worker: { format: 'es' },
  define: { __BUILT__: JSON.stringify(new Date().toISOString()) },
  build: { target: 'es2022' },
  plugins: [
    react(),
    VitePWA({
      // Never swap the app out from under someone mid-round. They are asked first.
      // (Closing the app completely also lets a waiting version in, as browsers do.)
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // iPhones use Apple's own font. Elsewhere English and Māori need only these two files.
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese,extra}-*.woff2'],
      },
      manifest: {
        name: 'NZ Golf Caddie',
        short_name: 'Caddie',
        description: 'Pick the right club from real ball flight, wind and height.',
        lang: 'en-NZ',
        display: 'standalone',
        background_color: '#0f4a2c',
        theme_color: '#f2f2f7',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
