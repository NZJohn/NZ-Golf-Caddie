import type { Bag, Club } from '../bag/model.ts';
import { estimateSpread, measuredAir, type Spread } from '../bag/estimate.ts';
import { speedToReach } from '../flight/clubs.ts';
import { airDensity, pressureAt, simulate, type Air, type Flight, type Ground, type Launch, type SimOptions } from '../flight/physics.ts';
import { FIRMNESS, roll, runOut, type Firmness } from '../flight/roll.ts';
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
  /** How far the wind takes it by the time it is level with the target, positive right. Aim that far the other way. */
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

const RAD = Math.PI / 180;

/**
 * A shot aimed off into the wind so that it comes down on the line to the target. It is flown at the target first, to see
 * how far the wind takes it, then again from the corrected aim: into the wind it also goes a little less far.
 */
export function flyAimed(launch: Launch, air: Air, options: SimOptions): { flight: Flight; startDeg: number } {
  let startDeg = 0;
  let flight = simulate(launch, air, options);
  for (let i = 0; i < 2 && air.windAcross && flight.landing; i++) {
    const off = Math.atan2(flight.landing.side, flight.landing.carry) / RAD;
    if (Math.abs(off) < 0.3) break; // under a metre at 170 m
    startDeg -= off;
    flight = simulate({ ...launch, startDeg }, air, options);
  }
  return { flight, startDeg };
}

const placeOf = (c: Conditions, ground?: Ground): SimOptions => (ground ? { ground } : { targetHeight: c.height, targetDistance: c.distance });

type Grips = (x: number) => boolean;
export function runFor(t: TunedSwing, { landing }: Flight, firmness: Firmness, ground?: Ground, grips?: Grips): number {
  if (!landing || landing.hitWhileRising) return 0; // stopped dead by a bank
  const { carry: x, side: y, landingDeg } = landing;
  const slope = ground ? (ground(x + 2, y) - ground(x - 2, y)) / 4 : 0;
  const run = roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg, firmness, slope });
  return ground ? runOut(ground, x, y, run, grips) : run;
}

/**
 * With `ground`, over the real ground from the ball to the target and beyond. Without, to a level spot `c.height` up or
 * down. `grips` says how far along the line it is long grass or sand. It counts for where a ball stops, and not for
 * plays-like, which is about the air and the slope.
 */
export function recommend(bag: Bag, whole: TunedBag, c: Conditions, ground?: Ground, grips?: Grips): Result {
  const tuned = whole.filter(({ club }) => c.from === 'tee' || club.kind !== 'driver' || club.offGround);
  if (!tuned.length) return { problem: 'no-clubs' };

  const air = airFor(c);
  const all: { o: Option; club: Club; t: TunedSwing }[] = [];
  const mown: Known = new Map();
  for (const { club, t } of tuned) {
    const { flight: f, startDeg } = flyAimed(t.launch, air, { ...placeOf(c, ground), pathStep: 0.12 });
    if (!f.landing) continue;
    const { carry, landingDeg } = f.landing;
    const finish = carry + runFor(t, f, c.firmness, ground, grips);
    mown.set(t, c.aimFor === 'land' ? carry : grips ? carry + runFor(t, f, c.firmness, ground) : finish);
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
        drift: -c.distance * Math.tan(startDeg * RAD) || 0,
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
  if (ground && furthest < -OUT_OF_RANGE) {
    // On real ground a ball that can't get up there stops against the hill. The height is to blame if some club could fly
    // that far on the level and none of those gets that high. Otherwise it is out of reach, and the best of them is still worth knowing.
    const could = all.map((x) => simulate(x.t.launch, air)).filter((f) => (f.landing?.carry ?? 0) >= c.distance);
    if (could.length && could.every((f) => f.apex < c.height)) return { problem: 'cannot-reach-height' };
  }
  return {
    problem: null,
    verdict: furthest < -OUT_OF_RANGE ? 'too-far' : nearest > OUT_OF_RANGE ? 'too-close' : 'ok',
    best: best.o,
    spread: estimateSpread(best.club.kind as Exclude<Club['kind'], 'putter'>, best.o.carry, bag.handicap),
    longer,
    shorter,
    playsLike: playsLike(options.map((x) => x.t), bag, c, air, ground, mown),
  };
}

/** How far swings already flown in these conditions got, to save flying them again. */
type Known = Map<TunedSwing, number>;
interface Mark {
  t: TunedSwing;
  /** Where it finishes in the conditions being asked about. */
  gets: number;
}

/**
 * The flat, still distance that gives the same result. It is read off between the two full swings
 * that finish either side of the target in these conditions, so it always agrees with the club that
 * gets there and never jumps from one metre to the next. Past either end of the bag, the end club
 * is swung harder or softer. With one club that is the whole calculation, as in the brief's table.
 *
 * It is judged as the clubs are, by where the ball stops or by where it lands. A shot to a high green
 * comes in flat and runs on, so a club that lands well short can still be the right one, and a number
 * that only looked at landings would argue with it.
 *
 * Parts are added one at a time in a fixed order (lie, height, wind, air), so they always sum.
 */
export function playsLike(swings: TunedSwing[], bag: Bag, c: Conditions, air: Air, ground?: Ground, known?: Known): PlaysLike | null {
  const base = measuredAir(bag);
  const there = placeOf(c, ground);
  const level = { targetHeight: 0, targetDistance: c.distance };
  const stops = c.aimFor === 'stop';
  /** Where a swing with this usual carry finishes on level ground on a still day. */
  const usual = (t: TunedSwing, carry: number) => carry + (stops ? t.roll * FIRMNESS[c.firmness] : 0);
  // No wind or slope lets a club go nearly twice its distance, so the very short ones needn't be flown. The last one always is.
  const full = swings
    .filter((t) => t.size === 'full')
    .sort((x, y) => x.carry - y.carry)
    .filter((t, i, all) => i === all.length - 1 || usual(t, t.carry) > 0.55 * c.distance);
  const gets = (t: TunedSwing, launch: Launch, a: Air, where: SimOptions): number => {
    const { flight } = flyAimed(launch, a, where);
    return flight.landing ? flight.landing.carry + (stops ? runFor(t, flight, c.firmness, where.ground) : 0) : -1;
  };
  const flatFor = (a: Air, where: SimOptions, known?: Known): number | null => {
    // Shortest club first. One that gets no further than a shorter club, such as a 3-wood that only
    // just climbs to a high target, would make the scale run backwards, so it is left out.
    let under: Mark | null = null;
    let over: Mark | null = null;
    for (const t of full) {
      const g = known?.get(t) ?? gets(t, t.launch, a, where);
      if (g <= (under?.gets ?? 0)) continue;
      if (g <= c.distance) under = { t, gets: g };
      else {
        over = { t, gets: g };
        break;
      }
    }
    if (under && over) {
      const [from, to] = [usual(under.t, under.t.carry), usual(over.t, over.t.carry)];
      return from + ((c.distance - under.gets) / (over.gets - under.gets)) * (to - from);
    }
    const end = (under ?? over)?.t;
    const v = end ? speedToReach(c.distance, (speed) => gets(end, end.swing(speed), a, where)) : null;
    const flat = v === null ? undefined : simulate(end!.swing(v), base).landing?.carry;
    return flat === undefined ? null : usual(end!, flat / (end!.lie ?? 1));
  };
  const still = full.some((t) => t.lie !== undefined) ? flatFor(base, level) : c.distance;
  const up = flatFor(base, there);
  const windy = air.windAlong || air.windAcross ? flatFor({ ...air, density: base.density }, there) : up;
  const all = flatFor(air, there, known);
  // A bank can stop a club that is swung harder to get a little further. Then the height is all that counts.
  if (ground && (up === null || windy === null || all === null)) return playsLike(swings, bag, c, air);
  if (still === null || up === null || windy === null || all === null) return null;
  return { total: all, lie: still - c.distance, elevation: up - still, wind: windy - up, air: all - windy };
}
