/**
 * Practice rounds: where a ball would finish, played from a chair. Pure.
 *
 * Everything random comes from the shot's own id, so the same shot always finishes in the same place. That is what
 * lets a practice round survive a reload without saving anything a real round doesn't.
 */
import type { Bag, Club } from '../bag/model.ts';
import { estimateSpread, measuredAir } from '../bag/estimate.ts';
import { fromLie, tuneClub, type TunedSwing } from '../caddie/calibrate.ts';
import { effectOf } from '../caddie/lies.ts';
import { relativeWind, windParts } from '../caddie/wind.ts';
import { goodHeights } from '../course/measure.ts';
import type { Course } from '../course/mine.ts';
import { sampleTerrain, type Terrain } from '../course/terrain.ts';
import type { CoursePack } from '../course/types.ts';
import { speedForCarry } from '../flight/clubs.ts';
import { airDensity, pressureAt, simulate, type Air, type Ground } from '../flight/physics.ts';
import { roll, type Firmness } from '../flight/roll.ts';
import { bearing, dist, distToPolygon, localFrame, nearestOnLine, pointInPolygon, type LngLat, type XY } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import type { Shot } from './types.ts';

// ---- Chance ----

/** Numbers from 0 to 1 that depend only on the seed. */
export function chance(seed: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** About two in three are within 1 of the middle. Nothing past 2.6: a practice round is no place for a shank. */
function bell(next: () => number): number {
  for (;;) {
    const n = Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
    if (Math.abs(n) <= 2.6) return n;
  }
}

// ---- The ground ----

/** A bank this close in front doesn't stop the ball: the advice leaves it out as well. */
const CLEAR_START = 15;
/** Heights along a line of play. The last known height carries on past the edge of the survey. */
function groundFrom(course: Course, terrain: Terrain | null, from: LngLat, along: XY): { ground: Ground; seaLevelM: number | null } {
  const level = { ground: () => 0, seaLevelM: null };
  if (!terrain || !goodHeights(course.pack)) return level;
  const f = localFrame(from);
  const [e, n] = toNZTM(from);
  const step = (p: XY): XY => {
    const [x, y] = toNZTM(f.toLngLat([p[0] * 100, p[1] * 100]));
    return [(x - e) / 100, (y - n) / 100];
  };
  const on = step(along);
  const right = step([along[1], -along[0]]);
  const base = sampleTerrain(terrain, 'ground', e, n);
  if (Number.isNaN(base)) return level;
  let last = 0;
  return {
    seaLevelM: base,
    ground: (x, y) => {
      const h = sampleTerrain(terrain, 'ground', e + x * on[0] + y * right[0], n + x * on[1] + y * right[1]) - base;
      if (!Number.isNaN(h)) last = h;
      return x < CLEAR_START ? Math.min(0, last) : last;
    },
  };
}

export type Trouble = 'water' | 'out';
const WATER = new Set(['water', 'water_hazard', 'lateral_water_hazard', 'stream']);
/** Mapped creeks are a line with no width. */
const CREEK_M = 1;
const known = new WeakMap<CoursePack, (at: LngLat) => Trouble | null>();
/** Whether a place is in mapped water, or off the course. Null is neither as far as the map knows. */
export function troubleAt({ pack }: Course): (at: LngLat) => Trouble | null {
  if (!known.has(pack)) known.set(pack, findTrouble(pack));
  return known.get(pack)!;
}
function findTrouble(pack: CoursePack): (at: LngLat) => Trouble | null {
  const f = localFrame(pack.centre);
  const wet: ((p: XY) => boolean)[] = [];
  const out: XY[][][] = [];
  for (const { kind, geometry: g } of pack.features) {
    if (g.type === 'Polygon' && (WATER.has(kind) || kind === 'out_of_bounds')) {
      const poly = g.coordinates.map((r) => r.map(f.toXY));
      if (kind === 'out_of_bounds') out.push(poly);
      else wet.push((p) => pointInPolygon(p, poly));
    } else if (g.type === 'LineString' && WATER.has(kind)) {
      const line = g.coordinates.map(f.toXY);
      wet.push((p) => nearestOnLine(p, line).distance <= CREEK_M);
    }
  }
  const edges = pack.boundary.map((poly) => poly.map((r) => r.map(f.toXY)));
  const greens = pack.holes.map((h) => f.toXY(h.green.centre));
  const lines = pack.holes.map((h) => h.line.map(f.toXY));
  return (at) => {
    const p = f.toXY(at);
    if (wet.some((is) => is(p))) return 'water';
    if (out.some((poly) => pointInPolygon(p, poly))) return 'out';
    // The outline of some courses cuts a corner off a hole, so near a hole is never off the course.
    const away = edges.length > 0 && edges.every((poly) => distToPolygon(p, poly) > 5);
    return away && greens.every((g) => dist(p, g) > 40) && lines.every((l) => nearestOnLine(p, l).distance > 40) ? 'out' : null;
  };
}

// ---- A shot ----

export interface PracticeSetup {
  course: Course;
  terrain: Terrain | null;
  bag: Bag | null;
  clubs: Club[];
  firmness: Firmness;
  windGrowsWithHeight: boolean;
}
export interface Finish {
  at: LngLat;
  /** Where it came down, before it rolled. */
  pitched: LngLat;
  distanceM: number;
  /** Off the line to the target, right is positive. */
  sideM: number;
  trouble: Trouble | null;
  /** Where to play from after a penalty: beside where it crossed into water, or the same spot again. */
  drop: LngLat | null;
}

const swingsOf = new WeakMap<Club, { bag: Bag; swings: TunedSwing[] }>();
/** Tuning a club is the slow part, and the same club is hit over and over. */
function tuned(club: Club, bag: Bag): TunedSwing[] {
  const had = swingsOf.get(club);
  if (had?.bag === bag) return had.swings;
  const swings = tuneClub(club, bag);
  swingsOf.set(club, { bag, swings });
  return swings;
}

/** Closer in than this, a player swings to suit the distance and not by the club's number. */
const TOUCH_M = 60;
/** Estimates, for a shot played by feel: how far out it finishes, as a share of its length. */
const TOUCH = { depth: 0.13, side: 0.07 };
const HARD_STOP = 0.25;

/**
 * Where a shot finishes: the club's own flight over the course's ground, with an error drawn from the player's spread.
 * The player is taken to aim off for the wind, as the advice says to.
 */
export function finish(shot: Pick<Shot, 'id' | 'from' | 'target' | 'clubId' | 'size' | 'lie' | 'wind' | 'tempC'>, s: PracticeSetup): Finish {
  const target = shot.target ?? shot.from;
  const f = localFrame(shot.from);
  const to = f.toXY(target);
  const wanted = Math.hypot(...to);
  const along: XY = wanted > 0.01 ? [to[0] / wanted, to[1] / wanted] : [0, 1];
  const place = (x: number, y: number): LngLat => f.toLngLat([x * along[0] + y * along[1], x * along[1] - y * along[0]]);
  const next = chance(shot.id);
  const long = bell(next);
  const wide = bell(next);

  const club = s.clubs.find((c) => c.id === shot.clubId);
  const { bag } = s;
  const swings = club && bag ? tuned(club, bag) : [];
  const usual = swings.find((x) => x.size === (shot.size ?? 'full'));
  const lie = effectOf(shot.lie ?? 'fairway');
  const t = usual && bag ? (fromLie(usual, lie, bag) ?? usual) : null;
  const reach = t ? t.carry * (t.lie ?? 1) : 0;
  const byFeel = !t || !club || club.kind === 'putter' || !bag || (shot.lie !== 'tee' && wanted < TOUCH_M && wanted < reach);

  let down: XY;
  let end: XY;
  if (byFeel) {
    const x = Math.max(0, wanted + long * lie.spread * Math.max(0.4, wanted * TOUCH.depth));
    const y = wide * lie.spread * Math.max(0.2, wanted * TOUCH.side);
    down = [x * 0.8, y * 0.8];
    end = [x, y];
  } else {
    const kind = club.kind as Exclude<Club['kind'], 'putter'>;
    const { ground, seaLevelM } = groundFrom(s.course, s.terrain, shot.from, along);
    const w = shot.wind ? windParts(shot.wind.kmh, relativeWind(shot.wind.fromDeg, bearing([0, 0], to))) : { along: 0, across: 0 };
    const air: Air = {
      density: airDensity(shot.tempC ?? bag.measuredTempC, pressureAt(seaLevelM ?? bag.measuredAltitudeM)),
      windAlong: w.along,
      windAcross: w.across,
      windGrowsWithHeight: s.windGrowsWithHeight,
    };
    const spread = estimateSpread(kind, reach, bag.handicap);
    const miss = { none: [0, 0], left: [0, -0.5], right: [0, 0.5], short: [-0.5, 0], long: [0.5, 0] }[club.miss] as XY;
    const carry = Math.max(5, reach + (long + miss[0]) * spread.depth * lie.spread);
    const side = (wide + miss[1]) * spread.side * lie.spread;
    const swing = (v: number) => ({ ...t.launch, ballSpeedMph: v });
    const speed = speedForCarry(swing, carry, measuredAir(bag)) ?? (t.launch.ballSpeedMph * carry) / reach;
    const straight = simulate(swing(speed), air, { ground }).landing;
    const aim = straight ? -Math.atan2(straight.side, straight.carry) : 0;
    const startDeg = ((aim + Math.atan2(side, carry)) * 180) / Math.PI;
    const landing = simulate({ ...swing(speed), startDeg }, air, { ground }).landing;
    down = landing ? [landing.carry, landing.side] : [carry, side];
    const flew = Math.hypot(...down) || 1;
    const dir: XY = [down[0] / flew, down[1] / flew];
    const slope = (ground(down[0] + 8 * dir[0], down[1] + 8 * dir[1]) - ground(...down)) / 8;
    const run = landing && !landing.hitWhileRising ? roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg: landing.landingDeg, firmness: s.firmness, slope }) : 0;
    end = [down[0] + dir[0] * run, down[1] + dir[1] * run];
  }

  // It stops in the first bad place it rolls into, and bunkers and rough take most of the run off it.
  const trouble = troubleAt(s.course);
  const length = dist(down, end);
  const run = !byFeel && holds(s.course, place(...down)) ? length * HARD_STOP : length;
  const at = (m: number): XY => (length > 0 ? [down[0] + ((end[0] - down[0]) * m) / length, down[1] + ((end[1] - down[1]) * m) / length] : down);
  let stop = at(run);
  let bad: Trouble | null = null;
  for (let m = 0; !bad; m = Math.min(run, m + 1)) {
    bad = trouble(place(...at(m)));
    if (bad) stop = at(m);
    if (m >= run) break;
  }
  return {
    at: place(...stop),
    pitched: place(...down),
    distanceM: Math.hypot(...stop),
    sideM: stop[1],
    trouble: bad,
    drop: bad === 'water' ? drySpot(stop, place, trouble) : bad === 'out' ? shot.from : null,
  };
}
/** Back along the way it came to the last dry place, and a couple of metres more to stand on. */
function drySpot(wet: XY, place: (x: number, y: number) => LngLat, trouble: (at: LngLat) => Trouble | null): LngLat {
  const far = Math.hypot(...wet);
  for (let m = far; m > 0; m--) {
    const k = m / far;
    if (trouble(place(wet[0] * k, wet[1] * k))) continue;
    const back = Math.max(0, m - 2) / far;
    const p = place(wet[0] * back, wet[1] * back);
    return trouble(p) ? place(wet[0] * k, wet[1] * k) : p;
  }
  return place(0, 0);
}

/** Bunkers, and anywhere that isn't mown when the course has its fairways mapped. */
function holds(course: Course, at: LngLat): boolean {
  const f = localFrame(at);
  const inside = (kind: string) => course.pack.features.some((x) => x.kind === kind && x.geometry.type === 'Polygon' && pointInPolygon([0, 0], x.geometry.coordinates.map((r) => r.map(f.toXY))));
  if (inside('bunker')) return true;
  return course.pack.features.some((x) => x.kind === 'fairway') && !inside('fairway') && !inside('green') && !inside('tee');
}

// ---- On the green ----

/** Estimates: how often someone off about 20 holes a putt of this length, and how often they need three. */
const PUTTS: [metres: number, one: number, three: number][] = [
  [0, 1, 0],
  [0.5, 0.98, 0],
  [1, 0.85, 0],
  [2, 0.5, 0.01],
  [3, 0.32, 0.02],
  [5, 0.16, 0.05],
  [8, 0.08, 0.1],
  [12, 0.04, 0.18],
  [20, 0.015, 0.33],
  [30, 0.005, 0.5],
];
/** How many putts it takes from this far, always the same for the same seed. */
export function putts(metres: number, handicap: number | null, seed: string): number {
  const i = Math.max(1, PUTTS.findIndex(([m]) => m >= metres));
  const [a, b] = metres >= PUTTS.at(-1)![0] ? [PUTTS.at(-1)!, PUTTS.at(-1)!] : [PUTTS[i - 1]!, PUTTS[i]!];
  const k = b[0] === a[0] ? 0 : (metres - a[0]) / (b[0] - a[0]);
  const better = 1 + (20 - Math.max(-5, Math.min(54, handicap ?? 20))) / 100;
  const one = Math.min(1, (a[1] + (b[1] - a[1]) * k) * better);
  const three = (a[2] + (b[2] - a[2]) * k) / better;
  const n = chance(`${seed}/putts`)();
  return n < one ? 1 : n > 1 - three ? 3 : 2;
}

// ---- Walking ----

/** Points a few metres apart along a line, both ends included. */
export function walk(line: LngLat[], stepM: number): LngLat[] {
  if (line.length < 2) return line;
  const f = localFrame(line[0]!);
  const xy = line.map(f.toXY);
  const out: LngLat[] = [line[0]!];
  for (let i = 1; i < xy.length; i++) {
    const [a, b] = [xy[i - 1]!, xy[i]!];
    const n = Math.max(1, Math.ceil(dist(a, b) / stepM));
    for (let k = 1; k < n; k++) out.push(f.toLngLat([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]));
    out.push(line[i]!);
  }
  return out;
}
