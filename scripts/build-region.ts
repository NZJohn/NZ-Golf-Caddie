/**
 * Build packs for every course in a region, then an index of what was built.
 *
 *   npm run build-region -- south-island
 *   npm run build-region -- south-island --refresh
 *
 * Safe to stop and run again: downloads and terrain already on disk are reused.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CoursePack } from '../src/course/types.ts';
import type { LngLat } from '../src/geo/geo.ts';
import { wantsRefresh } from './lib/args.ts';
import { buildFacilities, notARegularCourse, type Facility } from './lib/facilities.ts';
import { nzCourses, nzGolfFeatures, sceneryQuery } from './lib/nz.ts';
import { overpass, type OsmElement } from './lib/overpass.ts';
import { packArea, writePack } from './lib/pack.ts';
import { COURSE_REPORTS, COURSES, REPORTS } from './lib/paths.ts';
import { pool } from './lib/pool.ts';
import { packVersion } from './lib/version.ts';

/** Cook Strait is the only gap: every North Island course south of 40.4°S is east of 174.5°E. */
const REGIONS: Record<string, (p: LngLat) => boolean> = {
  'south-island': ([lng, lat]) => lat < -40.4 && lng > 166 && lng < 174.5,
  'north-island': ([lng, lat]) => lng > 172 && (lat >= -40.4 || lng >= 174.5),
};
const BATCH = 12;

const name = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '';
const inRegion = REGIONS[name];
if (!inRegion) {
  console.error(`Usage: npm run build-region -- <${Object.keys(REGIONS).join(' | ')}> [--refresh]`);
  process.exit(1);
}
const refresh = wantsRefresh();
const facilities = buildFacilities((await nzCourses(refresh)).elements);
const golf = await nzGolfFeatures(refresh);
const wanted = facilities.filter((f) => inRegion(f.centre));
const skipped = wanted.flatMap((f) => {
  const why = notARegularCourse(f) ?? (f.pointOnly ? 'only a dot on the map, no outline' : null);
  return why ? [{ f, why }] : [];
});
const todo = wanted.filter((f) => !skipped.some((s) => s.f === f)).sort((a, b) => a.centre[1] - b.centre[1]);
console.log(`${name}: ${todo.length} courses to build, ${skipped.length} skipped`);

const batches: Facility[][] = [];
for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
const failed: { f: Facility; why: string }[] = [];
let done = 0;
let building: Promise<void> = Promise.resolve();
for (const [i, batch] of batches.entries()) {
  const osm = await overpass(`${name}-scenery-${i + 1}`, sceneryQuery(batch.map((f) => packArea(f).box), false), refresh);
  const elements: OsmElement[] = [...golf.elements, ...osm.elements.filter((e) => !e.tags?.golf)];
  // Fetch the next batch while this one is being built.
  await building;
  building = pool(batch, 6, async (f) => {
    try {
      const p = await writePack(f, facilities, elements, osm.osm3s.timestamp_osm_base, { freshTerrain: refresh, reports: COURSE_REPORTS });
      console.log(`  ${++done}/${todo.length} ${p.name}: ${p.holes} holes, ${(p.bytes / 1024).toFixed(0)} KB${p.ground === 'lidar-1m' ? '' : `, ground: ${p.ground ?? 'none'}`}`);
    } catch (e) {
      failed.push({ f, why: (e as Error).message });
      console.error(`  FAILED ${f.name}: ${(e as Error).message}`);
    }
  }).then(() => undefined);
}
await building;

// Index of every pack on disk, for the app's course list.
const packs = await Promise.all(
  (await readdir(COURSES)).filter((n) => n.endsWith('.json') && !['index.json', 'photos.json'].includes(n)).map(async (n) => {
    const text = await readFile(path.join(COURSES, n));
    const p = JSON.parse(text.toString('utf8')) as CoursePack;
    return { p, size: text.length, version: packVersion(p, p.terrain && (await readFile(path.join(COURSES, p.terrain.file)))) };
  }),
);
const has = (h: CoursePack['holes'][number], issue: string) => !h.issues.some((x) => x === issue);
const index = packs
  .map(({ p, size, version }) => ({
    id: p.id,
    name: p.name,
    area: p.terrain?.ground.surveys[0]?.replace(/ \(.*/, '') ?? null,
    centre: p.centre,
    holes: p.holes.length,
    numbered: p.holes.filter((h) => h.number !== null).length,
    withPar: p.holes.filter((h) => has(h, 'no-par')).length,
    withStrokeIndex: p.holes.filter((h) => has(h, 'no-stroke-index')).length,
    withGreen: p.holes.filter((h) => h.green.featureId !== null).length,
    bunkers: p.features.filter((f) => f.kind === 'bunker').length,
    ground: p.terrain?.ground.source ?? null,
    treeHeights: !!p.terrain?.canopy,
    version,
    bytes: size + (p.terrain?.bytes ?? 0),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
await writeFile(path.join(COURSES, 'index.json'), JSON.stringify(index), 'utf8');

const mine = index.filter((x) => todo.some((f) => f.slug === x.id));
const cell = (n: number, of: number) => (of === 0 ? 'none' : n === of ? 'all' : n === 0 ? 'missing' : `${n} of ${of}`);
await writeFile(
  path.join(REPORTS, `${name}.md`),
  `# ${name.replace(/(^|-)(\w)/g, (_, a: string, b: string) => (a ? ' ' : '') + b.toUpperCase())} course packs

${mine.length} of ${wanted.length} entries built, ${(mine.reduce((s, x) => s + x.bytes, 0) / 1e6).toFixed(0)} MB in total. Each name links to a map to check, and its gap report has the same name ending in \`.md\`.

| Course | Holes | Par | Stroke index | Green outlines | Bunkers | Elevation |
|---|---|---|---|---|---|---|
${mine
  .map((x) => `| [${x.name}](courses/${x.id}.html) | ${x.holes} | ${cell(x.withPar, x.holes)} | ${cell(x.withStrokeIndex, x.holes)} | ${cell(x.withGreen, x.holes)} | ${x.bunkers || 'not mapped'} | ${x.ground === 'lidar-1m' ? 'LiDAR' : x.ground ? '**rough (no LiDAR)**' : '**none**'} |`)
  .join('\n')}

## Not built

${[...skipped, ...failed].map(({ f, why }) => `- ${f.name || 'Unnamed'}: ${why}`).join('\n') || 'None.'}
`,
  'utf8',
);
console.log(`Built ${mine.length}, skipped ${skipped.length}, failed ${failed.length}. See reports/${name}.md`);
if (failed.length) process.exitCode = 1;
