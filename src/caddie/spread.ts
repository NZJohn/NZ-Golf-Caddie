/**
 * Where a player's shots finish round the one they meant: a few hundred of them, the same ones every time.
 *
 * Not a tidy oval. Most are struck well enough and scatter evenly. Some are caught thin or heavy and come up short, more
 * of them the higher the handicap. Every figure is an estimate until the player's own shots say better, and then
 * `Club.scatter` has them.
 */
import { estimateSpread, type Spread } from '../bag/estimate.ts';
import { curveOf, type Club, type Shape } from '../bag/model.ts';
import type { SwingSize } from './calibrate.ts';

export interface PatternQuestion {
  club: Club;
  size: SwingSize;
  /** What this swing carries from this lie on a still day. */
  carryM: number;
  handicap: number | null;
  leftHanded?: boolean | undefined;
  /** `LieEffect.spread`. */
  lieSpread: number;
  /** How far out the position could be. Null when it is known. */
  accuracyM: number | null;
}
export interface Pattern {
  carryM: number;
  /** About two shots in three finish within this of the middle, long or short, and the same for side to side. */
  depthM: number;
  sideM: number;
  /** Share of shots caught badly. */
  bad: number;
  /** Where the usual miss pulls the middle, in shares of `depthM` and `sideM`. */
  pull: [long: number, right: number];
  /** Metres right (+) or left of the target that the player's own shots finish round. Missing when only the usual miss is known. */
  rightM?: number;
  /** For a shot that curves: how much shorter one that finishes right is, or left for a left-hander. */
  lean: number;
  /** The way it curves, whichever hand the player is: see `curveOf`. */
  shape: Shape;
}

/** Harder to judge than a full swing. */
const PART_SWING = 1.2;
/** A phone's accuracy is the ring it is in two times in three, and this turns that into one direction of it. */
export const RING = 1.5;
const clampHandicap = (h: number | null): number => Math.max(-5, Math.min(54, h ?? 20));
const MOST_BAD = 0.35;

/** Two shots in three from a good lie finish within this, long or short and to the side. From the player's own shots with the club once there are some. */
export const spreadOf = ({ kind, scatter: own }: Pick<Club, 'kind' | 'scatter'>, carryM: number, handicap: number | null): Spread =>
  own ? { depth: own.depth * carryM, side: own.side * carryM, shots: own.shots } : estimateSpread(kind === 'putter' ? 'wedge' : kind, carryM, handicap);

export function patternOf(q: PatternQuestion): Pattern {
  const { club } = q;
  const own = club.scatter;
  const usual = spreadOf(club, q.carryM, q.handicap);
  const gps = (q.accuracyM ?? 0) / RING;
  const part = q.size === 'full' ? 1 : PART_SWING;
  const miss = club.miss === 'left' ? [0, -1] : club.miss === 'right' ? [0, 1] : club.miss === 'short' ? [-1, 0] : club.miss === 'long' ? [1, 0] : [0, 0];
  return {
    carryM: q.carryM,
    depthM: Math.hypot(usual.depth * q.lieSpread * part, gps),
    sideM: Math.hypot(usual.side * q.lieSpread, gps),
    bad: Math.min(MOST_BAD, (own?.bad ?? 0.06 + 0.006 * Math.max(0, clampHandicap(q.handicap))) * Math.sqrt(q.lieSpread)),
    pull: [miss[0]!, own ? 0 : miss[1]!],
    ...(own && { rightM: own.right * q.carryM }),
    lean: club.shape === 'straight' ? 0 : q.leftHanded ? -0.3 : 0.3,
    shape: curveOf(club.shape, q.leftHanded),
  };
}

/** How far the usual miss moves the middle, and how much longer that side's misses are than the other's. */
const PULL = 0.25;
const SKEW = 0.25;
/** The two together: where the middle of the shots ends up, as a share of the scatter. */
export const MISS_SHIFT = 0.45;
/** Share of the carry a bad strike loses. Small losses are commoner than big ones. */
export const [LEAST_LOST, MOST_LOST] = [0.08, 0.38];
/** Bad strikes are outside the usual spread nearly always, so the good ones sit closer in, by this, for the two in three to hold. */
export const goodShare = (bad: number): number => 1 - 1.15 * bad + 0.8 * bad * bad;

/** One shot from four numbers between 0 and 1: metres long (+) or short, and right (+) or left, of the one intended. */
function strike(p: Pattern, a: number, b: number, c: number, d: number): [long: number, right: number] {
  const lopsided = (z: number, way: number) => z * (1 + SKEW * way * Math.sign(z)) + PULL * way;
  const bad = c < p.bad;
  const wide = lopsided(bell(b), p.pull[1]);
  let long = lopsided(bell(a), p.pull[0]) * p.depthM * goodShare(p.bad) - p.lean * wide * p.depthM * 0.6;
  if (bad) long -= p.carryM * (LEAST_LOST + (MOST_LOST - LEAST_LOST) * d * d);
  return [Math.max(5 - p.carryM, long), wide * p.sideM * (bad ? 1.3 : 0.94) + (p.rightM ?? 0)];
}

/** The same numbers do for every club, so they are only worked out once. */
const drawn: [number, number, number, number][] = [];
/** `count` shots as long, right, long, right and so on. Any share of them from the front is a fair sample as well. */
export function scatter(p: Pattern, count: number): Float32Array {
  const out = new Float32Array(count * 2);
  for (let i = drawn.length; i < count; i++) drawn.push([spaced(i, 2), spaced(i, 3), spaced(i, 5), spaced(i, 7)]);
  for (let i = 0; i < count; i++) {
    const [long, right] = strike(p, ...drawn[i]!);
    out[2 * i] = long;
    out[2 * i + 1] = right;
  }
  return out;
}
/** A single shot, for a practice round. `next` gives numbers from 0 to 1. */
export const oneShot = (p: Pattern, next: () => number): [long: number, right: number] => strike(p, next(), next(), next(), next());

/** Evenly spread numbers with no pattern to them (Halton), so a few hundred do the work of thousands thrown at random. */
export function spaced(i: number, base: number): number {
  let [f, r] = [1, 0];
  for (let n = i + 1; n > 0; n = Math.floor(n / base)) {
    f /= base;
    r += f * (n % base);
  }
  return r;
}
/** Two in three within 1 of the middle, and nothing past 2.6. */
export function bell(u: number): number {
  const q = Math.min(u, 1 - u);
  if (q < 0.0047) return u < 0.5 ? -2.6 : 2.6;
  const t = Math.sqrt(-2 * Math.log(q)); // Hastings' sum, good to 0.0005
  const z = t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t);
  return u < 0.5 ? -z : z;
}

export interface Oval {
  /** Middle of the shots, along and to the right. */
  along: number;
  right: number;
  /** From the middle to its edge, each way. */
  alongM: number;
  acrossM: number;
}
/** The ellipse two shots in three finish inside, from where they finished: along, right, along, right and so on. */
export function ovalOf(points: ArrayLike<number>): Oval {
  const n = points.length / 2;
  const xs = Array.from({ length: n }, (_, i) => points[2 * i]!);
  const ys = Array.from({ length: n }, (_, i) => points[2 * i + 1]!);
  const sorted = (v: number[]) => [...v].sort((a, b) => a - b);
  const mid = (v: number[]) => sorted(v)[Math.floor(n / 2)]!;
  const [along, right] = [mid(xs), mid(ys)];
  const wide = (v: number[], m: number) => Math.max(0.5, sorted(v.map((x) => Math.abs(x - m)))[Math.floor(n * 0.667)]!);
  const [a, b] = [wide(xs, along), wide(ys, right)];
  const grow = sorted(xs.map((x, i) => Math.hypot((x - along) / a, (ys[i]! - right) / b)))[Math.floor(n * 0.667)]!;
  return { along, right, alongM: a * grow, acrossM: b * grow };
}

/** Estimate: how far a usual draw or fade starts off the line it comes back to, as a share of its length. */
const CURVE = 0.045;
/** Metres to the right of the straight line between ball and landing, `share` of the way there. A right-hander's draw starts right. */
export const curveAt = (shape: Club['shape'], carryM: number, share: number): number =>
  shape === 'straight' ? 0 : (shape === 'draw' ? 1 : -1) * CURVE * carryM * share * (1 - share);
