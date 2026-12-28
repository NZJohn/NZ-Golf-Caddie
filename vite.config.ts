import react from '@vitejs/plugin-react';
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Connect, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const DATA = fileURLToPath(new URL('./data', import.meta.url));
const DIRS = ['courses', 'photos'];

/**
 * Puts the course files next to the app. `npm run dev` and `npm run preview` serve them from `data`.
 * SKIP_COURSES leaves them out of a build, for tests that serve them another way.
 */
function courseFiles(): Plugin {
  const serve = (dir: string): Connect.NextHandleFunction => (req, res) => {
    const file = normalize(join(DATA, dir, decodeURIComponent((req.url ?? '').split('?')[0]!)));
    // A real "not found", as on the web. Otherwise a missing photo would be answered with the app's own page.
    if (!file.startsWith(join(DATA, dir) + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('content-type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    res.setHeader('content-length', statSync(file).size);
    createReadStream(file).pipe(res);
  };
  const serveAll = (server: { middlewares: Connect.Server }): void => {
    for (const dir of DIRS) server.middlewares.use(`/${dir}`, serve(dir));
  };
  let out = 'dist';
  return {
    name: 'course-files',
    configResolved: (c) => {
      out = c.build.outDir;
    },
    configureServer: serveAll,
    configurePreviewServer: serveAll,
    closeBundle() {
      if (process.env.SKIP_COURSES) return;
      for (const dir of DIRS) if (existsSync(join(DATA, dir))) cpSync(join(DATA, dir), join(out, dir), { recursive: true });
    },
  };
}

export default defineConfig({
  // Relative, so the same build works on GitHub Pages, Cloudflare Pages or any folder.
  base: './',
  worker: { format: 'es' },
  define: { __BUILT__: JSON.stringify(new Date().toISOString()) },
  build: { target: 'es2022' },
  plugins: [
    react(),
    courseFiles(),
    VitePWA({
      // Never swap the app out from under someone mid-round. They are asked first.
      // (Closing the app completely also lets a waiting version in, as browsers do.)
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}'],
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
