/**
 * Builds the app into e2e/.dist, then serves it the way GitHub Pages will: under a folder, and with a real 404 for a missing
 * file. (`vite preview` answers a missing file with the app page, which would hide a lost icon.)
 */
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { BASE, PORT } from './site.ts';

const ROOT = fileURLToPath(new URL('./.dist', import.meta.url));
const DATA = fileURLToPath(new URL('../data', import.meta.url));
/** Real photos of three courses, kept in git for the tests. The rest are too big, see `publish-photos.ts`. */
const FEW_PHOTOS = fileURLToPath(new URL('./photos', import.meta.url));
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

/** Vite allows one build of a project at a time, so if another is running, wait for it. */
async function build(): Promise<void> {
  const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
  for (let tries = 1; ; tries++) {
    const run = spawnSync(process.execPath, [vite, 'build', '--outDir', 'e2e/.dist', '--emptyOutDir'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', env: { ...process.env, SKIP_COURSES: '1' } });
    if (run.status === 0) return;
    const busy = /another Vite build process/i.test(run.stdout + run.stderr);
    if (!busy || tries === 10) throw new Error(`The build failed.\n${run.stdout}${run.stderr}`);
    await wait(2000);
  }
}
// Set E2E_SKIP_BUILD to test the last build again without making a new one.
if (!process.env.E2E_SKIP_BUILD) await build();

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  if (path === BASE.slice(0, -1)) {
    res.writeHead(301, { location: BASE }).end();
    return;
  }
  let file = path.startsWith(BASE) ? normalize(join(ROOT, path.slice(BASE.length))) : '';
  if (file && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  // Course files are served from where they are, so the tests don't copy them all.
  if (/^(courses|photos)\//.test(path.slice(BASE.length))) file = normalize(join(DATA, path.slice(BASE.length)));
  if (path.slice(BASE.length).startsWith('photos/') && !existsSync(file)) file = normalize(join(FEW_PHOTOS, path.slice(BASE.length + 'photos/'.length)));
  if (![ROOT, join(DATA, 'courses'), join(DATA, 'photos'), FEW_PHOTOS].some((d) => file.startsWith(d + sep)) || !existsSync(file)) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
  createReadStream(file).pipe(res);
}).listen(PORT, 'localhost', () => console.log(`Serving the build at http://localhost:${PORT}${BASE}`));
