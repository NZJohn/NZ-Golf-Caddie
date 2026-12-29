/**
 * Practice rounds: where a ball would finish, played from a chair. Pure.
 *
 * Everything random comes from the shot's own id, so the same shot always finishes in the same place. That is what
 * lets a practice round survive a reload without saving anything a real round doesn't.
 */
import type { Bag, Club } from '../bag/model.ts';
import { measuredAir } from '../bag/estimate.ts';
import { LEAFY, MAPPED_TREE, OWN_TREE, UNDER } from '../caddie/caddie.ts';
import { fromLie, tuneClub, type TunedSwing } from '../caddie/calibrate.ts';
import { effectOf, type LieChanges } from '../caddie/lies.ts';
import { buildScene, cellAt, ON, type Scene } from '../caddie/scene.ts';
import { hitShort, isShort } from '../caddie/short.ts';
import { curveAt, oneShot, patternOf } from '../caddie/spread.ts';
import { LEVEL, onSlope, slopeSpread, stanceAt } from '../caddie/stance.ts';
import { treesOf } from '../caddie/trees.ts';
import { relativeWind, windParts } from '../caddie/wind.ts';
import { goodHeights } from '../course/measure.ts';
import type { Course } from '../course/mine.ts';
import { sampleTerrain, type Terrain } from '../course/terrain.ts';
import type { CoursePack } from '../course/types.ts';
import { speedForCarry } from '../flight/clubs.ts';
import { airDensity, pressureAt, simulate, type Air, type Ground } from '../flight/physics.ts';
import { roll, runOut, type Firmness } from '../flight/roll.ts';
import { bearing, dist, distToPolygon, localFrame, nearestOnLine, pointInPolygon, type LngLat, type XY } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import { keyOf } from './holes.ts';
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
const PLAYED = new Set(['fairway', 'green', 'tee', 'bunker']);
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
  const mown: XY[][][] = [];
  for (const { kind, geometry: g } of pack.features) {
    if (g.type === 'Polygon' && PLAYED.has(kind)) mown.push(g.coordinates.map((r) => r.map(f.toXY)));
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
    return away && greens.every((g) => dist(p, g) > 40) && lines.every((l) => nearestOnLine(p, l).distance > 40) && !mown.some((poly) => pointInPolygon(p, poly)) ? 'out' : null;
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
  /** What each lie does, where the player changed our estimates. */
  lies?: LieChanges | undefined;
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
  /** It hit a tree on the way and dropped there. */
  tree: boolean;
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

let made: { course: Course; terrain: Terrain | null; hole: string; scene: Scene | null } | null = null;
/** The caddie's background worker has usually made it already, and that is the very same one. */
export const keepScene = (course: Course, terrain: Terrain | null, hole: string, scene: Scene | null): void => void (made = { course, terrain, hole, scene });
/** What is round the hole being played, from the same map the caddie judges by. The making of it is the slow part, so the last one is kept. */
export function sceneFor(course: Course, terrain: Terrain | null, hole: string): Scene | null {
  if (made?.course !== course || made.terrain !== terrain || made.hole !== hole) made = { course, terrain, hole, scene: buildScene(course, terrain, hole) };
  return made.scene;
}

/** Closer in than this, a player swings to suit the distance and not by the club's number. */
const TOUCH_M = 60;
/** Estimates, for a shot played by feel: how far out it finishes, as a share of its length. */
const TOUCH = { depth: 0.13, side: 0.07 };

/** With no club known it goes to the target, but no further than the longest one in the bag, or than this with no distances in it. An estimate. */
const UNKNOWN_M = 180;

/**
 * Where a shot finishes: the club's own flight over the course's ground, with an error drawn from the same scatter the caddie
 * goes by, and the same trees in its way. The player is taken to aim off for the wind, as the advice says to.
 */
export function finish(shot: Pick<Shot, 'id' | 'hole' | 'from' | 'target' | 'clubId' | 'size' | 'lie' | 'wind' | 'tempC'>, s: PracticeSetup): Finish {
  const target = shot.target ?? shot.from;
  const f = localFrame(shot.from);
  const to = f.toXY(target);
  const wanted = Math.hypot(...to);
  const along: XY = wanted > 0.01 ? [to[0] / wanted, to[1] / wanted] : [0, 1];
  const place = (x: number, y: number): LngLat => f.toLngLat([x * along[0] + y * along[1], x * along[1] - y * along[0]]);
  const onLine = (p: LngLat): XY => {
    const [x, y] = f.toXY(p);
    return [x * along[0] + y * along[1], x * along[1] - y * along[0]];
  };
  const next = chance(shot.id);

  const club = s.clubs.find((c) => c.id === shot.clubId);
  const { bag } = s;
  const lying = shot.lie ?? 'fairway';
  const lie = effectOf(lying, s.lies);
  const hole = s.course.pack.holes.find((h) => keyOf(h.id) === shot.hole || keyOf(h.id, 2) === shot.hole);
  const swings = club && bag ? tuned(club, bag) : [];
  const usual = swings.find((x) => x.size === (shot.size ?? 'full'));
  const t = usual && bag ? (fromLie(usual, lie, bag) ?? usual) : null;
  const reach = t ? t.carry * (t.lie ?? 1) : 0;

  // Near the green it is played as the caddie says to with that club.
  const short =
    club && club.kind !== 'putter' && bag && hole && isShort(wanted, lying)
      ? hitShort(s.course, s.terrain, hole, { from: shot.from, flag: target, lie: lying, clubs: [{ ...club, enabled: true }], handicap: bag.handicap, firmness: s.firmness, competition: false, lies: s.lies }, next)
      : null;
  let down: XY;
  let end: XY;
  let tree = false;
  if (short) {
    [down, end] = [onLine(short.land), onLine(short.end)];
  } else if (!t || !club || club.kind === 'putter' || !bag || (lying !== 'tee' && wanted < TOUCH_M && wanted < reach)) {
    const [long, wide] = [bell(next), bell(next)];
    const far = Math.min(wanted, Math.max(0, ...s.clubs.map((c) => (c.enabled && c.carry?.metres) || 0)) || UNKNOWN_M);
    const x = Math.max(0, far + long * lie.spread * Math.max(0.4, far * TOUCH.depth));
    const y = wide * lie.spread * Math.max(0.2, far * TOUCH.side);
    down = [x * 0.8, y * 0.8];
    end = [x, y];
  } else {
    const scene = hole ? sceneFor(s.course, s.terrain, hole.id) : null;
    const line = bearing([0, 0], to);
    const { ground, seaLevelM } = groundFrom(s.course, s.terrain, shot.from, along);
    const w = shot.wind ? windParts(shot.wind.kmh, relativeWind(shot.wind.fromDeg, line)) : { along: 0, across: 0 };
    const air: Air = {
      density: airDensity(shot.tempC ?? bag.measuredTempC, pressureAt(seaLevelM ?? bag.measuredAltitudeM)),
      windAlong: w.along,
      windAcross: w.across,
      windGrowsWithHeight: s.windGrowsWithHeight,
    };
    // A ball on a slope comes out higher or lower, and off to one side.
    const slopes = (scene && stanceAt(scene, shot.from, line, { lie: lying })) ?? LEVEL;
    const pattern = patternOf({ club, size: t.size, carryM: reach, handicap: bag.handicap, leftHanded: bag.leftHanded, lieSpread: lie.spread * slopeSpread(slopes), accuracyM: null });
    const [long, side] = oneShot(pattern, next);
    const carry = Math.max(5, reach + long);
    const swing = (v: number) => ({ ...t.launch, ballSpeedMph: v });
    const speed = speedForCarry(swing, carry, measuredAir(bag)) ?? (t.launch.ballSpeedMph * carry) / reach;
    const launch = onSlope(swing(speed), slopes);
    const straight = simulate(launch, air, { ground }).landing;
    const aim = straight ? -Math.atan2(straight.side, straight.carry) : 0;
    const startDeg = (launch.startDeg ?? 0) + ((aim + Math.atan2(side, carry)) * 180) / Math.PI;
    const { landing, path } = simulate({ ...launch, startDeg }, air, { ground, pathStep: 0.1 });
    down = landing ? [landing.carry, landing.side] : [carry, side];
    const at = (x: number, y: number) => {
      if (!scene) return -1;
      return cellAt(scene, ...localFrame(scene.origin).toXY(place(x, y)));
    };
    const kind = (x: number): number => (at(x, down[1]) < 0 ? ON.rough : scene!.surface[at(x, down[1])]!);
    const caught = scene && treeHit(scene, at, path, pattern.shape, lying === 'trees', next());
    if (caught) [down, tree] = [caught, true];
    const slope = (ground(down[0] + 2, down[1]) - ground(down[0] - 2, down[1])) / 4;
    const run = landing && !landing.hitWhileRising && !tree ? roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg: landing.landingDeg, firmness: s.firmness, slope }) : 0;
    const ran = runOut(
      ground, ...down, run,
      (x) => kind(x) === ON.bunker || (!!scene?.known.fairways && (kind(x) === ON.rough || kind(x) === ON.path)),
      (x) => kind(x) === ON.trees || kind(x) === ON.building,
    );
    end = [down[0] + ran, down[1]];
  }

  // It stops in the first bad place it rolls into.
  const trouble = troubleAt(s.course);
  const run = dist(down, end);
  const at = (m: number): XY => (run > 0 ? [down[0] + ((end[0] - down[0]) * m) / run, down[1] + ((end[1] - down[1]) * m) / run] : down);
  let stop = end;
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
    tree,
  };
}
/** Where a tree stops it, or null. Leaves let some balls through, as often as the caddie counts on. */
function treeHit(scene: Scene, cell: (x: number, y: number) => number, path: number[], shape: Club['shape'], underTrees: boolean, luck: number): XY | null {
  const flew = path.at(-3) ?? 0;
  const trees = treesOf(scene);
  const base = scene.ground?.[cell(0, 0)] ?? 0;
  let own = !underTrees;
  let through = 1;
  for (let i = 3; i < path.length; i += 3) {
    const [x, z] = [path[i]!, path[i + 2]!];
    const y = path[i + 1]! + curveAt(shape, flew, x / flew);
    const c = cell(x, y);
    const tree = c < 0 ? 0 : trees[c] && !scene.canopy ? MAPPED_TREE : trees[c]!;
    if (!tree) own = false;
    else {
      const up = z - (scene.ground ? scene.ground[c]! - base : 0);
      if (up >= tree || (own && x <= OWN_TREE) || (tree > UNDER.tall && up < UNDER.gap)) continue;
      through *= Math.exp((path[i - 3]! - x) / LEAFY);
      if (through < luck) return [x, y];
    }
  }
  return null;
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
