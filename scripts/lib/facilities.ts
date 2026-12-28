import type { Box, LngLat, Polygon, XY } from '../../src/geo/geo.ts';
import { boxOf, distToPolygon, localFrame, pointInPolygon, polygonArea } from '../../src/geo/geo.ts';
import type { Geometry } from '../../src/course/types.ts';
import type { OsmElement } from './overpass.ts';
import { centreOf, geometriesOf, osmId, polygonsOf, verticesOf } from './osm.ts';

export interface Facility {
  /** File-safe id, e.g. "wanaka-golf-club". */
  slug: string;
  name: string;
  osmIds: string[];
  tags: Record<string, string>;
  polygons: Polygon<LngLat>[];
  centre: LngLat;
  areaHa: number;
  /** Only a point on the map, so there is no boundary. */
  pointOnly: boolean;
}

export interface GolfFeature {
  element: OsmElement;
  kind: string;
  geometry: Geometry;
}

export function slugify(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'unnamed'
  );
}

const normName = (s: string) =>
  slugify(s).replace(/-(golf|club|course|links|country|inc|the|and)(?=-|$)/g, '').replace(/^the-/, '');

/**
 * Turn leisure=golf_course elements into facilities. A club mapped as several
 * outlines with the same name within 2 km becomes one facility, and a way that is
 * only the outline of a tagged relation is not counted twice.
 */
export function buildFacilities(elements: OsmElement[]): Facility[] {
  const courses = elements.filter((e) => e.tags?.leisure === 'golf_course');
  const memberWays = new Set(
    courses
      .filter((e) => e.type === 'relation')
      .flatMap((e) => (e.members ?? []).filter((m) => m.type === 'way').map((m) => m.ref)),
  );
  const out: Facility[] = [];
  for (const e of courses) {
    if (e.type === 'way' && memberWays.has(e.id)) continue;
    const polygons = polygonsOf(e);
    const points = polygons.length ? polygons.map((p) => p[0]!).flat() : geometriesOf(e).flatMap(verticesOf);
    if (!points.length) continue;
    const centre = centreOf(points);
    const f = localFrame(centre);
    out.push({
      slug: '',
      name: e.tags?.name ?? '',
      osmIds: [osmId(e)],
      tags: e.tags ?? {},
      polygons,
      centre,
      areaHa: polygons.reduce((s, p) => s + polygonArea(p.map((r) => r.map(f.toXY))), 0) / 10_000,
      pointOnly: polygons.length === 0,
    });
  }
  const merged: Facility[] = [];
  for (const fac of out.sort((a, b) => b.areaHa - a.areaHa)) {
    const twin = merged.find((m) => {
      const d = Math.hypot(...localFrame(m.centre).toXY(fac.centre));
      if (fac.name && m.name) return normName(m.name) === normName(fac.name) && d < 2000;
      // An unnamed scrap or point inside a bigger course belongs to it.
      return !fac.name && contains(m, fac.centre);
    });
    if (twin) {
      twin.osmIds.push(...fac.osmIds);
      twin.polygons.push(...fac.polygons);
      twin.areaHa += fac.areaHa;
      twin.pointOnly &&= fac.pointOnly;
      twin.tags = { ...fac.tags, ...twin.tags };
      const pts = twin.polygons.flatMap((p) => p[0]!);
      if (pts.length) twin.centre = centreOf(pts);
    } else merged.push(fac);
  }
  const used = new Map<string, number>();
  for (const m of merged) {
    const base = slugify(m.name || `unnamed-${m.osmIds[0]!.slice(4)}`);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    m.slug = n === 1 ? base : `${base}-${n}`;
  }
  return merged.sort((a, b) => (a.name || '~').localeCompare(b.name || '~'));
}

export function contains(f: Facility, p: LngLat): boolean {
  const fr = localFrame(f.centre);
  return f.polygons.some((poly) => pointInPolygon(fr.toXY(p), poly.map((r) => r.map(fr.toXY))));
}

/** Why something tagged as a golf course might not be one you would play a round on. */
export function notARegularCourse(f: Facility): string | null {
  const t = f.tags;
  const n = f.name.toLowerCase();
  if (/disc_golf|disc golf/.test(`${t.sport ?? ''} ${n}`)) return 'disc golf';
  if (/mini.?golf|putt.?putt|minigolf/.test(`${t.sport ?? ''} ${n}`)) return 'mini golf';
  if (/driving range|golf range/.test(n) || t.golf === 'driving_range') return 'driving range';
  if (Object.keys(t).some((k) => /^(disused|abandoned|was|demolished)(:|$)/.test(k)) || t.disused === 'yes') {
    return 'closed';
  }
  return null;
}

export function golfFeatures(elements: OsmElement[]): GolfFeature[] {
  return elements
    .filter((e) => e.tags?.golf)
    .flatMap((element) => geometriesOf(element).map((geometry) => ({ element, kind: element.tags!.golf!, geometry })));
}

/**
 * Give each feature to the smallest course that contains it, or failing that the
 * nearest course within `slackM` (greens are often drawn just outside the boundary).
 */
export function assignToFacilities(
  facilities: Facility[],
  features: GolfFeature[],
  slackM = 100,
): { byFacility: Map<Facility, GolfFeature[]>; orphans: GolfFeature[] } {
  const prepared = facilities.map((f) => {
    const frame = localFrame(f.centre);
    const polys = f.polygons.map((p) => p.map((r) => r.map(frame.toXY)));
    const box: Box = polys.length ? boxOf(polys.flatMap((p) => p[0]!)) : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    return { f, frame, polys, box };
  });
  const byFacility = new Map<Facility, GolfFeature[]>(facilities.map((f) => [f, []]));
  const orphans: GolfFeature[] = [];
  for (const feat of features) {
    const v = verticesOf(feat.geometry);
    const probe = v[Math.floor(v.length / 2)]!;
    let inside: Facility | null = null;
    let near: { f: Facility; d: number } | null = null;
    for (const { f, frame, polys, box } of prepared) {
      const p: XY = frame.toXY(probe);
      const slack = f.pointOnly ? 1500 : slackM;
      if (p[0] < box.minX - slack || p[0] > box.maxX + slack || p[1] < box.minY - slack || p[1] > box.maxY + slack) {
        continue;
      }
      const d = f.pointOnly ? Math.hypot(...p) : Math.min(...polys.map((poly) => distToPolygon(p, poly)));
      if (d === 0 && (!inside || f.areaHa < inside.areaHa)) inside = f;
      if (d <= slack && (!near || d < near.d)) near = { f, d };
    }
    const owner = inside ?? near?.f;
    if (owner) byFacility.get(owner)!.push(feat);
    else orphans.push(feat);
  }
  return { byFacility, orphans };
}
