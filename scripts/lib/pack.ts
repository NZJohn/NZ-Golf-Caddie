import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { decodeTerrain, encodeTerrain } from '../../src/course/terrain.ts';
import type { CourseFeature, CoursePack, Hole, TerrainMeta } from '../../src/course/types.ts';
import { clipRing } from '../../src/geo/clip.ts';
import { boxOf, distToPolygon, localFrame, pointInPolygon, type Box, type LngLat, type Polygon, type XY } from '../../src/geo/geo.ts';
import { fromNZTM, toNZTM } from '../../src/geo/nztm.ts';
import { assignToFacilities, golfFeatures, type Facility } from './facilities.ts';
import { toFeatures } from './features.ts';
import { buildHoles } from './holes.ts';
import { loadSurveys, readGrid, sampleGrid, surveyLabel, surveysAt, type Grid } from './lidar.ts';
import { verticesOf } from './osm.ts';
import type { OsmElement } from './overpass.ts';
import { COURSES } from './paths.ts';
import { courseReport } from './report.ts';
import { previewHtml } from './preview.ts';

/** How far past the course boundary the pack keeps terrain. */
const MARGIN_M = 100;
/** How far past it to keep trees, buildings, roads and water. */
const SCENERY_M = 50;
const GROUND_UNIT = 0.02;
const CANOPY_UNIT = 0.25;

/** Drop what is outside the pack area and clip big polygons such as lakes to it. */
function trim(features: CourseFeature[], box: Box, near: (p: LngLat, within: number) => boolean, boundary: LngLat[]): CourseFeature[] {
  const golf = new Set(['tee', 'green', 'fairway', 'bunker', 'pin', 'rough', 'out_of_bounds', 'water_hazard', 'lateral_water_hazard']);
  return features.flatMap((x) => {
    const pts = verticesOf(x.geometry);
    if (!golf.has(x.kind) && !pts.some((p) => near(p, SCENERY_M))) {
      const surrounds = x.geometry.type === 'Polygon' && boundary.some((p) => pointInPolygon(p, (x.geometry as { coordinates: LngLat[][] }).coordinates));
      if (!surrounds) return [];
    }
    const inside = pts.filter(([lng, lat]) => lng >= box.minX && lng <= box.maxX && lat >= box.minY && lat <= box.maxY);
    if (x.geometry.type === 'Polygon' && inside.length < pts.length) {
      const rings = x.geometry.coordinates.map((r) => clipRing(r, box) as LngLat[]);
      if (!rings[0]?.length) return [];
      return [{ ...x, geometry: { type: 'Polygon', coordinates: rings.filter((r) => r.length) } }];
    }
    return inside.length ? [x] : [];
  });
}

interface BuiltTerrain {
  meta: TerrainMeta;
  bytes: Buffer;
  ground: Grid;
}

/** Terrain from a pack built earlier, if the course boundary has not moved since. The ground does not change. */
async function reuseTerrain(f: Facility, box: Box): Promise<BuiltTerrain | null> {
  try {
    const old = JSON.parse(await readFile(path.join(COURSES, `${f.slug}.json`), 'utf8')) as CoursePack;
    const meta = old.terrain;
    if (!meta || JSON.stringify(old.boundary) !== JSON.stringify(roundCoords(f.polygons))) return null;
    if (Math.abs(meta.originE - box.minX) > meta.resolutionM || Math.abs(meta.originN - box.maxY) > meta.resolutionM) return null;
    const bytes = await readFile(path.join(COURSES, meta.file));
    const t = decodeTerrain(gunzipSync(bytes), meta);
    return { meta, bytes, ground: { e: meta.originE, n: meta.originN, res: meta.resolutionM, width: meta.width, height: meta.height, data: t.ground } };
  } catch {
    return null;
  }
}

async function terrain(
  f: Facility,
  box: Box,
  file: string,
): Promise<BuiltTerrain | null> {
  const polys = f.polygons.map((p) => p.map((r) => r.map(toNZTM)));
  const inside = (g: Grid, i: number) => {
    const p: XY = [g.e + ((i % g.width) + 0.5) * g.res, g.n - (Math.floor(i / g.width) + 0.5) * g.res];
    return polys.some((poly) => pointInPolygon(p, poly));
  };
  const share = (g: Grid, data: Float32Array) => {
    let all = 0;
    let ok = 0;
    for (let i = 0; i < data.length; i += 7) {
      if (!inside(g, i)) continue;
      all++;
      if (!Number.isNaN(data[i]!)) ok++;
    }
    return all ? ok / all : 0;
  };
  const [dem, dsm, demSurveys, dsmSurveys] = await Promise.all([
    readGrid('dem', box, 1),
    readGrid('dsm', box, 1),
    loadSurveys('dem'),
    loadSurveys('dsm'),
  ]);
  const names = (s: typeof demSurveys) => [
    ...new Set(f.polygons.flatMap((p) => p[0]!).flatMap((p) => surveysAt(s, p).map(surveyLabel))),
  ];
  let ground = dem;
  let source: TerrainMeta['ground']['source'] = 'lidar-1m';
  let coverage = share(dem, dem.data);
  if (coverage < 0.9) {
    console.warn(`  ${f.name}: LiDAR covers only ${(coverage * 100).toFixed(0)}% of this course. Using the coarse 8 m contour model.`);
    ground = await readGrid('contour', box, 8);
    source = 'contour-8m';
    coverage = share(ground, ground.data);
    if (coverage < 0.5) return null;
  }
  let canopy: Float32Array | null = null;
  let canopyCoverage = 0;
  if (source === 'lidar-1m') {
    canopyCoverage = share(dsm, dsm.data);
    if (canopyCoverage > 0.5) {
      canopy = new Float32Array(dem.data.length);
      for (let i = 0; i < canopy.length; i++) {
        const h = dsm.data[i]! - dem.data[i]!;
        canopy[i] = h < 0.5 ? 0 : h; // NaN stays NaN
      }
    }
  }
  maskOutside(ground, canopy, polys);
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of ground.data) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const baseM = Math.round((lo + hi) / 2);
  const bytes = gzipSync(encodeTerrain(ground.data, canopy, ground.width, baseM, GROUND_UNIT, CANOPY_UNIT), { level: 9 });
  return {
    ground,
    bytes,
    meta: {
      file,
      originE: ground.e,
      originN: ground.n,
      resolutionM: ground.res,
      width: ground.width,
      height: ground.height,
      ground: { source, coverage: round(coverage, 3), surveys: source === 'lidar-1m' ? names(demSurveys) : [], baseM, unitM: GROUND_UNIT },
      canopy: canopy
        ? { source: 'lidar-dsm-minus-dem', coverage: round(canopyCoverage, 3), surveys: names(dsmSurveys), unitM: CANOPY_UNIT }
        : null,
      bytes: bytes.length,
    },
  };
}

/** Blank out ground well outside the boundary so the pack does not carry half a suburb. */
function maskOutside(g: Grid, canopy: Float32Array | null, polys: Polygon<XY>[]): void {
  const step = Math.max(1, Math.round(8 / g.res));
  const slack = MARGIN_M + step * g.res;
  for (let by = 0; by < g.height; by += step)
    for (let bx = 0; bx < g.width; bx += step) {
      const p: XY = [g.e + (bx + step / 2) * g.res, g.n - (by + step / 2) * g.res];
      if (polys.some((poly) => distToPolygon(p, poly) <= slack)) continue;
      for (let y = by; y < Math.min(g.height, by + step); y++)
        for (let x = bx; x < Math.min(g.width, bx + step); x++) {
          g.data[y * g.width + x] = NaN;
          if (canopy) canopy[y * g.width + x] = NaN;
        }
    }
}

const round = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;

/** Average ground height within a few metres, so one odd pixel does not matter. */
function heightAt(g: Grid, p: LngLat, radius = 3): number | null {
  const [e, n] = toNZTM(p);
  let sum = 0;
  let k = 0;
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const v = sampleGrid(g, [e + dx, n + dy]);
      if (!Number.isNaN(v)) {
        sum += v;
        k++;
      }
    }
  return k ? round(sum / k, 1) : null;
}

const roundCoords = <T>(v: T): T =>
  JSON.parse(JSON.stringify(v, (_, x: unknown) => (typeof x === 'number' && !Number.isInteger(x) ? round(x, 7) : x))) as T;

/** The area a pack covers, in map metres and in degrees. */
export function packArea(f: Facility): { nzBox: Box; box: Box } {
  const nz = boxOf(f.polygons.flatMap((p) => p[0]!).map(toNZTM));
  const nzBox: Box = { minX: nz.minX - MARGIN_M, minY: nz.minY - MARGIN_M, maxX: nz.maxX + MARGIN_M, maxY: nz.maxY + MARGIN_M };
  const box = boxOf(
    [
      [nzBox.minX, nzBox.minY],
      [nzBox.minX, nzBox.maxY],
      [nzBox.maxX, nzBox.minY],
      [nzBox.maxX, nzBox.maxY],
    ].map((p) => fromNZTM(p as XY)),
  );
  return { nzBox, box };
}

export interface PackSummary {
  id: string;
  name: string;
  centre: LngLat;
  holes: number;
  bytes: number;
  ground: TerrainMeta['ground']['source'] | null;
}

/** Build and write one pack from OpenStreetMap elements that cover its area. */
export async function writePack(
  f: Facility,
  facilities: Facility[],
  elements: OsmElement[],
  osmTimestamp: string,
  options: { freshTerrain: boolean; reports: string },
): Promise<PackSummary> {
  const { nzBox, box } = packArea(f);
  const local = elements.filter((e) => touches(e, box));
  const { byFacility } = assignToFacilities(facilities, golfFeatures(local));
  const golf = byFacility.get(f)!;
  const mine = new Set(golf.map((g) => g.element));
  // Golf features of a neighbouring course are left out. Everything else in the box stays as scenery.
  const keep = local.filter((e) => !e.tags?.golf || mine.has(e));
  const frame = localFrame(f.centre);
  const outline = f.polygons.map((p) => p.map((r) => r.map(frame.toXY)));
  const near = (p: LngLat, within: number) => outline.some((poly) => distToPolygon(frame.toXY(p), poly) <= within);
  const features = trim(toFeatures(keep), box, near, f.polygons.flatMap((p) => p[0]!));
  const built = buildHoles(golf, features, f.centre);

  const t =
    (options.freshTerrain ? null : await reuseTerrain(f, nzBox)) ?? (await terrain(f, nzBox, `${f.slug}.terrain.bin.gz`));
  if (t) {
    for (const h of built.holes as Hole[]) {
      h.teeElevationM = heightAt(t.ground, h.line[0]!);
      h.greenElevationM = heightAt(t.ground, h.green.centre);
    }
  }
  const pack: CoursePack = roundCoords({
    schema: 1,
    id: f.slug,
    name: f.name || 'Unnamed course',
    builtAt: new Date().toISOString(),
    osmTimestamp,
    osmIds: f.osmIds,
    centre: f.centre,
    boundary: f.polygons,
    website: f.tags.website ?? f.tags['contact:website'] ?? null,
    holes: built.holes,
    loops: built.loops,
    features,
    ambiguous: built.ambiguous,
    terrain: t?.meta ?? null,
    attribution: [
      '© OpenStreetMap contributors, ODbL',
      ...(t ? ['Elevation: Toitū Te Whenua LINZ and survey partners, CC BY 4.0'] : []),
    ],
  });
  await Promise.all([mkdir(COURSES, { recursive: true }), mkdir(options.reports, { recursive: true })]);
  const json = JSON.stringify(pack);
  await Promise.all([
    writeFile(path.join(COURSES, `${f.slug}.json`), json, 'utf8'),
    ...(t ? [writeFile(path.join(COURSES, t.meta.file), t.bytes)] : []),
    writeFile(path.join(options.reports, `${f.slug}.md`), courseReport(pack, built.unassigned), 'utf8'),
    writeFile(path.join(options.reports, `${f.slug}.html`), previewHtml(pack, t?.ground ?? null), 'utf8'),
  ]);
  return {
    id: pack.id,
    name: pack.name,
    centre: pack.centre,
    holes: pack.holes.length,
    bytes: json.length + (t?.bytes.length ?? 0),
    ground: pack.terrain?.ground.source ?? null,
  };
}

/** Whether an element's bounding box meets the pack area. Cheap, and keeps lakes that surround it. */
function touches(e: OsmElement, box: Box): boolean {
  const pts =
    e.type === 'node'
      ? [{ lat: e.lat!, lon: e.lon! }]
      : [...(e.geometry ?? []), ...(e.members ?? []).flatMap((m) => m.geometry ?? [])].filter((p) => p !== null);
  const b = boxOf(pts.map((p) => [p.lon, p.lat] as const));
  return b.maxX >= box.minX && b.minX <= box.maxX && b.maxY >= box.minY && b.minY <= box.maxY;
}
