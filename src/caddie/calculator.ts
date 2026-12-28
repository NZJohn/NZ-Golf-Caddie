import type { Bag, Club } from '../bag/model.ts';
import { estimateSpread, type Spread } from '../bag/estimate.ts';
import { speedForCarry } from '../flight/clubs.ts';
import { airDensity, pressureAt, simulate, type Air } from '../flight/physics.ts';
import { roll, type Firmness } from '../flight/roll.ts';
import { measuredAir, tuneClub, type SwingSize, type TunedSwing } from './calibrate.ts';
import { windParts } from './wind.ts';

export interface Conditions {
  /** Metres, level distance to the target. */
  distance: number;
  /** Target above (+) or below (−) the ball, metres. */
  height: number;
  windKmh: number;
  /** Where the wind comes from, clockwise from the target line. 0 is a headwind. */
  windFromDeg: number;
  tempC: number;
  altitudeM: number;
  firmness: Firmness;
  from: 'tee' | 'ground';
  /** Judge clubs by where the ball stops, or where it lands. */
  aimFor: 'stop' | 'land';
  windGrowsWithHeight: boolean;
}

export interface Option {
  clubId: string;
  name: string;
  size: SwingSize;
  /** In these conditions. */
  carry: number;
  finish: number;
  /** Past the target is positive, short is negative. */
  past: number;
  /** Where the ball drifts to, positive right. Aim the other way. */
  drift: number;
  apex: number;
  landingDeg: number;
  estimate: boolean;
  path: [number, number][];
}

export interface PlaysLike {
  total: number;
  /** Metres each part adds. They sum to total minus the actual distance. */
  elevation: number;
  wind: number;
  air: number;
}

export type Verdict = 'ok' | 'too-far' | 'too-close';
export type Problem = 'no-clubs' | 'cannot-reach-height';

export interface Answer {
  problem: null;
  verdict: Verdict;
  best: Option;
  spread: Spread;
  /** The next full swing longer and shorter than the recommendation, if there is one. */
  longer: Option | null;
  shorter: Option | null;
  playsLike: PlaysLike | null;
}
export type Result = Answer | { problem: Problem };

export const airFor = (c: Pick<Conditions, 'tempC' | 'altitudeM' | 'windKmh' | 'windFromDeg' | 'windGrowsWithHeight'>): Air => {
  const w = windParts(c.windKmh, c.windFromDeg);
  return {
    density: airDensity(c.tempC, pressureAt(c.altitudeM)),
    windAlong: w.along,
    windAcross: w.across,
    windGrowsWithHeight: c.windGrowsWithHeight,
  };
};

/** A part swing has to be this much closer to beat a full one. They are harder to judge. */
const PART_SWING_COST = 3;
/** Further than this from the longest or shortest swing and the honest answer is "out of range". */
const OUT_OF_RANGE = 8;

export function recommend(bag: Bag, clubs: Club[], c: Conditions): Result {
  const usable = clubs.filter((k) => k.enabled && k.kind !== 'putter' && (c.from === 'tee' || k.kind !== 'driver' || k.offGround));
  const tuned = usable.flatMap((club) => tuneClub(club, bag).map((t) => ({ club, t })));
  if (!tuned.length) return { problem: 'no-clubs' };

  const air = airFor(c);
  const options: { o: Option; club: Club; t: TunedSwing }[] = [];
  for (const { club, t } of tuned) {
    const f = simulate(t.launch, air, { targetHeight: c.height, pathStep: 0.12 });
    if (!f.landing) continue;
    const run = roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg: f.landing.landingDeg, firmness: c.firmness, slope: 0 });
    const finish = f.landing.carry + run;
    const path: [number, number][] = [];
    for (let i = 0; i < f.path.length; i += 3) path.push([f.path[i]!, f.path[i + 2]!]);
    options.push({
      club,
      t,
      o: {
        clubId: club.id,
        name: club.name,
        size: t.size,
        carry: f.landing.carry,
        finish,
        past: (c.aimFor === 'stop' ? finish : f.landing.carry) - c.distance,
        drift: f.landing.side,
        apex: f.apex,
        landingDeg: f.landing.landingDeg,
        estimate: t.carryIsEstimate,
        path,
      },
    });
  }
  if (!options.length) return { problem: 'cannot-reach-height' };

  const cost = (x: Option) => Math.abs(x.past) + (x.size === 'full' ? 0 : PART_SWING_COST);
  const best = options.reduce((a, b) => (cost(b.o) < cost(a.o) ? b : a));
  const full = options.filter((x) => x.o.size === 'full' && x.club.id !== best.club.id).map((x) => x.o);
  const longer = full.filter((x) => x.past > best.o.past).sort((a, b) => a.past - b.past)[0] ?? null;
  const shorter = full.filter((x) => x.past < best.o.past).sort((a, b) => b.past - a.past)[0] ?? null;

  const furthest = Math.max(...options.map((x) => x.o.past));
  const nearest = Math.min(...options.map((x) => x.o.past));
  return {
    problem: null,
    verdict: furthest < -OUT_OF_RANGE ? 'too-far' : nearest > OUT_OF_RANGE ? 'too-close' : 'ok',
    best: best.o,
    spread: estimateSpread(best.club.kind as Exclude<Club['kind'], 'putter'>, best.o.carry, bag.handicap),
    longer,
    shorter,
    playsLike: playsLike(usualClub(tuned.map((x) => x.t), c.distance), bag, c, air),
  };
}

/**
 * Plays-like is worked out with the club the player would hit this far on a calm flat day, not
 * the one recommended. Clubs react differently to wind and height, and this way the number does
 * not jump when the recommendation changes. It is also what reproduces the brief's table.
 */
function usualClub(tuned: TunedSwing[], distance: number): TunedSwing {
  return tuned
    .filter((t) => t.size === 'full')
    .reduce((a, b) => (Math.abs(b.carry - distance) < Math.abs(a.carry - distance) ? b : a));
}

/**
 * The flat, still carry, in the conditions the bag was measured in, that needs the same swing.
 * Parts are added one at a time in a fixed order (height, wind, air), so they always sum.
 */
export function playsLike(t: TunedSwing, bag: Bag, c: Conditions, air: Air): PlaysLike | null {
  const base = measuredAir(bag);
  const flatFor = (a: Air, height: number): number | null => {
    const v = speedForCarry(t.swing, c.distance, a, height);
    return v === null ? null : (simulate(t.swing(v), base).landing?.carry ?? null);
  };
  const up = flatFor(base, c.height);
  const windy = flatFor({ ...air, density: base.density }, c.height);
  const all = flatFor(air, c.height);
  if (up === null || windy === null || all === null) return null;
  return { total: all, elevation: up - c.distance, wind: windy - up, air: all - windy };
}
