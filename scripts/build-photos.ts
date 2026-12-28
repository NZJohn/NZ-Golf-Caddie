/**
 * Aerial photo of each course, one file each, into `data/photos` (too big for git, see `publish-photos.ts`).
 *
 *   npm run build-photos                         every course that has no photo yet
 *   npm run build-photos -- wanaka-golf-club     just this one, again
 *   npm run build-photos -- --refresh            every course again, with the newest photos LINZ has
 *
 * Needs no key. Safe to stop and run again: finished courses are kept. Which photos to use for each course is saved in
 * `scripts/photo-sets.json`.
 */
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readPhoto, writePhoto } from '../src/course/photo.ts';
import type { PhotoSummary } from '../src/course/provider.ts';
import type { CoursePack } from '../src/course/types.ts';
import { wantsRefresh } from './lib/args.ts';
import { COURSES, PHOTOS } from './lib/paths.ts';
import { PHOTO_INDEX, photoIndex, photoVersion } from './lib/photo-files.ts';
import { chooseSets, readSets } from './lib/photo-sets.ts';
import { CLOSE, drawCourse, LOWEST, pixelM, traffic } from './lib/photos.ts';
import { pool } from './lib/pool.ts';

const asked = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const refresh = wantsRefresh();

const ids = (await readdir(COURSES)).filter((f) => f.endsWith('.json') && !['index.json', 'photos.json'].includes(f)).map((f) => f.slice(0, -5));
const unknown = asked.filter((id) => !ids.includes(id));
if (unknown.length) {
  console.error(`No course called ${unknown.join(', ')}. The names are the files in data/courses, without .json.`);
  process.exit(1);
}
const load = async (id: string) => JSON.parse(await readFile(path.join(COURSES, `${id}.json`), 'utf8')) as CoursePack;
const index = await photoIndex().catch((): Record<string, PhotoSummary> => ({}));
const summary = (bytes: Uint8Array): PhotoSummary => {
  const { year, detailM } = readPhoto(bytes).meta;
  return { version: photoVersion(bytes), bytes: bytes.length, year, detailM };
};
const save = () => {
  const rows = ids.filter((id) => index[id]).map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(index[id])}`);
  return writeFile(PHOTO_INDEX, `{\n${rows.join(',\n')}\n}\n`, 'utf8');
};
await mkdir(PHOTOS, { recursive: true });

const todo: string[] = [];
for (const id of asked.length ? asked : ids) {
  const old = asked.length || refresh ? null : await readFile(path.join(PHOTOS, `${id}.photo`)).catch(() => null);
  if (old) index[id] = summary(old);
  else todo.push(id);
}
await save();

let sets = await readSets().catch(() => null);
const unchosen = refresh ? todo : todo.filter((id) => !sets?.courses[id]);
if (unchosen.length) {
  console.log(`Choosing photos for ${unchosen.length} courses`);
  sets = await chooseSets(await Promise.all(unchosen.map(load)), refresh);
}

const years = (from: string, to: string) => (from.slice(0, 4) === to.slice(0, 4) ? to.slice(0, 4) : `${from.slice(0, 4)}-${to.slice(0, 4)}`);
let done = 0;
let saving = Promise.resolve();
const failed: string[] = [];
// Two at a time: one can download while the other is drawn.
await pool(todo, 2, async (id) => {
  try {
    const p = await load(id);
    const wanted = sets!.courses[id]!.map((s) => ({ id: s, ...sets!.sets[s]! }));
    if (!wanted.length) {
      console.log(`  ${++done}/${todo.length} ${p.name}: LINZ has no photo here`);
      return;
    }
    const { tiles, used, missing } = await drawCourse(p, wanted);
    const from = used.map((u) => wanted.find((w) => w.id === u.id)!);
    const main = from[used.findIndex((u) => u.share === Math.max(...used.map((x) => x.share)))]!;
    const owners = [...new Set(from.flatMap((s) => s.by))].filter((n) => !/Land Information New Zealand/.test(n));
    const bytes = writePhoto(
      {
        minZoom: LOWEST,
        maxZoom: tiles.at(-1)!.z,
        year: years(main.from, main.to),
        sets: from.map((s) => s.title),
        detailM: Number(Math.max(main.detailM, pixelM(tiles.at(-1)!.z, p.centre[1])).toFixed(2)),
        attribution: `Photo ${years(main.from, main.to)}: LINZ${owners.map((n) => `, ${n}`).join('')}, CC BY 4.0`,
      },
      tiles,
    );
    // Written beside and then renamed, so stopping halfway never leaves half a file.
    const file = path.join(PHOTOS, `${id}.photo`);
    await writeFile(`${file}.part`, bytes);
    await rename(`${file}.part`, file);
    index[id] = summary(bytes);
    await (saving = saving.then(save));
    const gaps = missing > 0.001 ? `, ${(missing * 100).toFixed(1)}% NOT COVERED` : '';
    console.log(`  ${++done}/${todo.length} ${p.name}: ${(bytes.length / 1e6).toFixed(2)} MB, ${tiles.length} tiles, zoom ${CLOSE}: ${tiles.filter((t) => t.z === CLOSE).length}, ${used.map((u) => `${u.id} ${(u.share * 100).toFixed(0)}%`).join(' + ')}${gaps}`);
  } catch (e) {
    failed.push(id);
    console.error(`  FAILED ${id}: ${(e as Error).message}`);
  }
});

const all = Object.values(index);
const total = all.reduce((s, x) => s + x.bytes, 0);
console.log(`${all.length} of ${ids.length} courses have a photo: ${(total / 1e6).toFixed(0)} MB, ${(total / 1e6 / Math.max(1, all.length)).toFixed(2)} MB on average, ${(Math.max(0, ...all.map((x) => x.bytes)) / 1e6).toFixed(2)} MB at most. Read ${(traffic.bytes / 1e6).toFixed(0)} MB in ${traffic.requests} requests.`);
if (failed.length) {
  console.error(`${failed.length} failed. Run the same command again to retry them.`);
  process.exitCode = 1;
}
