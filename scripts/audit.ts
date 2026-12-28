/**
 * Phase 0 audit: every NZ golf course in OpenStreetMap, how completely it is mapped, and
 * whether LINZ LiDAR covers it.
 *
 *   npm run audit              use cached downloads if present
 *   npm run audit -- --refresh fetch OpenStreetMap again
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Hole } from '../src/course/types.ts';
import { boxOf, localFrame, pointInPolygon, type XY } from '../src/geo/geo.ts';
import { toNZTM } from '../src/geo/nztm.ts';
import {
  assignToFacilities,
  buildFacilities,
  golfFeatures,
  notARegularCourse,
  type Facility,
  type GolfFeature,
} from './lib/facilities.ts';
import { wantsRefresh } from './lib/args.ts';
import { toFeatures } from './lib/features.ts';
import { buildHoles } from './lib/holes.ts';
import { loadSurveys, readGrid, surveyLabel, surveysAt, type Survey } from './lib/lidar.ts';
import { nzCourses, nzGolfFeatures } from './lib/nz.ts';
import { osmUrl } from './lib/osm.ts';
import { CACHE, REPORTS } from './lib/paths.ts';
import { pool } from './lib/pool.ts';

interface Coverage {
  demPct: number;
  dsmPct: number;
  reliefM: number | null;
  surveys: string[];
  region: string;
}

export type Status = 'complete' | 'playable' | 'needs-numbers' | 'partial' | 'features-only' | 'outline-only' | 'point-only';

export interface Row {
  f: Facility;
  excluded: string | null;
  expected: number;
  expectedBasis: 'tagged' | 'hole numbers' | 'assumed from area';
  /** Lines drawn on the map. */
  lines: number;
  /** Holes to play. More than `lines` when a nine is played twice. */
  holes: number;
  numbers: number;
  par: number;
  strokeIndex: number;
  length: number;
  withGreen: number;
  withTee: number;
  withFairway: number;
  withBunker: number;
  greens: number;
  tees: number;
  teesWithColour: number;
  fairways: number;
  bunkers: number;
  water: number;
  cov: Coverage;
  status: Status;
  score: number;
  missing: string[];
}

const COVERAGE_CACHE = path.join(CACHE, 'linz', 'coverage.json');

async function coverageFor(facilities: Facility[], refresh: boolean): Promise<Map<Facility, Coverage>> {
  const cache: Record<string, Coverage> = refresh
    ? {}
    : await readFile(COVERAGE_CACHE, 'utf8').then((t) => JSON.parse(t) as Record<string, Coverage>, () => ({}));
  const [dem, dsm] = await Promise.all([loadSurveys('dem', refresh), loadSurveys('dsm', refresh)]);
  const out = new Map<Facility, Coverage>();
  let done = 0;
  await pool(facilities, 12, async (f) => {
    const key = `${f.osmIds.join('+')}@${f.centre.map((v) => v.toFixed(5)).join(',')}@${f.areaHa.toFixed(1)}`;
    cache[key] ??= await measure(f, dem, dsm);
    out.set(f, cache[key]);
    if (++done % 50 === 0) console.log(`  LiDAR check ${done}/${facilities.length}`);
  });
  await mkdir(path.dirname(COVERAGE_CACHE), { recursive: true });
  await writeFile(COVERAGE_CACHE, JSON.stringify(cache));
  return out;
}

/** Reads real pixels (16 m overview), because the published capture outlines are simplified. */
async function measure(f: Facility, dem: Survey[], dsm: Survey[]): Promise<Coverage> {
  const c = toNZTM(f.centre);
  const polys = f.polygons.map((p) => p.map((r) => r.map(toNZTM)));
  const box = f.pointOnly
    ? { minX: c[0] - 300, maxX: c[0] + 300, minY: c[1] - 300, maxY: c[1] + 300 }
    : boxOf(polys.flatMap((p) => p[0]!));
  const [ground, surface] = await Promise.all([readGrid('dem', box, 16), readGrid('dsm', box, 16)]);
  let cells = 0;
  let g = 0;
  let s = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < ground.data.length; i++) {
    const p: XY = [
      ground.e + ((i % ground.width) + 0.5) * ground.res,
      ground.n - (Math.floor(i / ground.width) + 0.5) * ground.res,
    ];
    if (!f.pointOnly && !polys.some((poly) => pointInPolygon(p, poly))) continue;
    cells++;
    const v = ground.data[i]!;
    if (!Number.isNaN(v)) {
      g++;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    if (!Number.isNaN(surface.data[i]!)) s++;
  }
  const used = new Map<string, Survey>();
  for (const p of [f.centre, ...f.polygons.flatMap((poly) => poly[0]!)]) {
    for (const x of [...surveysAt(dem, p), ...surveysAt(dsm, p)]) used.set(surveyLabel(x), x);
  }
  return {
    demPct: cells ? (100 * g) / cells : 0,
    dsmPct: cells ? (100 * s) / cells : 0,
    reliefM: g ? hi - lo : null,
    surveys: [...used.keys()],
    region: [...used.values()][0]?.region ?? '',
  };
}

function expectedHoles(f: Facility, numbers: Set<number>): { n: number; tagged: boolean } {
  const t = f.tags;
  const tagged = Number.parseInt(t.holes ?? t['golf:holes'] ?? /(\d+)_hole/.exec(t['golf:course'] ?? '')?.[1] ?? '', 10);
  if (tagged >= 3 && tagged <= 54) return { n: tagged, tagged: true };
  // The hole numbers are better evidence than the size of the property.
  return { n: isFullSet(numbers) ? (numbers.has(18) ? 18 : 9) : f.areaHa > 32 || numbers.size > 9 ? 18 : 9, tagged: false };
}

const has1To = (numbers: Set<number>, n: number): boolean =>
  Array.from({ length: n }, (_, i) => i + 1).every((k) => numbers.has(k));
/** Holes 1–18, or 1–9 and nothing from 10 to 18. Spare holes numbered 19 and up do not count against it. */
const isFullSet = (numbers: Set<number>): boolean =>
  has1To(numbers, 18) || (has1To(numbers, 9) && ![...numbers].some((k) => k > 9 && k <= 18));

export function assess(f: Facility, feats: GolfFeature[], cov: Coverage): Row {
  const features = toFeatures([...new Set(feats.map((x) => x.element))]);
  const { holes } = buildHoles(feats, features, f.centre);
  const count = (pred: (h: Hole) => boolean) => holes.filter(pred).length;
  const kinds = (k: string) => feats.filter((x) => x.kind === k).length;
  const numbers = new Set(holes.flatMap((h) => (h.number === null ? [] : [h.number])));
  const { n: expected, tagged } = expectedHoles(f, numbers);
  const r: Row = {
    f,
    excluded: notARegularCourse(f),
    expected,
    expectedBasis: tagged ? 'tagged' : isFullSet(numbers) ? 'hole numbers' : 'assumed from area',
    lines: feats.filter((x) => x.kind === 'hole' && x.geometry.type === 'LineString').length,
    holes: holes.length,
    numbers: numbers.size,
    par: count((h) => !h.issues.includes('no-par')),
    strokeIndex: count((h) => !h.issues.includes('no-stroke-index')),
    length: feats.filter((x) => x.kind === 'hole' && Object.keys(x.element.tags ?? {}).some((k) => /^dist(:|$)/.test(k)))
      .length,
    withGreen: count((h) => h.green.featureId !== null),
    withTee: count((h) => h.teeIds.length > 0),
    withFairway: count((h) => h.fairwayIds.length > 0),
    withBunker: count((h) => h.bunkerIds.length > 0),
    greens: kinds('green'),
    tees: kinds('tee'),
    teesWithColour: feats.filter((x) => x.kind === 'tee' && x.element.tags?.tee).length,
    fairways: kinds('fairway'),
    bunkers: kinds('bunker'),
    water: kinds('water_hazard') + kinds('lateral_water_hazard'),
    cov,
    status: 'outline-only',
    score: 0,
    missing: [],
  };
  const full = isFullSet(numbers) && (!tagged || numbers.size >= expected);
  if (f.pointOnly && !feats.length) r.status = 'point-only';
  else if (full && r.withGreen === r.holes && r.par === r.holes) r.status = 'complete';
  else if (full) r.status = 'playable';
  else if (r.lines >= 9 && r.numbers < r.lines / 2) r.status = 'needs-numbers';
  else if (r.lines > 0) r.status = 'partial';
  else if (r.greens >= 3 || r.tees >= 3) r.status = 'features-only';

  const share = (n: number) => Math.min(1, n / expected);
  r.score = Math.round(
    45 * share(r.numbers) +
      20 * share(r.withGreen) +
      15 * share(r.par) +
      8 * share(r.withTee) +
      4 * share(r.strokeIndex) +
      (8 * cov.demPct) / 100,
  );
  const unnumbered = count((h) => h.number === null);
  if (unnumbered) r.missing.push(`hole number on ${unnumbered}`);
  if (r.holes < expected) r.missing.push(`${expected - r.holes} of ${expected} holes`);
  const lack = (n: number, what: string) => n < r.holes && r.missing.push(`${what} on ${r.holes - n}`);
  lack(r.withGreen, 'green outline');
  lack(r.withTee, 'tee outline');
  lack(r.par, 'par');
  lack(r.strokeIndex, 'stroke index');
  if (cov.demPct < 95) r.missing.push(`LiDAR on ${(100 - cov.demPct).toFixed(0)}% of course`);
  return r;
}

const csvCell = (v: string | number | null): string => {
  const s = v === null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function toCsv(rows: Row[]): string {
  const cols: [string, (r: Row) => string | number | null][] = [
    ['name', (r) => r.f.name || '(unnamed)'],
    ['region', (r) => r.cov.region],
    ['status', (r) => (r.excluded ? `excluded: ${r.excluded}` : r.status)],
    ['score_out_of_100', (r) => r.score],
    ['expected_holes', (r) => r.expected],
    ['expected_holes_basis', (r) => r.expectedBasis],
    ['holes_mapped', (r) => r.holes],
    ['hole_lines_drawn', (r) => r.lines],
    ['distinct_hole_numbers', (r) => r.numbers],
    ['holes_with_par', (r) => r.par],
    ['holes_with_stroke_index', (r) => r.strokeIndex],
    ['holes_with_length_tag', (r) => r.length],
    ['holes_with_green', (r) => r.withGreen],
    ['holes_with_tee', (r) => r.withTee],
    ['holes_with_fairway', (r) => r.withFairway],
    ['holes_with_bunker', (r) => r.withBunker],
    ['greens_mapped', (r) => r.greens],
    ['tees_mapped', (r) => r.tees],
    ['tees_with_colour', (r) => r.teesWithColour],
    ['fairways_mapped', (r) => r.fairways],
    ['bunkers_mapped', (r) => r.bunkers],
    ['water_hazards_mapped', (r) => r.water],
    ['lidar_ground_pct', (r) => Math.round(r.cov.demPct)],
    ['lidar_surface_pct', (r) => Math.round(r.cov.dsmPct)],
    ['height_range_m', (r) => (r.cov.reliefM === null ? null : Math.round(r.cov.reliefM))],
    ['lidar_surveys', (r) => r.cov.surveys.join('; ')],
    ['missing', (r) => r.missing.join('; ')],
    ['area_ha', (r) => r.f.areaHa.toFixed(1)],
    ['lat', (r) => r.f.centre[1].toFixed(5)],
    ['lon', (r) => r.f.centre[0].toFixed(5)],
    ['website', (r) => r.f.tags.website ?? r.f.tags['contact:website'] ?? ''],
    ['osm', (r) => r.f.osmIds.map(osmUrl).join(' ')],
    ['course_id', (r) => r.f.slug],
  ];
  // The BOM makes Excel on Windows read macrons correctly.
  return (
    '\uFEFF' +
    [cols.map((c) => c[0]), ...rows.map((r) => cols.map((c) => csvCell(c[1](r))))].map((l) => l.join(',')).join('\r\n') +
    '\r\n'
  );
}

function summary(rows: Row[], orphans: GolfFeature[], osmTime: string): string {
  const real = rows.filter((r) => !r.excluded);
  const n = real.length;
  const pct = (k: number) => `${k} (${((100 * k) / Math.max(1, n)).toFixed(0)}%)`;
  const by = (s: Status) => real.filter((r) => r.status === s).length;
  const sum = (k: (r: Row) => number) => real.reduce((t, r) => t + k(r), 0);
  const holes = sum((r) => r.holes);
  const ofHoles = (k: number) => `${k} (${((100 * k) / Math.max(1, holes)).toFixed(0)}%)`;
  const demFull = real.filter((r) => r.cov.demPct >= 95).length;
  const demSome = real.filter((r) => r.cov.demPct >= 5 && r.cov.demPct < 95).length;
  const demNone = real.filter((r) => r.cov.demPct < 5);
  const dsmFull = real.filter((r) => r.cov.dsmPct >= 95).length;
  const region = new Map<string, Row[]>();
  for (const r of real) region.set(r.cov.region || 'no LiDAR survey', [...(region.get(r.cov.region || 'no LiDAR survey') ?? []), r]);
  const list = (rs: Row[]) =>
    rs
      .sort((a, b) => b.score - a.score)
      .map((r) => `| ${r.f.name || '(unnamed)'} | ${r.numbers} | ${r.withGreen} | ${r.par} | ${r.strokeIndex} | ${r.withTee} | ${r.bunkers} | ${r.score} |`)
      .join('\n');
  const head = '| Course | Holes | Greens | Par | Stroke index | Tees | Bunkers | Score |\n|---|---|---|---|---|---|---|---|';
  return `# NZ golf course data audit

OpenStreetMap data as of ${osmTime}. LiDAR measured from the LINZ 1 m DEM and DSM (16 m overview pixels inside each course boundary). Full table: \`nz-courses.csv\`.

## Headline

${n} courses (plus ${rows.length - n} excluded as mini golf, disc golf, driving ranges or closed).

| Status | Courses | Meaning |
|---|---|---|
| complete | ${pct(by('complete'))} | Full set of numbered holes, every one with par and a green outline |
| playable | ${pct(by('playable'))} | Full set of numbered hole lines, but some par or green outlines missing |
| needs-numbers | ${pct(by('needs-numbers'))} | Nine or more hole lines drawn, but mostly without hole numbers. Quick to fix in the editor |
| partial | ${pct(by('partial'))} | Some holes mapped, not a full set |
| features-only | ${pct(by('features-only'))} | Greens or tees drawn, but no hole lines to say which is which |
| outline-only | ${pct(by('outline-only'))} | Just the boundary |
| point-only | ${pct(by('point-only'))} | Just a dot |

## Hole details

${holes} holes are mapped nationally, on ${sum((r) => r.lines)} drawn lines. Some lines are two holes, where a nine is played twice. Of those holes:

| Detail | Holes that have it |
|---|---|
| Par | ${ofHoles(sum((r) => r.par))} |
| Stroke index | ${ofHoles(sum((r) => r.strokeIndex))} |
| Length tag | ${ofHoles(sum((r) => r.length))} |
| Green outline | ${ofHoles(sum((r) => r.withGreen))} |
| Tee outline | ${ofHoles(sum((r) => r.withTee))} |
| Fairway | ${ofHoles(sum((r) => r.withFairway))} |
| At least one bunker nearby | ${ofHoles(sum((r) => r.withBunker))} |

Also mapped inside course boundaries: ${sum((r) => r.greens)} greens, ${sum((r) => r.tees)} tees (${sum((r) => r.teesWithColour)} labelled with a colour), ${sum((r) => r.fairways)} fairways, ${sum((r) => r.bunkers)} bunkers. ${orphans.length} golf features are not near any mapped course.

## LiDAR

| Coverage | Courses |
|---|---|
| Ground model covers 95% or more | ${pct(demFull)} |
| Ground model covers part | ${pct(demSome)} |
| No ground model | ${pct(demNone.length)} |
| Surface model (tree heights) covers 95% or more | ${pct(dsmFull)} |

${demNone.length ? `No LiDAR: ${demNone.map((r) => r.f.name || '(unnamed)').join(', ')}.` : 'Every course has some LiDAR.'}

## By region

Region comes from the LiDAR survey, so courses without one are grouped together.

| Region | Courses | Complete or playable | Partial | Holes |
|---|---|---|---|---|
${[...region.entries()]
  .sort((a, b) => b[1].length - a[1].length)
  .map(
    ([k, rs]) =>
      `| ${k} | ${rs.length} | ${rs.filter((r) => r.status === 'complete' || r.status === 'playable').length} | ${rs.filter((r) => r.status === 'partial').length} | ${rs.reduce((t, r) => t + r.holes, 0)} |`,
  )
  .join('\n')}

## Complete

${head}
${list(real.filter((r) => r.status === 'complete'))}

## Playable

${head}
${list(real.filter((r) => r.status === 'playable'))}

## Needs numbers

${head.replace('Holes', 'Numbered')}
${list(real.filter((r) => r.status === 'needs-numbers'))}

## Partial

${head}
${list(real.filter((r) => r.status === 'partial'))}
`;
}

async function main(): Promise<void> {
  const refresh = wantsRefresh();
  console.log('Fetching NZ golf courses and features from OpenStreetMap…');
  const courses = await nzCourses(refresh);
  const feats = await nzGolfFeatures(refresh);
  const facilities = buildFacilities(courses.elements);
  const { byFacility, orphans } = assignToFacilities(facilities, golfFeatures(feats.elements));
  console.log(`  ${facilities.length} courses, ${feats.elements.length} golf features`);
  console.log('Checking LiDAR coverage…');
  const cov = await coverageFor(facilities, refresh);
  const rows = facilities.map((f) => assess(f, byFacility.get(f)!, cov.get(f)!));
  await mkdir(REPORTS, { recursive: true });
  await writeFile(path.join(REPORTS, 'nz-courses.csv'), toCsv(rows), 'utf8');
  await writeFile(path.join(REPORTS, 'SUMMARY.md'), summary(rows, orphans, courses.osm3s.timestamp_osm_base), 'utf8');
  console.log(`Wrote reports/nz-courses.csv and reports/SUMMARY.md`);
}

if (process.argv[1]?.endsWith('audit.ts')) await main();
