/** Pure geometry helpers. Shared by the data pipeline and (later) the app. */

/** [longitude, latitude] in WGS84 degrees, the same order as GeoJSON. */
export type LngLat = [lng: number, lat: number];
/** [x east, y north] in metres on a flat plane. */
export type XY = [x: number, y: number];
export type Ring<P> = P[];
/** Outer ring first, then holes. */
export type Polygon<P> = Ring<P>[];

export interface LocalFrame {
  origin: LngLat;
  toXY(p: LngLat): XY;
  toLngLat(p: XY): LngLat;
}

const DEG = Math.PI / 180;

/**
 * Flat metres-based frame around a point. Uses the WGS84 radii of curvature at
 * the origin, so error stays in the low centimetres across one golf course.
 * Handles the 180° meridian, which matters for the Chatham Islands.
 */
export function localFrame(origin: LngLat): LocalFrame {
  const [lng0, lat0] = origin;
  const a = 6378137;
  const e2 = 0.00669437999014;
  const s = Math.sin(lat0 * DEG);
  const w = Math.sqrt(1 - e2 * s * s);
  const mPerDegLat = ((a * (1 - e2)) / (w * w * w)) * DEG;
  const mPerDegLng = (a / w) * Math.cos(lat0 * DEG) * DEG;
  return {
    origin,
    toXY([lng, lat]) {
      let dLng = lng - lng0;
      if (dLng > 180) dLng -= 360;
      else if (dLng < -180) dLng += 360;
      return [dLng * mPerDegLng, (lat - lat0) * mPerDegLat];
    },
    toLngLat([x, y]) {
      let lng = lng0 + x / mPerDegLng;
      if (lng > 180) lng -= 360;
      else if (lng < -180) lng += 360;
      return [lng, lat0 + y / mPerDegLat];
    },
  };
}

export const dist = (a: XY, b: XY): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function distanceM(a: LngLat, b: LngLat): number {
  return dist([0, 0], localFrame(a).toXY(b));
}

/** Compass bearing from a to b, 0–360, clockwise from north. */
export function bearing(a: XY, b: XY): number {
  return (Math.atan2(b[0] - a[0], b[1] - a[1]) / DEG + 360) % 360;
}

export function lineLength(line: XY[]): number {
  let sum = 0;
  for (let i = 1; i < line.length; i++) sum += dist(line[i - 1]!, line[i]!);
  return sum;
}

export function pointInRing([x, y]: XY, ring: Ring<XY>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(p: XY, poly: Polygon<XY>): boolean {
  const outer = poly[0];
  if (!outer || !pointInRing(p, outer)) return false;
  for (let i = 1; i < poly.length; i++) if (pointInRing(p, poly[i]!)) return false;
  return true;
}

export interface NearestOnLine {
  distance: number;
  /** Distance along the line, in metres, of the nearest point. */
  along: number;
  point: XY;
}

export function nearestOnLine(p: XY, line: XY[]): NearestOnLine {
  let best: NearestOnLine = { distance: Infinity, along: 0, point: line[0] ?? [NaN, NaN] };
  if (line.length === 1) return { distance: dist(p, line[0]!), along: 0, point: line[0]! };
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const len = dist(a, b);
    const t =
      len === 0
        ? 0
        : Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
    const q: XY = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    const d = dist(p, q);
    if (d < best.distance) best = { distance: d, along: walked + t * len, point: q };
    walked += len;
  }
  return best;
}

/** 0 when the point is inside the polygon. */
export function distToPolygon(p: XY, poly: Polygon<XY>): number {
  if (pointInPolygon(p, poly)) return 0;
  let best = Infinity;
  for (const ring of poly) best = Math.min(best, nearestOnLine(p, ring).distance);
  return best;
}

export function signedRingArea(ring: Ring<XY>): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return sum / 2;
}

export function polygonArea(poly: Polygon<XY>): number {
  return poly.reduce((s, r, i) => s + (i === 0 ? 1 : -1) * Math.abs(signedRingArea(r)), 0);
}

/** Area centroid of a ring. Falls back to the vertex mean for degenerate rings. */
export function centroid(ring: Ring<XY>): XY {
  // Work relative to the first vertex: map coordinates in the millions lose precision otherwise.
  const o = ring[0] ?? [0, 0];
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const x0 = ring[j]![0] - o[0];
    const y0 = ring[j]![1] - o[1];
    const x1 = ring[i]![0] - o[0];
    const y1 = ring[i]![1] - o[1];
    const c = x0 * y1 - x1 * y0;
    a += c;
    cx += (x0 + x1) * c;
    cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-6) {
    const n = Math.max(1, ring.length);
    return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  }
  return [o[0] + cx / (3 * a), o[1] + cy / (3 * a)];
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boxOf(points: Iterable<readonly [number, number]>): Box {
  const b: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of points) {
    if (x < b.minX) b.minX = x;
    if (y < b.minY) b.minY = y;
    if (x > b.maxX) b.maxX = x;
    if (y > b.maxY) b.maxY = y;
  }
  return b;
}

/**
 * Where a line through `through`, heading along `dir`, enters and leaves the ring.
 * Used for the front and back of a green as seen from the approach.
 */
export function chordThrough(ring: Ring<XY>, through: XY, dir: XY): { enter: XY; exit: XY } | null {
  const len = Math.hypot(dir[0], dir[1]);
  if (len === 0) return null;
  const d: XY = [dir[0] / len, dir[1] / len];
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!;
    const b = ring[i]!;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-12) continue;
    const wx = a[0] - through[0];
    const wy = a[1] - through[1];
    const t = (wx * ey - wy * ex) / den;
    const u = (wx * d[1] - wy * d[0]) / den;
    if (u >= 0 && u <= 1) {
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
  }
  if (!(hi > lo)) return null;
  return {
    enter: [through[0] + d[0] * lo, through[1] + d[1] * lo],
    exit: [through[0] + d[0] * hi, through[1] + d[1] * hi],
  };
}
