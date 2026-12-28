import type { Bag, Club } from '../bag/model.ts';
import { estimateSpread, measuredAir, type Spread } from '../bag/estimate.ts';
import { speedForCarry } from '../flight/clubs.ts';
import { airDensity, pressureAt, simulate, type Air, type Flight, type Ground } from '../flight/physics.ts';
import { roll, runOut, type Firmness } from '../flight/roll.ts';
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
  /** Measured or forecast, at the ground there. Used instead of the altitude when it is known. */
  pressureHpa?: number | null;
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
  /** What the ball is sitting in. 0 on a good lie, and always in the calculator. */
  lie: number;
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

export const airFor = (c: Pick<Conditions, 'tempC' | 'altitudeM' | 'pressureHpa' | 'windKmh' | 'windFromDeg' | 'windGrowsWithHeight'>): Air => {
  const w = windParts(c.windKmh, c.windFromDeg);
  return {
    density: airDensity(c.tempC, c.pressureHpa ?? pressureAt(c.altitudeM)),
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

interface Landed {
  flight: Flight;
  carry: number;
  run: number;
  drift: number;
  landingDeg: number;
}
function landOnLevel(t: TunedSwing, air: Air, c: Conditions): Landed | null {
  const flight = simulate(t.launch, air, { targetHeight: c.height, targetDistance: c.distance, pathStep: 0.12 });
  if (!flight.landing) return null;
  const { carry, side, landingDeg } = flight.landing;
  return { flight, carry, run: roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg, firmness: c.firmness, slope: 0 }), drift: side, landingDeg };
}
/** Flown twice: once at the target to see where the wind takes it, then aimed off by that much, over the ground it really crosses. */
function landOnGround(t: TunedSwing, air: Air, c: Conditions, ground: Ground): Landed | null {
  const first = simulate(t.launch, air, { ground }).landing;
  if (!first) return null;
  const startDeg = (-Math.atan2(first.side, first.carry) * 180) / Math.PI;
  const flight = simulate({ ...t.launch, startDeg }, air, { ground, pathStep: 0.12 });
  if (!flight.landing) return null;
  const { carry, side, landingDeg, hitWhileRising } = flight.landing;
  const slope = (ground(carry + 2, side) - ground(carry - 2, side)) / 4;
  const run = hitWhileRising ? 0 : runOut(ground, carry, side, roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg, firmness: c.firmness, slope }));
  return { flight, carry, run, drift: first.side, landingDeg };
}

/** With `ground`, over the real ground from the ball to the target and beyond. Without, to a level spot `c.height` up or down. */
export function recommend(bag: Bag, whole: TunedBag, c: Conditions, ground?: Ground): Result {
  const tuned = whole.filter(({ club }) => c.from === 'tee' || club.kind !== 'driver' || club.offGround);
  if (!tuned.length) return { problem: 'no-clubs' };

  const air = airFor(c);
  const all: { o: Option; club: Club; t: TunedSwing }[] = [];
  for (const { club, t } of tuned) {
    const got = ground ? landOnGround(t, air, c, ground) : landOnLevel(t, air, c);
    if (!got) continue;
    const { flight: f, carry, landingDeg } = got;
    const finish = carry + got.run;
    const path: [number, number][] = [];
    for (let i = 0; i < f.path.length; i += 3) path.push([f.path[i]!, f.path[i + 2]!]);
    all.push({
      club,
      t,
      o: {
        clubId: club.id,
        name: club.name,
        size: t.size,
        carry,
        finish,
        past: (c.aimFor === 'stop' ? finish : carry) - c.distance,
        drift: got.drift,
        apex: f.apex,
        landingDeg,
        estimate: t.carryIsEstimate,
        path,
      },
    });
  }
  // A long club that only just climbs to a high target can land short of a shorter, higher one. Nobody
  // should be told to hit it: a slightly thin strike never gets there. One that clears it easily and
  // runs on further is fine.
  const outdone = (x: (typeof all)[number]) =>
    (c.height > 0 || !!ground) &&
    x.o.size === 'full' &&
    all.some(
      (y) =>
        y.o.size === 'full' && y.t.carry < x.t.carry && (y.o.past >= x.o.past || (c.height > 0 && x.o.apex - c.height < BARELY_CLEARS && y.o.carry >= x.o.carry)),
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
  // On real ground a ball that can't get up there stops against the hill, and only the height is to blame if it could fly that far on the level.
  const farOnLevel = (t: TunedSwing) => (simulate(t.launch, air).landing?.carry ?? 0) >= c.distance;
  if (ground && c.height > 0 && furthest < -OUT_OF_RANGE && tuned.some(({ t }) => farOnLevel(t))) return { problem: 'cannot-reach-height' };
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
 * Parts are added one at a time in a fixed order (lie, height, wind, air), so they always sum.
 */
export function playsLike(swings: TunedSwing[], bag: Bag, c: Conditions, air: Air): PlaysLike | null {
  const base = measuredAir(bag);
  const full = swings.filter((t) => t.size === 'full').sort((x, y) => x.carry - y.carry);
  const flatFor = (a: Air, height = c.height): number | null => {
    const target = { targetHeight: height, targetDistance: c.distance };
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
    const v = end ? speedForCarry(end.swing, c.distance, a, height) : null;
    const flat = v === null ? undefined : simulate(end!.swing(v), base).landing?.carry;
    return flat === undefined ? null : flat / (end!.lie ?? 1);
  };
  const still = full.some((t) => t.lie !== undefined) ? flatFor(base, 0) : c.distance;
  const up = flatFor(base);
  const windy = flatFor({ ...air, density: base.density });
  const all = flatFor(air);
  if (still === null || up === null || windy === null || all === null) return null;
  return { total: all, lie: still - c.distance, elevation: up - still, wind: windy - up, air: all - windy };
}
