/**
 * A shot worked back to what the same swing would have done from a good lie, on level ground, on a still day, in the air the
 * bag's distances were measured in. That is the only way a shot up a hill into the wind can be compared with the bag. Pure.
 */
import { measuredAir } from '../bag/estimate.ts';
import type { Bag, Club } from '../bag/model.ts';
import { tuneClub, type SwingSize } from '../caddie/calibrate.ts';
import { effectOf, type LieChanges } from '../caddie/lies.ts';
import { LEVEL, onSlope } from '../caddie/stance.ts';
import { partSwing, type Swing } from '../flight/clubs.ts';
import { airDensity, pressureAt, simulate, type Air, type Ground, type Landing } from '../flight/physics.ts';
import { roll, runOut } from '../flight/roll.ts';
import type { RangeSession, RangeShot } from '../range/types.ts';
import type { After, ShotFact } from './types.ts';

/** One swing with one club, ready to have its shots worked back. */
export interface Swung {
  swing: Swing;
  /** Speed for `carryM`, which is what the bag says it carries. */
  speed: number;
  carryM: number;
  landingDeg: number;
  /** Share of the carry it runs on normal ground. */
  run: number;
  bag: Bag;
}
export interface Levelled {
  /** What it would carry from a good lie. */
  carryM: number;
  /** When all that is known is that it finished on the green: the middle of that is `carryM`, and it is anywhere between these. */
  span?: [from: number, to: number];
  /** And from the lie it was hit from. */
  fromLieM: number;
  /** How far out that could be, two times in three: the position, the wind that day, and what the lie did. */
  unsureM: number;
}

const PARTS: Record<SwingSize, number> = { full: 1, threeQuarter: 0.86, half: 0.68 };

/** Null for a putter, or a club that can't be worked out. `usualM` stands in for a bag with no distance for it. */
export function swung(club: Club, size: SwingSize, bag: Bag, usualM: number): Swung | null {
  if (club.kind === 'putter') return null;
  const swings = tuneClub(club.carry || club.monitor?.ballSpeedMph ? club : { ...club, carry: { metres: usualM / PARTS[size], estimate: true } }, bag);
  const full = swings.find((t) => t.size === 'full');
  if (!full) return null;
  const t = swings.find((x) => x.size === size);
  if (t) return { swing: size === 'full' ? t.swing : partSwing(full.launch), speed: t.launch.ballSpeedMph, carryM: t.carry, landingDeg: t.landingDeg, run: t.roll / t.carry, bag };
  // Not a swing they have in the bag, so it is only for working from.
  return { swing: partSwing(full.launch), speed: full.launch.ballSpeedMph * PARTS[size], carryM: full.carry * PARTS[size], landingDeg: full.landingDeg, run: full.roll / full.carry, bag };
}

/** Coarser than the caddie's, and still within a centimetre or two. */
const STEP = 0.04;
/** A ball that got this small a share of the usual distance was topped, and there is nothing to work out. */
const TOPPED = 0.45;
/** Long grass and sand take most of a ball's run. An estimate, a touch over `GRIPS` in ../flight/roll.ts for the ones that ran in off the fairway. */
const GRIPPED = 0.35;
const LONG_GRASS = new Set<After | null>(['lightRough', 'heavyRough', 'fairwayBunker', 'greensideBunker', 'trees']);
/** Estimates of how far wrong each thing we correct for could be. The wind is a forecast, and trees and hills shelter a hole. */
const DOUBT = { wind: 0.35, noWind: 0.04, noTemp: 0.01, noHeight: 0.03, lie: 0.6, noLie: 0.03, stance: 0.5, noStance: 0.02, placedM: 5 };
/** About how much a wind along or across a shot does to it, as a share of its length for each km/h. */
export const WIND_SHARE = 0.004;
/** The slope where it came down is known for about this far round there. Short of that the ground is taken to run straight from the ball. */
const KNOWN_M = 25;

type How = { lies?: LieChanges | undefined; windGrowsWithHeight?: boolean };
/** Null when it can't be done: no length, or a hill the club can't get up. */
export function level(s: ShotFact, k: Swung, how: How = {}): Levelled | null {
  if (s.lengthM !== null || !s.green) return one(s, k, how);
  // Nobody marked where on the green. Leaving those out would leave only the ones that missed it, and every club would look short.
  const { frontM, backM, climbM } = s.green;
  const [a, b] = [frontM, backM].map((lengthM) => one({ ...s, lengthM, climbM, landPct: 0, unsureM: 0 }, k, how));
  if (!a || !b || b.carryM - a.carryM < 1) return null;
  return { carryM: (a.carryM + b.carryM) / 2, fromLieM: (a.fromLieM + b.fromLieM) / 2, span: [a.carryM, b.carryM], unsureM: Math.hypot((a.unsureM + b.unsureM) / 2, GREEN_M) };
}
/** How far out a green's drawn edge and the place the shot was hit from could be, together. */
const GREEN_M = 3;
function one(s: ShotFact, k: Swung, { lies, windGrowsWithHeight = false }: How): Levelled | null {
  const { bag } = k;
  const longM = s.lengthM;
  if (longM === null || longM <= 0) return null;
  const lie = effectOf(s.lie ?? 'fairway', lies);
  const swing: Swing = lie.spin === 1 ? k.swing : (v) => ({ ...k.swing(v), spinRpm: k.swing(v).spinRpm * lie.spin });
  const stance = s.stance ?? LEVEL;
  const air: Air = {
    density: airDensity(s.tempC ?? bag.measuredTempC, pressureAt(s.altitudeM ?? bag.measuredAltitudeM)),
    windAlong: (s.wind?.helpKmh ?? 0) / 3.6,
    windAcross: (s.wind?.acrossKmh ?? 0) / 3.6,
    windGrowsWithHeight,
  };
  const up = s.climbM ?? 0;
  const slope = Math.max(-0.4, Math.min(0.4, (s.landPct ?? 0) / 100));
  const near = Math.max(0.6 * longM, longM - KNOWN_M);
  const there = (x: number): number => up + (Math.max(near, Math.min(longM + KNOWN_M, x)) - longM) * slope;
  const ground: Ground = (x) => (x < near ? (there(near) * Math.max(0, x)) / near : there(x));
  const grip = LONG_GRASS.has(s.after) ? GRIPPED : 1;
  const run = (l: Landing): number =>
    l.hitWhileRising ? 0 : runOut(ground, l.carry, 0, grip * roll({ base: k.run * l.carry, baseLandingDeg: k.landingDeg, landingDeg: l.landingDeg, firmness: 'normal', slope }));
  const got = back(swing, (v) => onSlope(swing(v), stance), k, air, ground, longM, run);
  if (got === null) return null;
  const level = stance.upPct || stance.rightPct ? back(swing, swing, k, air, ground, longM, run) : got;
  const shares = [
    s.wind ? DOUBT.wind * WIND_SHARE * Math.abs(s.wind.helpKmh) : DOUBT.noWind,
    s.tempC === null ? DOUBT.noTemp : 0,
    s.climbM === null ? DOUBT.noHeight : 0,
    s.lie === null ? DOUBT.noLie : DOUBT.lie * Math.abs(1 - lie.carry),
    s.stance === null ? DOUBT.noStance : level ? DOUBT.stance * Math.abs(1 - level / got) : 0,
  ];
  return { carryM: got / lie.carry, fromLieM: got, unsureM: Math.hypot(s.unsureM ?? DOUBT.placedM, ...shares.map((x) => x * got)) };
}

/** How far out the share taken off for range balls could be, and the numbers on the range's flags. Estimates. */
const RANGE = { balls: 0.04, flagM: 3 };
/**
 * The same for a ball hit at a range, where what was written down is where it landed. `of` is how many were hit with this club in
 * the session. The balls that day were as good or as bad for all of them, so fifty say hardly more about the distance than ten do.
 */
export function levelRange(s: RangeShot, session: RangeSession, k: Swung, of: number): Levelled | null {
  const { bag } = k;
  const air: Air = {
    density: airDensity(session.tempC ?? bag.measuredTempC, pressureAt(session.altitudeM ?? bag.measuredAltitudeM)),
    windAlong: (session.wind?.helpKmh ?? 0) / 3.6,
    windAcross: (session.wind?.acrossKmh ?? 0) / 3.6,
  };
  const got = back(k.swing, k.swing, k, air, () => 0, s.carryM / (1 - Math.min(0.5, session.ballShare)), () => 0);
  if (got === null) return null;
  const wind = session.wind ? DOUBT.wind * WIND_SHARE * Math.abs(session.wind.helpKmh) : DOUBT.noWind;
  return { carryM: got, fromLieM: got, unsureM: Math.hypot(RANGE.flagM, Math.sqrt(of) * got * Math.hypot(RANGE.balls, wind)) };
}

/**
 * The carry in the bag's own air of a swing that finished `longM` away in this one. `there` is that swing as it was hit, from the
 * slope it was on. Read off the straight line between two swings that finish either side of it, or close by.
 */
function back(swing: Swing, there: Swing, k: Swung, air: Air, ground: Ground, longM: number, run: (l: Landing) => number): number | null {
  const still = measuredAir(k.bag);
  const went = (v: number): number => {
    const l = simulate(there(v), air, { ground, step: STEP }).landing;
    return l ? Math.hypot(l.carry, l.side) + run(l) : 0;
  };
  const usual = (v: number): number => simulate(swing(v), still, { step: STEP }).landing?.carry ?? 0;
  const near = (a: number): number => {
    const change = Math.max(0.6, Math.min(1.5, longM / a)) ** 0.7;
    return Math.abs(change - 1) < 0.02 ? (change < 1 ? 0.98 : 1.02) : change;
  };
  let [v, a] = [k.speed, went(k.speed)];
  if (!a) return null;
  if (longM < TOPPED * a) return (usual(v) * longM) / a;
  let w = v * near(a);
  let c = went(w);
  if (Math.abs(c - longM) > FAR_M && c) {
    [v, a] = [w, c];
    w = v * near(a);
    c = went(w);
  }
  if (Math.abs(c - a) < 0.3) return null;
  const [b, d] = [usual(v), usual(w)];
  const got = b + ((longM - a) * (d - b)) / (c - a);
  return got > 0 && got < 2 * k.carryM ? got : null;
}
/** Further out than this after one step, and it takes another. */
const FAR_M = 4;
