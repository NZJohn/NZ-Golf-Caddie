import react from '@vitejs/plugin-react';
import { cpSync, createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, minify, transformWithOxc, type Connect, type Plugin } from 'vite';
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

/** Writes the crash screen into the page itself, so that it is there when nothing else is. In plain words that older browsers know too. */
function rescue(): Plugin {
  const file = fileURLToPath(new URL('./src/rescue.ts', import.meta.url));
  return {
    name: 'rescue',
    transformIndexHtml: async (html) => {
      const { code } = await transformWithOxc(readFileSync(file, 'utf8'), file, { target: 'es2018', sourcemap: false });
      const small = await minify('rescue.js', code, { compress: { target: 'es2018' }, mangle: true });
      if (!html.includes('/* rescue */') || /<\/script/i.test(small.code)) throw new Error('The crash screen has nowhere to go in index.html.');
      return html.replace('/* rescue */', () => small.code);
    },
  };
}

export default defineConfig({
  // Relative, so the same build works on GitHub Pages, Cloudflare Pages or any folder.
  base: './',
  worker: { format: 'es' },
  define: { __BUILT__: JSON.stringify(new Date().toISOString()) },
  build: {
    target: 'es2022',
    rolldownOptions: {
      output: {
        // Libraries change far less often than the app. In files of their own, an update doesn't fetch them again.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'database', test: /node_modules[\\/]dexie/ },
            { name: 'map-library', test: /node_modules[\\/]maplibre-gl[\\/].*\.m?js$/ },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    rescue(),
    courseFiles(),
    VitePWA({
      // Never swap the app out from under someone mid-round. They are asked first.
      // (Closing the app completely also lets a waiting version in, as browsers do.)
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}'],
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
  // Some fly hundreds of shots over real ground. On a busy machine that takes a while and isn't a fault.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20_000 },
} as Parameters<typeof defineConfig>[0]);
