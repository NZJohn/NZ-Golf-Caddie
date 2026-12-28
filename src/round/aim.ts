/** Where the flag is, and what to aim at from where the player stands. Pure. */
import type { Club } from '../bag/model.ts';
import { canHit, effectOf, type LieChanges } from '../caddie/lies.ts';
import type { Course } from '../course/mine.ts';
import type { Hole } from '../course/types.ts';
import { bearing, chordThrough, dist, distanceM, localFrame, nearestOnLine, type LngLat, type XY } from '../geo/geo.ts';
import type { Lie, PinPlace } from './types.ts';

/** The front and back of a green, the way the hole comes into it. Null when its edge isn't known. */
function edges(course: Course, h: Hole): { front: LngLat; back: LngLat } | null {
  if (h.green.front && h.green.back) return { front: h.green.front, back: h.green.back };
  const g = course.pack.features.find((f) => f.id === h.green.featureId)?.geometry;
  if (g?.type !== 'Polygon' || !g.coordinates[0]) return null;
  const f = localFrame(h.green.centre);
  const from = h.line.map(f.toXY).findLast((p) => Math.hypot(...p) > 20);
  const cut = from && chordThrough(g.coordinates[0].map(f.toXY), [0, 0], [-from[0], -from[1]]);
  return cut ? { front: f.toLngLat(cut.enter), back: f.toLngLat(cut.exit) } : null;
}
/** Whether "front" and "back" mean anything on this hole. */
export const hasEdges = (course: Course, h: Hole): boolean => edges(course, h) !== null;

/** A front flag isn't cut on the very edge, so it stands a sixth of the way in. */
const IN = 1 / 6;
export function flagAt(course: Course, h: Hole, pin: PinPlace | undefined): LngLat {
  if (pin?.where === 'placed') return pin.at;
  const e = pin && pin.where !== 'middle' ? edges(course, h) : null;
  if (!e) return h.green.centre;
  const [a, b] = pin!.where === 'front' ? [e.front, e.back] : [e.back, e.front];
  return [a[0] + (b[0] - a[0]) * IN, a[1] + (b[1] - a[1]) * IN];
}

/** Further than this from a bend and a straight shot is going over the corner. */
const CORNER_M = 20;

/** This close to being in reach, the flag is still the thing to hit at. */
const NEARLY_M = 25;

/** Whether the ball can be sent straight there, or would cut a corner of the hole. */
function straight(from: XY, line: XY[], begin: number, to: XY, end: number, off: number): boolean {
  let walked = 0;
  for (let i = 1; i < line.length - 1; i++) {
    walked += dist(line[i - 1]!, line[i]!);
    if (walked > begin && walked < end && nearestOnLine(line[i]!, [from, to]).distance > CORNER_M + off / 2) return false;
  }
  return true;
}

export interface Aim {
  at: LngLat;
  /** The flag is out of reach or round a corner, so this is a spot on the way. */
  onTheWay: boolean;
  /** Only the longest club's reach keeps it from being further on. Not set when a corner does. */
  far?: boolean;
}
/**
 * The flag if it can be reached, or nearly, or else the furthest spot down the middle of the hole that can. It only follows the line
 * on the map: it knows nothing of trees or bunkers. Without `reachM` it is always the flag.
 */
export function aimAt(h: Hole, from: LngLat, flag: LngLat, reachM: number | null): Aim {
  const f = localFrame(from);
  const line = h.line.map(f.toXY);
  const here: XY = [0, 0];
  const pin = f.toXY(flag);
  const flagM = Math.hypot(...pin);
  const { along, distance: off } = nearestOnLine(here, line);
  const length = line.slice(1).reduce((s, p, i) => s + dist(line[i]!, p), 0);
  const ok = (to: XY, at: number) => straight(here, line, along, to, at, off);
  if (reachM === null || flagM < 60 || (flagM <= reachM + NEARLY_M && ok(pin, length))) return { at: flag, onTheWay: false };
  let corner = false;
  for (let m = length; m > along + 20; m -= 2) {
    const p = pointAlong(line, m);
    if (Math.hypot(...p) > reachM) continue;
    if (ok(p, m)) return { at: f.toLngLat(p), onTheWay: true, far: !corner };
    corner = true;
  }
  return { at: flag, onTheWay: false };
}
function pointAlong(line: XY[], m: number): XY {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const d = dist(a, b);
    if (m <= d && d > 0) return [a[0] + ((b[0] - a[0]) * m) / d, a[1] + ((b[1] - a[1]) * m) / d];
    m -= d;
  }
  return line.at(-1)!;
}

/** How far the longest club goes from here, roll and all. Null without clubs. */
export function reach(clubs: Club[], lie: Lie | null, mine?: LieChanges): number | null {
  const on = lie ?? 'fairway';
  const far = clubs.filter((c) => c.enabled && c.carry && canHit(c, on)).map((c) => (c.total ?? c.carry!.metres * 1.05) * effectOf(on, mine).carry);
  return far.length ? Math.max(...far) : null;
}

/** How far the longest club goes from one spot in this wind and over this ground, once the caddie has worked it out. */
export interface Stretch {
  /** The shot and the lie it is for. */
  on: string;
  at: LngLat;
  m: number;
  /** How many times it has changed for this spot. */
  tries: number;
}
/** On broken ground a few metres can change where the longest club stops, there and back for ever. So after this many answers from one spot the target only comes nearer. */
const TRIES = 4;
/**
 * A hole out of reach wants the longest club, so the target moves to where that one stops. With the usual reach it could suit a
 * shorter one. `m` is how far that club goes by the latest answer, and `far` what the target went by. Null when it can stay there.
 */
export function stretchTo(was: Stretch | null, on: string, at: LngLat, m: number, far: number): Stretch | null {
  const tries = was?.on === on && distanceM(was.at, at) < 0.1 ? was.tries : 0;
  return Math.abs(m - far) > 3 && (tries < TRIES || m < far) ? { on, at, m, tries: tries + 1 } : null;
}

export const headingTo = (from: LngLat, to: LngLat): number => bearing([0, 0], localFrame(from).toXY(to));

/** The way the player has been walking, from their last few positions. Null until they have gone far enough to tell. */
export function walking(trail: LngLat[]): number | null {
  const last = trail.at(-1);
  if (!last) return null;
  const f = localFrame(last);
  const back = trail.map(f.toXY).findLast((p) => Math.hypot(...p) >= 8);
  return back ? bearing(back, [0, 0]) : null;
}
/** Which way something is for someone walking on `facing`. */
export function whichWay(heading: number, facing: number): string {
  const turn = ((heading - facing + 540) % 360) - 180;
  const side = turn < 0 ? 'left' : 'right';
  const a = Math.abs(turn);
  return a <= 25 ? 'straight ahead' : a <= 65 ? `ahead to the ${side}` : a <= 120 ? `to your ${side}` : a <= 155 ? `behind you, to the ${side}` : 'behind you';
}
