/**
 * Build offline course packs by name: holes and features from OpenStreetMap, ground and tree
 * heights from LINZ LiDAR.
 *
 *   npm run build-course -- wanaka
 *   npm run build-course -- "Otago Golf Club" --refresh
 */
import { wantsRefresh } from './lib/args.ts';
import { buildFacilities, type Facility } from './lib/facilities.ts';
import { nzCourses, sceneryQuery } from './lib/nz.ts';
import { overpass } from './lib/overpass.ts';
import { packArea, writePack } from './lib/pack.ts';
import { COURSE_REPORTS } from './lib/paths.ts';

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function pick(facilities: Facility[], query: string): Facility {
  const q = plain(query);
  const exact = facilities.filter((f) => f.slug === q || plain(f.name) === q || f.osmIds.includes(query));
  const hits = exact.length ? exact : facilities.filter((f) => plain(f.name).includes(q));
  if (hits.length === 1) return hits[0]!;
  if (!hits.length) throw new Error(`No NZ course matches "${query}". Look up course_id in reports/nz-courses.csv.`);
  throw new Error(`"${query}" matches several courses. Use one of these ids:\n  ${hits.map((h) => `${h.slug}  (${h.name})`).join('\n  ')}`);
}

const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!names.length) {
  console.error('Usage: npm run build-course -- "<course name or id>" [more courses] [--refresh]');
  process.exit(1);
}
const facilities = buildFacilities((await nzCourses(false)).elements);
for (const f of names.map((n) => pick(facilities, n))) {
  if (f.pointOnly) throw new Error(`${f.name} is only a dot in OpenStreetMap, so there is no area to build.`);
  console.log(`${f.name} (${f.slug})`);
  const osm = await overpass(`course-${f.slug}`, sceneryQuery([packArea(f).box], true), wantsRefresh());
  const p = await writePack(f, facilities, osm.elements, osm.osm3s.timestamp_osm_base, { freshTerrain: wantsRefresh(), reports: COURSE_REPORTS });
  console.log(`  ${p.holes} holes, ${(p.bytes / 1024).toFixed(0)} KB. See reports/courses/${f.slug}.md and .html`);
}
