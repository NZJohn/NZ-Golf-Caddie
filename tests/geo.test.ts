import proj4 from 'proj4';
import { describe, expect, it } from 'vitest';
import { clipRing } from '../src/geo/clip.ts';
import {
  bearing,
  centroid,
  chordThrough,
  distanceM,
  distToPolygon,
  localFrame,
  nearestOnLine,
  pointInPolygon,
  polygonArea,
  type XY,
} from '../src/geo/geo.ts';
import { fromNZTM, toNZTM } from '../src/geo/nztm.ts';
import { sheetAt } from '../scripts/lib/lidar.ts';

const square: XY[] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
const hole: XY[] = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];

describe('NZTM', () => {
  // Corners published by LINZ in the STAC record for sheet AT24.
  it.each([
    [172.6085174, -34.3587136, 1564000, 6198000],
    [172.8695046, -34.35927, 1588000, 6198000],
    [172.6069956, -34.6833594, 1564000, 6162000],
  ])('matches LINZ at %f, %f', (lng, lat, e, n) => {
    const p = toNZTM([lng, lat]);
    expect(Math.abs(p[0] - e)).toBeLessThan(0.05);
    expect(Math.abs(p[1] - n)).toBeLessThan(0.05);
  });
  it('round trips', () => {
    const p = fromNZTM(toNZTM([169.125, -44.698]));
    expect(p[0]).toBeCloseTo(169.125, 8);
    expect(p[1]).toBeCloseTo(-44.698, 8);
  });
  it('agrees with the proj4 library to a tenth of a millimetre, there and back, all over New Zealand', () => {
    const lib = proj4('WGS84', '+proj=tmerc +lat_0=0 +lon_0=173 +k=0.9996 +x_0=1600000 +y_0=10000000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
    for (let lng = 166; lng <= 179; lng += 0.37) {
      for (let lat = -47.5; lat <= -34; lat += 0.41) {
        const [e, n] = toNZTM([lng, lat]);
        const [x, y] = lib.forward([lng, lat]) as XY;
        expect(Math.hypot(e - x, n - y)).toBeLessThan(0.0001);
        const [a, b] = fromNZTM([e, n]);
        expect(Math.hypot((a - lng) * 80_000, (b - lat) * 111_000)).toBeLessThan(0.0001);
      }
    }
  });
  it('finds the right Topo50 sheet', () => {
    expect(sheetAt(1564001, 6197999)?.name).toBe('AT24');
    expect(sheetAt(...toNZTM([174.76, -36.85]))?.name).toBe('BA32');
    expect(sheetAt(...toNZTM([169.125, -44.698]))?.name).toBe('CB12');
    expect(sheetAt(0, 0)).toBeNull();
  });
});

describe('local frame', () => {
  it('agrees with NZTM over a course-sized distance', () => {
    const a: [number, number] = [170.49, -45.857];
    const b: [number, number] = [170.5, -45.85];
    const [pa, pb] = [toNZTM(a), toNZTM(b)];
    const grid = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
    expect(Math.abs(distanceM(a, b) - grid) / grid).toBeLessThan(0.0006);
  });
  it('works across the 180° meridian', () => {
    expect(distanceM([179.9995, -44], [-179.9995, -44])).toBeLessThan(90);
    const f = localFrame([179.9995, -44]);
    expect(f.toLngLat(f.toXY([-179.9995, -44]))[0]).toBeCloseTo(-179.9995, 6);
  });
});

describe('shapes', () => {
  it('bearings run clockwise from north', () => {
    expect(bearing([0, 0], [0, 1])).toBeCloseTo(0);
    expect(bearing([0, 0], [1, 0])).toBeCloseTo(90);
    expect(bearing([0, 0], [0, -1])).toBeCloseTo(180);
    expect(bearing([0, 0], [-1, 0])).toBeCloseTo(270);
  });
  it('point in polygon respects holes', () => {
    expect(pointInPolygon([2, 2], [square, hole])).toBe(true);
    expect(pointInPolygon([5, 5], [square, hole])).toBe(false);
    expect(pointInPolygon([11, 5], [square, hole])).toBe(false);
  });
  it('area and centroid', () => {
    expect(polygonArea([square, hole])).toBeCloseTo(96);
    expect(centroid(square)).toEqual([5, 5]);
    const far = square.map(([x, y]) => [x + 1.4e6, y + 5.1e6] as XY);
    expect(centroid(far)[0]).toBeCloseTo(1.4e6 + 5, 5);
  });
  it('distance to a polygon is zero inside', () => {
    expect(distToPolygon([5, 5], [square])).toBe(0);
    expect(distToPolygon([13, 5], [square])).toBeCloseTo(3);
  });
  it('nearest point on a line', () => {
    const n = nearestOnLine([5, 3], [[0, 0], [10, 0], [10, 10]]);
    expect(n.distance).toBeCloseTo(3);
    expect(n.along).toBeCloseTo(5);
  });
  it('green front is the side facing the approach', () => {
    const c = chordThrough(square, [5, 5], [0, 1])!;
    expect(c.enter[1]).toBeCloseTo(0);
    expect(c.exit[1]).toBeCloseTo(10);
  });
  it('clips a ring to a box', () => {
    const r = clipRing([[-5, -5], [5, -5], [5, 5], [-5, 5], [-5, -5]], { minX: 0, minY: 0, maxX: 10, maxY: 10 });
    expect(polygonArea([r])).toBeCloseTo(25);
    expect(clipRing(square, { minX: 20, minY: 20, maxX: 30, maxY: 30 })).toEqual([]);
  });
});
