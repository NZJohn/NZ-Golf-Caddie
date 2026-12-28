import type { LngLat, Polygon, Ring, XY } from '../../src/geo/geo.ts';
import { boxOf, localFrame, pointInRing } from '../../src/geo/geo.ts';
import type { Geometry } from '../../src/course/types.ts';
import type { OsmElement, OsmPoint } from './overpass.ts';

export const osmId = (e: { type: string; id: number }): string => `osm:${e.type[0]}${e.id}`;
export const osmUrl = (id: string): string => {
  const m = /^osm:([nwr])(\d+)/.exec(id);
  if (!m) return '';
  const t = { n: 'node', w: 'way', r: 'relation' }[m[1] as 'n' | 'w' | 'r'];
  return `https://www.openstreetmap.org/${t}/${m[2]}`;
};

const toLngLat = (pts: (OsmPoint | null)[] | undefined): LngLat[] =>
  (pts ?? []).filter((p): p is OsmPoint => p !== null).map((p) => [p.lon, p.lat]);

const same = (a: LngLat | undefined, b: LngLat | undefined): boolean =>
  !!a && !!b && a[0] === b[0] && a[1] === b[1];

export const isClosed = (line: LngLat[]): boolean => line.length >= 4 && same(line[0], line.at(-1));

/** Join relation member ways end to end into closed rings. Unclosable pieces are returned separately. */
export function assembleRings(ways: LngLat[][]): { rings: Ring<LngLat>[]; open: LngLat[][] } {
  const pool = ways.filter((w) => w.length >= 2).map((w) => [...w]);
  const rings: Ring<LngLat>[] = [];
  const open: LngLat[][] = [];
  while (pool.length) {
    let cur = pool.shift()!;
    let grew = true;
    while (!isClosed(cur) && grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const w = pool[i]!;
        const end = cur.at(-1);
        const start = cur[0];
        if (same(end, w[0])) cur = cur.concat(w.slice(1));
        else if (same(end, w.at(-1))) cur = cur.concat([...w].reverse().slice(1));
        else if (same(start, w.at(-1))) cur = w.concat(cur.slice(1));
        else if (same(start, w[0])) cur = [...w].reverse().concat(cur.slice(1));
        else continue;
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    (isClosed(cur) ? rings : open).push(cur);
  }
  return { rings, open };
}

/** Polygons for a closed way or a multipolygon relation. Empty when it is not an area. */
export function polygonsOf(e: OsmElement): Polygon<LngLat>[] {
  if (e.type === 'way') {
    const line = toLngLat(e.geometry);
    return isClosed(line) ? [[line]] : [];
  }
  if (e.type !== 'relation') return [];
  const pick = (inner: boolean) =>
    (e.members ?? [])
      .filter((m) => m.type === 'way' && (m.role === 'inner') === inner)
      .map((m) => toLngLat(m.geometry));
  const outers = assembleRings(pick(false)).rings;
  const inners = assembleRings(pick(true)).rings;
  const first = outers[0]?.[0];
  if (!first) return [];
  const f = localFrame(first);
  const xy = outers.map((r) => r.map(f.toXY));
  const polys: Polygon<LngLat>[] = outers.map((r) => [r]);
  for (const inner of inners) {
    const probe = f.toXY(inner[0]!);
    const k = xy.findIndex((r) => pointInRing(probe, r));
    if (k >= 0) polys[k]!.push(inner);
  }
  return polys;
}

/** One or more geometries for an element. Relations can produce several polygons. */
export function geometriesOf(e: OsmElement): Geometry[] {
  if (e.type === 'node') {
    return e.lon === undefined || e.lat === undefined ? [] : [{ type: 'Point', coordinates: [e.lon, e.lat] }];
  }
  const polys = polygonsOf(e);
  const isLine = ['hole', 'path', 'cartpath', 'track'].includes(e.tags?.golf ?? '') || !!e.tags?.highway;
  if (polys.length && !isLine) return polys.map((coordinates) => ({ type: 'Polygon', coordinates }));
  if (e.type === 'way') {
    const line = toLngLat(e.geometry);
    return line.length >= 2 ? [{ type: 'LineString', coordinates: line }] : [];
  }
  return [];
}

export function verticesOf(g: Geometry): LngLat[] {
  switch (g.type) {
    case 'Point':
      return [g.coordinates];
    case 'LineString':
      return g.coordinates;
    case 'Polygon':
      return g.coordinates[0] ?? [];
  }
}

export function centreOf(points: LngLat[]): LngLat {
  const f = localFrame(points[0]!);
  const b = boxOf(points.map(f.toXY));
  const c: XY = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
  return f.toLngLat(c);
}
