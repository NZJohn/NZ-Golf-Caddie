/** Distances, heights and views on the course map. Metres in, metres out. */
import {
  bearing,
  chordThrough,
  dist,
  distanceM,
  lineLength,
  localFrame,
  nearestOnLine,
  pointInRing,
  type LngLat,
  type XY,
} from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import { mapLine, type Course } from './mine.ts';
import { sampleTerrain, type Terrain } from './terrain.ts';
import type { CourseFeature, CoursePack, Hole } from './types.ts';

// ---- Holes in order ----

/** Every hole in playing order: the loops one after another, then any spare holes. */
export function holeOrder(pack: CoursePack): Hole[] {
  const byId = new Map(pack.holes.map((h) => [h.id, h]));
  const ids = new Set([...pack.loops.flatMap((l) => l.holeIds), ...pack.holes.map((h) => h.id)]);
  return [...ids].flatMap((id) => byId.get(id) ?? []);
}
/** "Hole 4", or with the loop's name where the course has more than one hole 4. */
export function holeName(pack: CoursePack, h: Hole): string {
  const name = h.number === null ? 'Unnumbered hole' : `Hole ${h.number}`;
  if (h.number === null || pack.holes.filter((x) => x.number === h.number).length < 2) return name;
  const where = h.courseName ?? pack.loops.find((l) => l.holeIds.includes(h.id))?.name;
  return where ? `${name}, ${where}` : name;
}

// ---- Fitting the screen ----

export interface View {
  center: LngLat;
  zoom: number;
  bearing: number;
}
/** The map's size, and how much of each side is under buttons and panels. All in CSS pixels. */
export interface Space {
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}
/** Metres across one pixel. The map's zoom 0 is the world in one 512 px square. */
export const metresPerPixel = (zoom: number, lat: number): number => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);

/** Fits all the points in the clear part of the map, turned so `up` is at the top. Fits the turned shape, not a box around it. */
export function fitView(points: LngLat[], up: number, s: Space, maxZoom = 19.5): View {
  const f = localFrame(points[0]!);
  const a = (up * Math.PI) / 180;
  let [minU, maxU, minV, maxV] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of points) {
    const [x, y] = f.toXY(p);
    const u = x * Math.cos(a) - y * Math.sin(a);
    const v = x * Math.sin(a) + y * Math.cos(a);
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  const wide = Math.max(40, s.width - s.left - s.right);
  const high = Math.max(40, s.height - s.top - s.bottom);
  const scale = Math.max((maxU - minU) / wide, (maxV - minV) / high, metresPerPixel(maxZoom, f.origin[1]));
  // The middle of the map is not the middle of the clear part.
  const u = (minU + maxU) / 2 - ((s.left - s.right) / 2) * scale;
  const v = (minV + maxV) / 2 + ((s.top - s.bottom) / 2) * scale;
  const center = f.toLngLat([u * Math.cos(a) + v * Math.sin(a), v * Math.cos(a) - u * Math.sin(a)]);
  return { center, zoom: Math.log2(metresPerPixel(0, f.origin[1]) / scale), bearing: up };
}

const outline = (pack: CoursePack, id: string | null): LngLat[] => {
  const g = id === null ? undefined : pack.features.find((f) => f.id === id)?.geometry;
  return g?.type === 'Polygon' ? (g.coordinates[0] ?? []) : [];
};
/** Everything that has to be in sight when a hole fills the screen. */
const holePoints = (pack: CoursePack, h: Hole): LngLat[] => [...h.line, ...around(h.green.centre, 15), ...outline(pack, h.green.featureId), ...h.teeIds.flatMap((id) => outline(pack, id))];
const around = (p: LngLat, m: number): LngLat[] => {
  const f = localFrame(p);
  return [[m, 0], [-m, 0], [0, m], [0, -m]].map((q) => f.toLngLat(q as XY));
};
export const holeBearing = (h: Hole): number => bearing([0, 0], localFrame(h.line[0]!).toXY(h.green.centre));

export const holeView = (pack: CoursePack, h: Hole, s: Space): View => fitView(holePoints(pack, h), holeBearing(h), s);
/** Close on the green, still turned the way the hole is played. */
export const greenView = (pack: CoursePack, h: Hole, s: Space): View => {
  const ring = outline(pack, h.green.featureId);
  return fitView([...around(h.green.centre, 18), ...ring], holeBearing(h), s, 20);
};
const coursePoints = (pack: CoursePack): LngLat[] => {
  const holes = pack.holes.flatMap((h) => holePoints(pack, h));
  if (holes.length) return holes;
  const edge = pack.boundary.flatMap((p) => p[0] ?? []);
  return edge.length ? edge : around(pack.centre, 300);
};
/** North up. */
export const courseView = (pack: CoursePack, s: Space): View => fitView(coursePoints(pack), 0, s, 18);

/** The place in the middle of the clear part of the map, when `center` is in the middle of all of it. */
export function clearMiddle(center: LngLat, zoom: number, up: number, s: Pick<Space, 'top' | 'right' | 'bottom' | 'left'>): LngLat {
  const scale = metresPerPixel(zoom, center[1]);
  const [u, v] = [((s.left - s.right) / 2) * scale, ((s.bottom - s.top) / 2) * scale];
  const a = (up * Math.PI) / 180;
  return localFrame(center).toLngLat([u * Math.cos(a) + v * Math.sin(a), v * Math.cos(a) - u * Math.sin(a)]);
}

/** How far the map may be moved: the course and a little around it, as a box in degrees. */
export function limits(pack: CoursePack, marginM = 60): [west: number, south: number, east: number, north: number] {
  const points = [...coursePoints(pack), ...pack.boundary.flatMap((p) => p[0] ?? [])];
  const f = localFrame(points[0]!);
  const xy = points.map(f.toXY);
  const [w, s] = f.toLngLat([Math.min(...xy.map((p) => p[0])) - marginM, Math.min(...xy.map((p) => p[1])) - marginM]);
  const [e, n] = f.toLngLat([Math.max(...xy.map((p) => p[0])) + marginM, Math.max(...xy.map((p) => p[1])) + marginM]);
  return [w, s, e, n];
}

/** Where to put each hole's number on its line, so that numbers on neighbouring holes stay apart. */
export function numberSpots(holes: Hole[]): Map<string, LngLat> {
  const first = holes[0];
  if (!first) return new Map();
  const f = localFrame(first.line[0]!);
  const choices = holes.map((h) => {
    const line = h.line.map(f.toXY);
    const length = lineLength(line);
    return [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74].map((t) => alongLine(line, t * length));
  });
  const at = choices.map(() => 0);
  const gap = (i: number, k: number) => {
    let least = 90; // far enough apart that nothing is gained by more
    for (let j = 0; j < holes.length; j++) if (j !== i) least = Math.min(least, dist(choices[i]![k]!, choices[j]![at[j]!]!));
    return least - k; // the middle, unless moving helps
  };
  for (let round = 0; round < 3; round++)
    for (let i = 0; i < holes.length; i++) at[i] = choices[i]!.reduce((best, _, k) => (gap(i, k) > gap(i, best) ? k : best), 0);
  return new Map(holes.map((h, i) => [h.id, f.toLngLat(choices[i]![at[i]!]!)]));
}
function alongLine(line: XY[], m: number): XY {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const d = dist(a, b);
    if (m <= d && d > 0) return [a[0] + ((b[0] - a[0]) * m) / d, a[1] + ((b[1] - a[1]) * m) / d];
    m -= d;
  }
  return line.at(-1)!;
}

// ---- Distances ----

export interface ToGreen {
  centre: number;
  /** Null when the green has no outline, or when you are level with it or past it. */
  front: number | null;
  back: number | null;
  onGreen: boolean;
}
/** Straight-line distances from a point. The front and back are where that line crosses the edge of the green. */
export function toGreen(course: Course, h: Hole, from: LngLat): ToGreen {
  const f = localFrame(from);
  const centre = f.toXY(h.green.centre);
  const far = Math.hypot(...centre);
  const ring = outline(course.pack, h.green.featureId).map(f.toXY);
  const onGreen = ring.length > 2 && pointInRing([0, 0], ring);
  if (onGreen) return { centre: far, front: null, back: null, onGreen };
  // Points the player placed themselves beat the outline.
  const placed = course.edits.some((e) => e.field === 'green' && mapLine(e.target) === mapLine(h.id) && (e.value.front || e.value.back));
  if (placed || ring.length < 3) {
    const to = (p: LngLat | null) => (p ? distanceM(from, p) : null);
    return { centre: far, front: to(h.green.front), back: to(h.green.back), onGreen };
  }
  const cut = far > 0 ? chordThrough(ring, centre, centre) : null;
  if (!cut) return { centre: far, front: null, back: null, onGreen };
  return { centre: far, front: Math.hypot(...cut.enter), back: Math.hypot(...cut.exit), onGreen };
}

// ---- Heights ----

/** Only from the laser survey. The 8 m model is out by several metres, which is worse than not knowing. */
export const goodHeights = (pack: CoursePack): boolean => pack.terrain?.ground.source === 'lidar-1m';
export function groundAt(t: Terrain | null, p: LngLat): number | null {
  if (!t || t.meta.ground.source !== 'lidar-1m') return null;
  const h = sampleTerrain(t, 'ground', ...toNZTM(p));
  return Number.isNaN(h) ? null : h;
}
/** Metres up from one point to another, or null when it isn't known. */
export function climb(t: Terrain | null, from: LngLat, to: LngLat): number | null {
  const a = groundAt(t, from);
  const b = groundAt(t, to);
  return a === null || b === null ? null : b - a;
}
/** Tee to green. The pack holds both heights, so this works before the terrain is open. */
export function holeClimb(pack: CoursePack, h: Hole, t: Terrain | null): number | null {
  if (!goodHeights(pack)) return null;
  if (h.teeElevationM !== null && h.greenElevationM !== null) return h.greenElevationM - h.teeElevationM;
  return climb(t, h.line[0]!, h.green.centre);
}

// ---- The hole in words ----

/** "Straight", "Bends left", or both ways, from the mapped line. */
export function shapeOf(h: Hole): 'straight' | 'left' | 'right' | 'both' {
  const f = localFrame(h.line[0]!);
  const line = h.line.map(f.toXY);
  const turns: number[] = [];
  for (let i = 2; i < line.length; i++) {
    const t = bearing(line[i - 1]!, line[i]!) - bearing(line[i - 2]!, line[i - 1]!);
    turns.push(((t + 540) % 360) - 180);
  }
  const left = turns.some((t) => t < -12);
  const right = turns.some((t) => t > 12);
  return left && right ? 'both' : left ? 'left' : right ? 'right' : 'straight';
}

export interface Trouble {
  id: string;
  kind: 'bunker' | 'water';
  /** Along the hole line from the tee, where it starts and ends. */
  from: number;
  to: number;
  side: 'left' | 'right' | 'across';
  atGreen: boolean;
}
/** The mapped bunkers and water on a hole, in the order they come. */
export function trouble(pack: CoursePack, h: Hole): Trouble[] {
  const f = localFrame(h.line[0]!);
  const line = h.line.map(f.toXY);
  const green = f.toXY(h.green.centre);
  const byId = new Map(pack.features.map((x) => [x.id, x]));
  const one = (kind: Trouble['kind']) => (id: string): Trouble[] => {
    const x = byId.get(id);
    if (!x) return [];
    const points = pointsOf(x).map(f.toXY);
    const along = points.map((p) => nearestOnLine(p, line).along);
    const sides = new Set(points.map((p) => sideOf(p, line)));
    return [
      {
        id,
        kind,
        from: Math.min(...along),
        to: Math.max(...along),
        side: sides.size > 1 ? 'across' : [...sides][0]!,
        atGreen: Math.min(...points.map((p) => dist(p, green))) < 30,
      },
    ];
  };
  return [...h.bunkerIds.flatMap(one('bunker')), ...h.waterIds.flatMap(one('water'))].sort((a, b) => a.from - b.from);
}
const pointsOf = ({ geometry: g }: CourseFeature): LngLat[] => (g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' ? g.coordinates : (g.coordinates[0] ?? []));
/** Which side of the way you walk. */
function sideOf(p: XY, line: XY[]): 'left' | 'right' {
  let best = Infinity;
  let cross = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const d = nearestOnLine(p, [a, b]).distance;
    if (d >= best) continue;
    best = d;
    cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  }
  return cross > 0 ? 'left' : 'right';
}
