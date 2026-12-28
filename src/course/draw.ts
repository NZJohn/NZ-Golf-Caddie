/** Pure helpers for drawing on the map: lines, outlines, where things are on a hole, and undo. */
import { boxOf, bearing, dist, distToPolygon, lineLength, localFrame, nearestOnLine, type LngLat, type XY } from '../geo/geo.ts';
import { editId, mapLine, type Change, type CourseEdit, type Scorecard } from './mine.ts';
import type { CourseFeature, FeatureKind, Geometry } from './types.ts';

/** Two points closer than this are the same spot. */
export const SAME_SPOT_M = 0.3;
/** How far a finished outline may shift when points nearly on a line are dropped. */
export const TIDY_M = 0.25;

/** The map data is kept to about a centimetre, so nothing finer is worth storing. */
export const round = ([lng, lat]: LngLat): LngLat => [Math.round(lng * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7];

/** Outlines are stored with the first point again at the end. They are drawn without it. */
export const openRing = (ring: LngLat[]): LngLat[] => {
  const a = ring[0];
  const b = ring[ring.length - 1];
  return ring.length > 1 && a && b && a[0] === b[0] && a[1] === b[1] ? ring.slice(0, -1) : ring;
};
export const closeRing = (points: LngLat[]): LngLat[] => (points.length ? [...openRing(points), points[0]!] : []);

const flat = (points: LngLat[]): XY[] => {
  const f = localFrame(points[0] ?? [0, 0]);
  return points.map((p) => f.toXY(p));
};

const side = (a: XY, b: XY, p: XY): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const within = (a: XY, b: XY, p: XY): boolean =>
  Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
/** Whether two stretches cross or touch. */
function meet(a: XY, b: XY, c: XY, d: XY): boolean {
  const s1 = side(a, b, c);
  const s2 = side(a, b, d);
  const s3 = side(c, d, a);
  const s4 = side(c, d, b);
  if (((s1 > 0 && s2 < 0) || (s1 < 0 && s2 > 0)) && ((s3 > 0 && s4 < 0) || (s3 < 0 && s4 > 0))) return true;
  return (s1 === 0 && within(a, b, c)) || (s2 === 0 && within(a, b, d)) || (s3 === 0 && within(c, d, a)) || (s4 === 0 && within(c, d, b));
}
/** Two stretches that share the corner `b`: going straight back over the first one is a crossing too. */
const doublesBack = (a: XY, b: XY, c: XY): boolean =>
  side(a, b, c) === 0 && (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0;

/**
 * Whether the stretches either side of point `at` run over any other part of the shape. Only those
 * two are looked at, so a fault that was already in the map elsewhere doesn't stop a repair here.
 */
export function crosses(points: LngLat[], closed: boolean, at: number): boolean {
  const p = flat(points);
  const n = p.length;
  if (n < 3) return false;
  const count = closed ? n : n - 1;
  const mine = new Set([at - 1, at].map((i) => (closed ? (i + n) % n : i)).filter((i) => i >= 0 && i < count));
  for (const i of mine) {
    const a = p[i]!;
    const b = p[(i + 1) % n]!;
    for (let j = 0; j < count; j++) {
      if (j === i) continue;
      const c = p[j]!;
      const d = p[(j + 1) % n]!;
      const next = j === (i + 1) % n;
      const before = (j + 1) % n === i;
      if (next ? doublesBack(a, b, d) : before ? doublesBack(c, a, b) : meet(a, b, c, d)) return true;
    }
  }
  return false;
}

/** Whether a finished outline runs over itself anywhere. */
export const tangled = (points: LngLat[]): boolean => points.some((_, i) => crosses(points, true, i));

const offLine = (p: XY, a: XY, b: XY): number => nearestOnLine(p, [a, b]).distance;

/**
 * Drops points that are nearly on a line between their neighbours. No dropped point ends up more
 * than `toleranceM` off the result, and an outline that was clean stays clean.
 */
export function tidy(points: LngLat[], closed: boolean, toleranceM = TIDY_M): LngLat[] {
  const p = flat(points);
  const n = p.length;
  const least = closed ? 3 : 2;
  let kept = p.map((_, i) => i);
  for (;;) {
    if (kept.length <= least) break;
    let best = -1;
    let bestOff = toleranceM;
    for (let k = closed ? 0 : 1; k < kept.length - (closed ? 0 : 1); k++) {
      const from = kept[(k + kept.length - 1) % kept.length]!;
      const to = kept[(k + 1) % kept.length]!;
      let off = 0;
      for (let i = (from + 1) % n; i !== to; i = (i + 1) % n) off = Math.max(off, offLine(p[i]!, p[from]!, p[to]!));
      if (off < bestOff) {
        bestOff = off;
        best = k;
      }
    }
    if (best < 0) break;
    kept = kept.filter((_, k) => k !== best);
  }
  const out = kept.map((i) => points[i]!);
  return closed && tangled(out) && !tangled(points) ? points : out;
}

/** The point of a shape nearest to `p`, if one is within reach. */
export function nearestPoint(points: LngLat[], p: LngLat, withinM = Infinity): number | null {
  const f = localFrame(p);
  let best: number | null = null;
  let bestM = withinM;
  points.forEach((q, i) => {
    const m = dist([0, 0], f.toXY(q));
    if (m <= bestM) {
      bestM = m;
      best = i;
    }
  });
  return best;
}

/** Where in the list a new point belongs, so that it lands on the nearest stretch. */
export function placeFor(points: LngLat[], closed: boolean, p: LngLat): number {
  const f = localFrame(p);
  const xy = points.map((q) => f.toXY(q));
  let best = points.length;
  let bestM = Infinity;
  for (let i = 0; i < xy.length - (closed ? 0 : 1); i++) {
    const m = nearestOnLine([0, 0], [xy[i]!, xy[(i + 1) % xy.length]!]).distance;
    if (m < bestM) {
      bestM = m;
      best = i + 1;
    }
  }
  return best;
}

/** A round outline from its middle and one point on its edge. */
export function circle(middle: LngLat, edge: LngLat, count = 16): LngLat[] {
  const f = localFrame(middle);
  const [x, y] = f.toXY(edge);
  const r = Math.hypot(x, y);
  const from = Math.atan2(y, x);
  return Array.from({ length: count }, (_, i) => {
    const a = from + (i * 2 * Math.PI) / count;
    return round(f.toLngLat([r * Math.cos(a), r * Math.sin(a)]));
  });
}

/** Longest and shortest sides of the box around a shape, in metres. */
export function sizeM(points: LngLat[]): [long: number, short: number] {
  const b = boxOf(flat(points));
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  return [Math.max(w, h), Math.min(w, h)];
}
export const lengthM = (line: LngLat[]): number => lineLength(flat(line));

/** Every corner of a shape in one list. */
export const cornersOf = (g: Geometry): LngLat[] => (g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' ? g.coordinates : openRing(g.coordinates[0] ?? []));

/** Middle of the box around a shape. Good enough to point the map at it. */
export function middleOf(points: LngLat[]): LngLat {
  const f = localFrame(points[0]!);
  const b = boxOf(points.map((p) => f.toXY(p)));
  return f.toLngLat([(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]);
}

/** The bit of a shape under this point, if it is inside it or within reach of its edge. */
export function shapeAt(shapes: CourseFeature[], p: LngLat, withinM: number): CourseFeature | null {
  const f = localFrame(p);
  let best: CourseFeature | null = null;
  let bestScore = Infinity;
  for (const s of shapes) {
    const g = s.geometry;
    const m =
      g.type === 'Point'
        ? dist([0, 0], f.toXY(g.coordinates))
        : g.type === 'LineString'
          ? nearestOnLine([0, 0], g.coordinates.map((q) => f.toXY(q))).distance
          : distToPolygon([0, 0], g.coordinates.map((r) => r.map((q) => f.toXY(q))));
    if (m > withinM) continue;
    // Of two shapes under the finger the smaller one is meant: a bunker inside a fairway.
    const score = m * 1000 + sizeM(cornersOf(g))[0];
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

export interface Whereabouts {
  /** Metres from the tee, along the hole. */
  fromTeeM: number;
  /** Metres left to the end of the hole, along it. */
  toGreenM: number;
  side: 'left' | 'right' | 'on the line';
}
/** Where something is on a hole, as a golfer would say it. */
export function whereOnHole(line: LngLat[], p: LngLat): Whereabouts | null {
  if (line.length < 2) return null;
  const f = localFrame(p);
  const xy = line.map((q) => f.toXY(q));
  const total = lineLength(xy);
  const near = nearestOnLine([0, 0], xy);
  let walked = 0;
  let i = 1;
  for (; i < xy.length - 1; i++) {
    walked += dist(xy[i - 1]!, xy[i]!);
    if (near.along <= walked) break;
  }
  const s = side(xy[i - 1]!, xy[i]!, [0, 0]);
  return { fromTeeM: near.along, toGreenM: total - near.along, side: near.distance < 3 || s === 0 ? 'on the line' : s > 0 ? 'left' : 'right' };
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
export function direction(from: LngLat, to: LngLat): (typeof COMPASS)[number] {
  return COMPASS[Math.round(bearing([0, 0], localFrame(from).toXY(to)) / 45) % 8]!;
}

// ---- What to save, and how to undo it ----

/** One thing the player did: what to save and which of their changes to drop. */
export interface Plan {
  changes: Change[];
  /** Ids of changes. The map's own version shows again. */
  drops: string[];
}
const nothing: Plan = { changes: [], drops: [] };
export const join = (...plans: Plan[]): Plan => ({ changes: plans.flatMap((p) => p.changes), drops: plans.flatMap((p) => p.drops) });
export const save = (...changes: Change[]): Plan => ({ changes, drops: [] });

export const isDrawn = (id: string): boolean => id.startsWith('user:');

/** Take a shape away. One the player drew just goes. One from the map is remembered as removed. */
export function removeShape(edits: CourseEdit[], id: string): Plan {
  const mine = edits.filter((e) => e.field === 'shape' && e.target === id).map((e) => e.id);
  return isDrawn(id) ? { changes: [], drops: mine } : save({ field: 'shape', target: id, value: null });
}
/** `shared` when another hole is played along the same line on the map. It keeps the green, wherever the player has moved it. */
export function removeHole(courseId: string, edits: CourseEdit[], id: string, shared = false): Plan {
  const mine = edits.filter((e) => (e.field === 'green' ? !shared && mapLine(e.target) === mapLine(id) : e.field !== 'shape' && e.target === id)).map((e) => e.id);
  if (isDrawn(id)) return { changes: [], drops: mine };
  // Its other changes go too, or they would be left with nothing to belong to.
  const gone: Change = { field: 'hole', target: id, value: null };
  return { changes: [gone], drops: mine.filter((x) => x !== editId(courseId, gone)) };
}
export const outline = (id: string, kind: FeatureKind, points: LngLat[], old?: CourseFeature): Plan =>
  save({
    field: 'shape',
    target: id,
    value: {
      kind,
      geometry: { type: 'Polygon', coordinates: [closeRing(points), ...(old?.geometry.type === 'Polygon' ? old.geometry.coordinates.slice(1) : [])] },
      ...(old?.name !== undefined && { name: old.name }),
    },
  });

export interface Step {
  /** What was done, such as "Bunker added". */
  label: string;
  /** The hole it was done on, to go back to it. */
  hole: string | null;
  /** Every change it touched, before and after. Null where there was none. */
  before: Record<string, CourseEdit | null>;
  after: Record<string, CourseEdit | null>;
  /** Scorecards that came with a shared file. */
  cards?: { before: Record<string, Scorecard | null>; after: Record<string, Scorecard | null> };
}
/** Null when it would change nothing. `again` saves things that haven't changed too, to say that they still hold. */
export function stepFor(courseId: string, edits: CourseEdit[], plan: Plan, label: string, hole: string | null, now: number, again = false): Step | null {
  const have = new Map(edits.map((e) => [e.id, e]));
  const step: Step = { label, hole, before: {}, after: {} };
  for (const id of plan.drops) if (have.has(id)) step.after[id] = null;
  for (const c of plan.changes) {
    const id = editId(courseId, c);
    const old = have.get(id);
    if (old && !again && sameValue(old, c)) delete step.after[id];
    else step.after[id] = { ...c, id, courseId, updatedAt: now };
  }
  const ids = Object.keys(step.after);
  for (const id of ids) step.before[id] = have.get(id) ?? null;
  return ids.length ? step : null;
}
const sameValue = (a: Change, b: Change): boolean => JSON.stringify(a.value) === JSON.stringify(b.value);
/** The records to put back, and the ones to drop, to move to one side of a step. */
export const sideOf = (s: Step, to: 'before' | 'after'): { changes: CourseEdit[]; drops: string[] } => {
  const all = Object.entries(s[to]);
  return { changes: all.flatMap(([, e]) => (e ? [e] : [])), drops: all.flatMap(([id, e]) => (e ? [] : [id])) };
};
/** Whether a card is still as it was left, whenever it was last saved. */
export const sameCard = (a: Scorecard | null | undefined, b: Scorecard | null | undefined): boolean =>
  a && b ? JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 }) : !a && !b;
