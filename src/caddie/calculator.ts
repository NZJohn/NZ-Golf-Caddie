import type { Bag, Club } from '../bag/model.ts';
import { estimateSpread, measuredAir, type Spread } from '../bag/estimate.ts';
import { speedForCarry } from '../flight/clubs.ts';
import { airDensity, pressureAt, simulate, type Air } from '../flight/physics.ts';
import { roll, type Firmness } from '../flight/roll.ts';
import { tuneClub, type SwingSize, type TunedSwing } from './calibrate.ts';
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
/** Metres of height to spare over a target above the ball. Less than this is a gamble. */
const BARELY_CLEARS = 2;
/** Further than this from the longest or shortest swing and the honest answer is "out of range". */
const OUT_OF_RANGE = 8;

/** Tuning is the slow part and only changes when the bag does, so it is done once and reused. */
export type TunedBag = { club: Club; t: TunedSwing }[];
export const tuneBag = (bag: Bag, clubs: Club[]): TunedBag =>
  clubs.filter((k) => k.enabled).flatMap((club) => tuneClub(club, bag).map((t) => ({ club, t })));

export function recommend(bag: Bag, whole: TunedBag, c: Conditions): Result {
  const tuned = whole.filter(({ club }) => c.from === 'tee' || club.kind !== 'driver' || club.offGround);
  if (!tuned.length) return { problem: 'no-clubs' };

  const air = airFor(c);
  const all: { o: Option; club: Club; t: TunedSwing }[] = [];
  for (const { club, t } of tuned) {
    const f = simulate(t.launch, air, { targetHeight: c.height, targetDistance: c.distance, pathStep: 0.12 });
    if (!f.landing) continue;
    const run = roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg: f.landing.landingDeg, firmness: c.firmness, slope: 0 });
    const finish = f.landing.carry + run;
    const path: [number, number][] = [];
    for (let i = 0; i < f.path.length; i += 3) path.push([f.path[i]!, f.path[i + 2]!]);
    all.push({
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
  // A long club that only just climbs to a high target can land short of a shorter, higher one. Nobody
  // should be told to hit it: a slightly thin strike never gets there. One that clears it easily and
  // runs on further is fine.
  const outdone = (x: (typeof all)[number]) =>
    c.height > 0 &&
    x.o.size === 'full' &&
    all.some(
      (y) =>
        y.o.size === 'full' && y.t.carry < x.t.carry && (y.o.past >= x.o.past || (x.o.apex - c.height < BARELY_CLEARS && y.o.carry >= x.o.carry)),
    );
  const options = all.filter((x) => !outdone(x));
  if (!options.length) return { problem: 'cannot-reach-height' };

  const cost = (x: Option) => Math.abs(x.past) + (x.size === 'full' ? 0 : PART_SWING_COST);
  const best = options.reduce((a, b) => (cost(b.o) < cost(a.o) ? b : a));
  const full = options.filter((x) => x.o.size === 'full' && x !== best).map((x) => x.o);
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
    playsLike: playsLike(tuned.map((x) => x.t), bag, c, air),
  };
}

interface Mark {
  t: TunedSwing;
  /** Where it comes down in the conditions being asked about. */
  lands: number;
}

/**
 * The flat, still carry that gives the same result. It is read off between the two full swings
 * that land either side of the target in these conditions, so it always agrees with the club that
 * gets there and never jumps from one metre to the next. Past either end of the bag, the end club
 * is swung harder or softer. With one club that is the whole calculation, as in the brief's table.
 *
 * Parts are added one at a time in a fixed order (height, wind, air), so they always sum.
 */
export function playsLike(swings: TunedSwing[], bag: Bag, c: Conditions, air: Air): PlaysLike | null {
  const base = measuredAir(bag);
  const target = { targetHeight: c.height, targetDistance: c.distance };
  const full = swings.filter((t) => t.size === 'full').sort((x, y) => x.carry - y.carry);
  const flatFor = (a: Air): number | null => {
    // Shortest club first. One that lands no further than a shorter club, such as a 3-wood that only
    // just climbs to a high target, would make the scale run backwards, so it is left out.
    let under: Mark | null = null;
    let over: Mark | null = null;
    for (const t of full) {
      const lands = simulate(t.launch, a, target).landing?.carry;
      if (lands === undefined || lands <= (under?.lands ?? 0)) continue;
      if (lands <= c.distance) under = { t, lands };
      else {
        over = { t, lands };
        break;
      }
    }
    if (under && over) return under.t.carry + ((c.distance - under.lands) / (over.lands - under.lands)) * (over.t.carry - under.t.carry);
    const end = (under ?? over)?.t;
    const v = end ? speedForCarry(end.swing, c.distance, a, c.height) : null;
    return v === null ? null : (simulate(end!.swing(v), base).landing?.carry ?? null);
  };
  const up = flatFor(base);
  const windy = flatFor({ ...air, density: base.density });
  const all = flatFor(air);
  if (up === null || windy === null || all === null) return null;
  return { total: all, elevation: up - c.distance, wind: windy - up, air: all - windy };
}
