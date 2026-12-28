/**
 * Open every built pack the way the app will and report anything broken.
 *
 *   npm run check-packs
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { decodeTerrain, sampleTerrain } from '../src/course/terrain.ts';
import type { CoursePack } from '../src/course/types.ts';
import { toNZTM } from '../src/geo/nztm.ts';
import { COURSES } from './lib/paths.ts';

const files = (await readdir(COURSES)).filter((f) => f.endsWith('.json') && f !== 'index.json' && f !== 'photos.json');
let errors = 0;
const odd: string[] = [];
const total = { holes: 0, lidar: 0, contour: 0, none: 0, bytes: 0 };
for (const file of files) {
  const text = await readFile(path.join(COURSES, file), 'utf8');
  const p = JSON.parse(text) as CoursePack;
  const fail = (m: string) => {
    errors++;
    console.error(`${p.id}: ${m}`);
  };
  total.holes += p.holes.length;
  total.bytes += text.length + (p.terrain?.bytes ?? 0);
  const ids = new Set(p.features.map((f) => f.id));
  if (ids.size !== p.features.length) fail('two features share an id');
  const holeIds = new Set(p.holes.map((h) => h.id));
  if (holeIds.size !== p.holes.length) fail('two holes share an id');
  for (const l of p.loops) for (const id of l.holeIds) if (!holeIds.has(id)) fail(`loop uses unknown hole ${id}`);
  for (const h of p.holes) {
    const links = [h.green.featureId, ...h.teeIds, ...h.bunkerIds, ...h.fairwayIds, ...h.waterIds];
    for (const id of links) if (id && !ids.has(id)) fail(`hole ${h.number} links to unknown feature ${id}`);
    if (h.line.length < 2) fail(`hole ${h.number} has no line`);
    if (h.issues.includes('length-implausible')) odd.push(`${p.name} hole ${h.number ?? '?'}: ${h.lineLengthM.toFixed(0)} m`);
  }
  if (!p.terrain) {
    total.none++;
    continue;
  }
  total[p.terrain.ground.source === 'lidar-1m' ? 'lidar' : 'contour']++;
  const t = decodeTerrain(gunzipSync(await readFile(path.join(COURSES, p.terrain.file))), p.terrain);
  for (const h of p.holes) {
    for (const [what, at, height] of [['tee', h.line[0]!, h.teeElevationM], ['green', h.green.centre, h.greenElevationM]] as const) {
      const v = sampleTerrain(t, 'ground', ...toNZTM(at));
      if (height === null || Number.isNaN(v)) fail(`hole ${h.number} ${what} has no height`);
      else if (Math.abs(v - height) > (p.terrain.resolutionM > 1 ? 4 : 1.5)) fail(`hole ${h.number} ${what} height is ${height}, terrain says ${v.toFixed(1)}`);
      if (height !== null && (height < -5 || height > 1500)) fail(`hole ${h.number} ${what} height ${height} m is impossible`);
    }
  }
}
if (odd.length) console.log(`Hole lengths worth checking on the map:\n  ${odd.join('\n  ')}`);
console.log(`${files.length} packs, ${total.holes} holes, ${(total.bytes / 1e6).toFixed(0)} MB. Ground: ${total.lidar} LiDAR, ${total.contour} rough, ${total.none} none. ${errors} problems.`);
if (errors) process.exitCode = 1;
