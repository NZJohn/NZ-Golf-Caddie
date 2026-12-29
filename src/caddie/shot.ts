/**
 * Club advice for a shot on a real course: the calculator's flight, over the course's own ground.
 *
 * In a competition this returns the distance and nothing else, so no screen can show what the Rules don't allow
 * (Rule 4.3a: no height changes, no suggested club or line). Keep that here and not in the screens.
 */
import type { Bag } from '../bag/model.ts';
import type { Course } from '../course/mine.ts';
import { sampleTerrain, type Terrain } from '../course/terrain.ts';
import type { Ground } from '../flight/physics.ts';
import type { Firmness } from '../flight/roll.ts';
import { bearing, distanceM, localFrame, type LngLat } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import type { Lie, Wind } from '../round/types.ts';
import { recommend, type Answer, type Problem, type TunedBag } from './calculator.ts';
import { fromLie } from './calibrate.ts';
import { canHit, effectOf, type LieEffect } from './lies.ts';
import { relativeWind } from './wind.ts';

export interface ShotSetup {
  from: LngLat;
  target: LngLat;
  lie: Lie;
  wind: Wind | null;
  tempC: number | null;
  pressureHpa: number | null;
  firmness: Firmness;
  windGrowsWithHeight: boolean;
  /** Typed from a laser, and used instead of the measured distance. */
  laserM: number | null;
  competition: boolean;
  /** The player's own figures for this lie, if they changed them. */
  effect?: LieEffect | undefined;
  /** How far out the position could be. It widens the scatter. */
  accuracyM?: number | null;
}

/** Heights in rows across the line of play, metres above the ball. The first row is level with the ball and starts on the left. */
export interface GroundStrip {
  stepM: number;
  halfWidthM: number;
  lengthM: number;
  heights: Float32Array;
}
/** Everything the background worker needs, small enough to send with every question. */
export interface ShotQuestion {
  setup: ShotSetup;
  distanceM: number;
  /** Ground under and around the line. Null where heights aren't good enough. */
  ground: GroundStrip | null;
  /** Target above (+) or below (−) the ball. */
  climbM: number | null;
  /** Of the ball above the sea. Any heights are good enough for that. */
  altitudeM: number | null;
  /** Stretches of the line where a ball doesn't run: bunkers, and off the fairway where the map has one. */
  rough: [from: number, to: number][];
}

export type ShotAdvice =
  /** All there is in a competition, and all there can be without clubs. */
  | { kind: 'distance'; distanceM: number }
  | { kind: 'problem'; distanceM: number; problem: Problem | 'no-club-for-lie'; climbM: number | null }
  /** A putt, or closer than any swing in the bag. Chipping has no advice yet, and a full swing would be nonsense. */
  | { kind: 'short'; distanceM: number; climbM: number | null; where: 'green' | 'bunker' | 'near' }
  | {
      kind: 'advice';
      distanceM: number;
      /** Null when heights aren't good enough, which the screen has to say. */
      climbM: number | null;
      answer: Answer;
      /** What couldn't be counted, in words fit to show. */
      missing: string[];
    };

const STEP = 2;
const HALF_WIDTH = 24;
/** Ground past the target, for clubs that go further and for the run. */
const BEYOND = 90;

export function shotQuestion(course: Course, terrain: Terrain | null, setup: ShotSetup): ShotQuestion {
  const measured = distanceM(setup.from, setup.target);
  const d = setup.laserM ?? measured;
  if (setup.competition) return { setup, distanceM: d, ground: null, climbM: null, altitudeM: null, rough: [] };
  const strip = terrain?.meta.ground.source === 'lidar-1m' && measured >= 1 ? groundStrip(terrain, setup.from, setup.target, d) : null;
  const above = terrain ? sampleTerrain(terrain, 'ground', ...toNZTM(setup.from)) : NaN;
  return { setup, distanceM: d, ground: strip, climbM: strip && groundOf(strip)(d, 0), altitudeM: Number.isNaN(above) ? null : above, rough: roughOn(course, setup.from, setup.target, d) };
}

/** Gaps this short between a fairway and a green are how they were drawn, and are mown. */
const DRAWN_APART = 8;
function roughOn({ pack }: Course, from: LngLat, target: LngLat, d: number): [number, number][] {
  const f = localFrame(from);
  const [tx, ty] = f.toXY(target);
  const measured = Math.hypot(tx, ty);
  if (measured < 1) return [];
  const mown: [number, number][] = [];
  const sand: [number, number][] = [];
  let fairway = false;
  for (const { kind, geometry: g } of pack.features) {
    if (g.type !== 'Polygon' || (kind !== 'fairway' && kind !== 'green' && kind !== 'tee' && kind !== 'bunker')) continue;
    const at = g.coordinates.flatMap((ring) => crossings(ring.map(f.toXY), tx / measured, ty / measured)).sort((a, b) => a - b);
    for (let i = 0; i + 1 < at.length; i += 2) {
      if (at[i + 1]! <= 0) continue;
      const part: [number, number] = [(at[i]! * d) / measured, (at[i + 1]! * d) / measured];
      if (kind === 'bunker') sand.push(part);
      else mown.push(part);
      fairway ||= kind === 'fairway';
    }
  }
  if (!fairway) return sand;
  let end = -Infinity;
  for (const [a, b] of mown.sort((x, y) => x[0] - y[0])) {
    if (a - end > DRAWN_APART) sand.push([end, a]);
    end = Math.max(end, b);
  }
  return [...sand, [end, Infinity]];
}
/** Where a ring crosses the line of play, metres from the ball along the way `ux`, `uy`. */
function crossings(ring: [number, number][], ux: number, uy: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = [ring[i - 1]!, ring[i]!];
    const [p, q] = [a[0] * uy - a[1] * ux, b[0] * uy - b[1] * ux];
    if (p > 0 !== q > 0) {
      const k = p / (p - q);
      out.push((a[0] + (b[0] - a[0]) * k) * ux + (a[1] + (b[1] - a[1]) * k) * uy);
    }
  }
  return out;
}

/**
 * With a laser distance the strip is stretched or shrunk to fit it. The laser is right about how far, and the map about
 * the height at both ends. Null when either end is off the edge of the heights.
 */
function groundStrip(t: Terrain, from: LngLat, target: LngLat, d: number): GroundStrip | null {
  const [a, b] = [toNZTM(from), toNZTM(target)];
  const ux = (b[0] - a[0]) / d;
  const uy = (b[1] - a[1]) / d;
  const at = (along: number, right: number): number => sampleTerrain(t, 'ground', a[0] + ux * along + uy * right, a[1] + uy * along - ux * right);
  const start = at(0, 0);
  if (Number.isNaN(start) || Number.isNaN(at(d, 0))) return null;
  const across = (2 * HALF_WIDTH) / STEP + 1;
  const rows = Math.ceil((d + BEYOND) / STEP) + 1;
  const heights = new Float32Array(rows * across);
  for (let i = 0; i < rows; i++) for (let j = 0; j < across; j++) heights[i * across + j] = at(i * STEP, j * STEP - HALF_WIDTH) - start;
  fill(heights, across);
  return { stepM: STEP, halfWidthM: HALF_WIDTH, lengthM: (rows - 1) * STEP, heights };
}
/** Gaps in the survey, and anywhere past its edge, carry on level from the last height known. */
function fill(h: Float32Array, across: number): void {
  const middle = (across - 1) / 2;
  for (let row = 0; row < h.length; row += across) {
    const side = (j: number, back: number) => {
      if (Number.isNaN(h[row + j]!)) h[row + j] = h[row + j + back]!;
    };
    if (Number.isNaN(h[row + middle]!)) h[row + middle] = row ? h[row - across + middle]! : 0;
    for (let j = middle + 1; j < across; j++) side(j, -1);
    for (let j = middle - 1; j >= 0; j--) side(j, 1);
  }
}

/** Metres in front of the ball where a bank doesn't stop it. A position 5 m out would put the ball behind lips and banks that aren't in its way. */
const CLEAR_START = 15;

/** The strip as the flight engine wants it: metres along and to the right of the line of play. */
export function groundOf(s: GroundStrip): Ground {
  const across = (2 * s.halfWidthM) / s.stepM + 1;
  const rows = s.lengthM / s.stepM;
  return (x, y) => {
    const u = Math.max(0, Math.min(rows, x / s.stepM));
    const v = Math.max(0, Math.min(across - 1, (y + s.halfWidthM) / s.stepM));
    const i = Math.min(rows - 1, Math.floor(u));
    const j = Math.min(across - 2, Math.floor(v));
    const [fu, fv] = [u - i, v - j];
    const k = i * across + j;
    const h = s.heights;
    return (h[k]! * (1 - fv) + h[k + 1]! * fv) * (1 - fu) + (h[k + across]! * (1 - fv) + h[k + across + 1]! * fv) * fu;
  };
}
const clearStart = (g: Ground): Ground => (x, y) => (x < CLEAR_START ? Math.min(0, g(x, y)) : g(x, y));

const LEVEL: Ground = () => 0;

/** Which way the shot goes, by the compass. */
export const lineOf = (from: LngLat, target: LngLat): number => bearing([0, 0], localFrame(from).toXY(target));

/** Runs in the background worker. `tuned` is every swing in the bag, from `tuneBag`. */
export function adviseShot(q: ShotQuestion, bag: Bag, tuned: TunedBag): ShotAdvice {
  const { setup: s, distanceM: distance, climbM } = q;
  if (s.competition) return { kind: 'distance', distanceM: distance };
  // How far, and nothing about the ground: any help to read a putt is left out (DECISIONS 41 and 63).
  if (s.lie === 'green') return { kind: 'short', distanceM: distance, climbM: null, where: 'green' };
  if (!tuned.length) return { kind: 'problem', distanceM: distance, problem: 'no-clubs', climbM };
  const effect = effectOf(s.lie, s.effect && { [s.lie]: s.effect });
  const usable = fromHere(tuned.filter(({ club }) => canHit(club, s.lie)), effect, bag);
  if (!usable.length) return { kind: 'problem', distanceM: distance, problem: 'no-club-for-lie', climbM };

  const answer = recommend(
    bag,
    usable,
    {
      distance,
      height: climbM ?? 0,
      windKmh: s.wind?.kmh ?? 0,
      windFromDeg: s.wind ? relativeWind(s.wind.fromDeg, lineOf(s.from, s.target)) : 0,
      tempC: s.tempC ?? bag.measuredTempC,
      altitudeM: q.altitudeM ?? bag.measuredAltitudeM,
      pressureHpa: s.pressureHpa,
      firmness: s.firmness,
      from: 'tee', // clubs that can't be hit from here are already out
      aimFor: 'stop',
      windGrowsWithHeight: s.windGrowsWithHeight,
    },
    q.ground ? clearStart(groundOf(q.ground)) : LEVEL,
    (x) => q.rough.some(([a, b]) => x >= a && x < b),
  );
  if (answer.problem !== null) return { kind: 'problem', distanceM: distance, problem: answer.problem, climbM };
  if (answer.verdict === 'too-close') return { kind: 'short', distanceM: distance, climbM, where: s.lie === 'greensideBunker' || s.lie === 'fairwayBunker' ? 'bunker' : 'near' };
  const wider = (m: number) => Math.hypot(m * effect.spread, s.laserM === null ? (s.accuracyM ?? 0) : 0);
  const spread = { ...answer.spread, depth: wider(answer.spread.depth), side: wider(answer.spread.side) };
  return { kind: 'advice', distanceM: distance, climbM, answer: { ...answer, spread }, missing: missing(q) };
}

/** Kept for the next question, which is nearly always from the same bag and the same lie. `of` is the very swings it came from. */
let kept: { key: string; of: TunedBag; from: TunedBag } | null = null;
export function fromHere(tuned: TunedBag, effect: LieEffect, bag: Bag): TunedBag {
  if (effect.carry === 1 && effect.spin === 1) return tuned;
  const key = JSON.stringify([effect, bag]);
  if (kept?.key !== key || kept.of.length !== tuned.length || kept.of.some((x, i) => x.t !== tuned[i]!.t)) {
    const from = tuned.flatMap(({ club, t }) => {
      const got = fromLie(t, effect, bag);
      return got ? [{ club, t: got }] : [];
    });
    kept = { key, of: tuned, from };
  }
  return kept.from;
}

function missing(q: ShotQuestion): string[] {
  const out: string[] = [];
  if (!q.ground) out.push('No laser heights here, so hills aren’t counted');
  if (!q.setup.wind) out.push('No forecast, so wind isn’t counted');
  else if (q.setup.tempC === null) out.push('No forecast, so the temperature isn’t counted');
  return out;
}
