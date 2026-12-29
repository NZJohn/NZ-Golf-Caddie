/**
 * The smart caddie: every club and swing, aimed several ways, hit a few hundred times each with the player's own scatter,
 * and judged by how many strokes it is likely to take from wherever the ball finishes.
 *
 * In a competition none of this runs. `adviseShot` returns the distance alone before any of it is asked.
 */
import type { Bag } from '../bag/model.ts';
import { roll, runOut } from '../flight/roll.ts';
import { simulate, type Air, type Ground, type Launch } from '../flight/physics.ts';
import { bearing, dist, localFrame, nearestOnLine, type LngLat, type XY } from '../geo/geo.ts';
import type { Lie } from '../round/types.ts';
import { airFor, type Option, type TunedBag } from './calculator.ts';
import type { TunedSwing } from './calibrate.ts';
import { canHit, effectOf } from './lies.ts';
import { beyond, cellAt, groundAlong, heightAt, ON, SURFACES, type Scene, type Surface } from './scene.ts';
import { fromHere, type ShotQuestion } from './shot.ts';
import { fromSlope, LEVEL, slopeSpread, stanceAt } from './stance.ts';
import { bell, curveAt, ovalOf, patternOf, RING, scatter, spaced, type Pattern } from './spread.ts';
import { PLACE_OF, strokesAt, strokesFor, usualStrokes, type Strokes } from './strokes.ts';
import { BRANCHES_M, checkTrees, skyline, trackOf, treesOf } from './trees.ts';
import { relativeWind } from './wind.ts';

export const STRATEGIES = ['safe', 'normal', 'aggressive'] as const;
export type Strategy = (typeof STRATEGIES)[number];

/** Average strokes to finish the hole from each place, by distance to the flag. Approximate, and the player can change it. */
export type StrokesTable = Record<'tee' | 'fairway' | 'rough' | 'sand' | 'recovery' | 'green', [distanceM: number, strokes: number][]>;

export interface CaddieQuestion extends ShotQuestion {
  /** `Scene.key`. The worker already has the scene. */
  scene: string;
  flag: LngLat;
  strategy: Strategy;
  /** Null uses the built-in one. */
  strokes: StrokesTable | null;
  /** The distance the player likes to leave for a lay-up, metres. Null lets the app choose. */
  favouriteM: number | null;
  /** The player put the target there themselves, so only clubs that finish near it are looked at. */
  picked?: boolean;
  /**
   * What was advised a moment ago from nearly the same spot, and `to` is its `aim`. The club and the line stay unless
   * something else is clearly better, so walking a metre doesn't flip them.
   */
  was?: { clubId: string; size: string; to?: LngLat } | null;
}

/** Shares add up to 1. 'rough' is any grass that isn't mapped as something better: see `Scene.known.fairways`. */
export type Chances = Record<Surface, number>;

export interface TreeCheck {
  /** 'over' and 'through' are for the middle of the shot. 'risky' clears, but not by enough for a slightly thin one. */
  verdict: 'clear' | 'risky' | 'blocked';
  /** The tallest thing in the way. */
  at: { alongM: number; heightM: number; ballM: number } | null;
}

export interface Choice {
  /** `past` is from the distance asked about, and `drift` is already in `aimDeg`. */
  option: Option;
  /** Degrees to the right (+) or left (−) of the line to the target. It has the wind in it: aim here and the shot finishes round `lands`. */
  aimDeg: number;
  /** A spot on that line, level with the flag, or where the shot finishes if it isn't going for the flag. */
  aim: LngLat;
  /** Middle of where these shots finish, and the ellipse about two in three of those that miss the trees finish inside: from its middle to its edge, along `bearing` and across it. */
  lands: { at: LngLat; alongM: number; acrossM: number; bearing: number };
  chances: Chances;
  /** Strokes to finish the hole from here, this shot included. */
  strokes: number;
  trees: TreeCheck;
  /** Leaves the ball short on purpose, when some club would get there. */
  layUp: boolean;
  /** One plain sentence about the main risk, such as "Front bunker in play". Null if there is none to speak of. */
  risk: string | null;
}

export interface CaddieAnswer {
  best: Choice;
  /** Other clubs, each aimed as well as it can be. The full swings either side of `best` are always here if the bag has them, then the next best. */
  others: Choice[];
  /** How clear-cut it is. Low when the next choice is nearly as good, the position is poor, or much is unknown. */
  confidence: 'high' | 'medium' | 'low';
  why: string;
  /** What isn't known and might matter: "Bunkers not mapped". */
  missing: string[];
}

/** How much a shot in trouble counts against how it is likely to cost. "Safe counts trouble for more than it usually costs, aggressive for less." */
const TROUBLE: Record<Strategy, number> = { safe: 1.75, normal: 1, aggressive: 0.5 };

/** Shots tried for a first look at every club and line, and for the ones worth a closer one. */
const FIRST = 64;
const SOME = 100;
const SHOTS = 400;
const LUCK = Float32Array.from({ length: SHOTS }, (_, i) => spaced(i, 11));
/** How far to the side of where the phone says each shot is really played from, in shares of its accuracy. */
const BESIDE = Float32Array.from({ length: SHOTS }, (_, i) => bell(spaced(i, 13)) / RING);
/** Lines tried each side, and how far apart, as a share of the usual miss to the side. */
const LINES = 6;
const APART = 0.45;
/** Strokes it costs to aim away from the middle, so that it isn't done for next to nothing. */
const FUSSY = 0.008;
/** Something has to be this many strokes better to change what was advised a moment ago. */
const STEADY = 0.06;
const SAME_LINE = 0.02;
/** And the same for passing over the club that distance alone would pick. */
const EXPECTED = 0.02;
/** Between two clubs that are as good, the one that finds fewer trees, and fewer lost balls and penalties before that. */
const [WARY, DRY] = [0.1, 0.25];
/** And when the flag is out of reach, for each metre a club gives up beyond a club or so. Nobody lays up off a tee for next to nothing. */
const SHY = 0.0006;
const SHY_FROM = 20;
const RAD = Math.PI / 180;

/** Runs in the worker. Null when the scene can't support an answer, and then the plain advice stands. */
export function chooseShot(q: CaddieQuestion, scene: Scene, bag: Bag, tuned: TunedBag): CaddieAnswer | null {
  const r = range(q, scene, bag, tuned);
  if (!r) return null;
  const { swings, flagM, targetM, reachM } = r;
  if (Math.min(...swings.map((x) => x.usual)) > flagM + CLOSER) return null; // that is the short game

  // A first look at each club on every line, and then a proper one at the likeliest.
  const look = (xs: SwingHere[], lines: (x: SwingHere) => Line[], shots: number) => xs.flatMap((x) => bestOf(r.here, x, lines(x), shots) ?? []);
  const suits = (x: SwingHere) => (q.picked ? Math.abs(x.goes - targetM) < Math.max(25, 0.25 * targetM) : reachM < flagM - NEAR ? x.goes > 0.55 * reachM || Math.abs(flagM - x.goes - (q.favouriteM ?? 0)) < 15 : x.goes > 0.5 * flagM && x.goes < 1.35 * flagM);
  const likely = swings.filter(suits);
  let tried = look(likely.length ? likely : swings, r.lines, FIRST);
  const best1 = tried.reduce<Tried | null>((a, b) => (a && a.score <= b.score ? a : b), null);
  if (!best1 || (!q.picked && best1.counts[ON.trees]! > STUCK * best1.n)) {
    // Trees all but stop it, so look sideways too, with everything that doesn't go far.
    const out = look(swings.filter((x) => x.usual < 170), r.anyWay, FIRST / 2);
    tried = [...tried, ...out].sort((a, b) => a.score - b.score).filter((x, i, all) => all.findIndex((y) => y.swing === x.swing) === i);
  }
  if (!tried.length) return null;
  const first = [...tried].sort((a, b) => a.score - b.score);
  const isWas = (x: Tried) => x.swing.club.id === q.was?.clubId && x.swing.t.size === q.was.size;
  const looked = new Map<SwingHere, Tried>();
  const closer = (x: Tried | undefined) => {
    if (x && !looked.has(x.swing)) looked.set(x.swing, r.closer(x));
  };
  first.slice(0, 4).forEach(closer);
  tried.filter(isWas).forEach(closer);
  // With next to nothing in it, the club anyone would expect.
  const usual = r.byDistance(first);
  closer(usual);
  const wary = (x: Tried) => (WARY * x.counts[ON.trees]! + DRY * (x.counts[ON.water]! + x.counts[ON.out]!)) / x.n;
  const shy = (x: Tried) => (usual && !q.picked && q.favouriteM === null && reachM < flagM - NEAR ? SHY * Math.max(0, usual.finish - x.finish - SHY_FROM) : 0);
  const value = (x: Tried) => x.score + wary(x) + shy(x) - (isWas(x) ? STEADY : 0) - (x.swing === usual?.swing ? EXPECTED : 0);
  const best = [...looked.values()].reduce((a, b) => (value(b) < value(a) ? b : a));
  const full = tried.filter((x) => x.swing.t.size === 'full' && x.swing.club !== best.swing.club).sort((a, b) => a.finish - b.finish);
  const [longer, shorter] = [full.find((x) => x.finish > best.finish), full.findLast((x) => x.finish < best.finish)];
  closer(longer);
  closer(shorter);

  const others: Tried[] = [];
  const add = (x: Tried | undefined) => x && x.swing.club !== best.swing.club && !others.some((o) => o.swing.club === x.swing.club) && others.push(x);
  add(longer && looked.get(longer.swing));
  add(shorter && looked.get(shorter.swing));
  [...looked.values()].sort((a, b) => a.score - b.score).forEach(add);
  others.sort((a, b) => a.score - b.score);
  return {
    best: r.choice(best),
    others: others.map(r.choice),
    confidence: sureness(q, scene, bag, best, others[0] ?? null),
    why: r.why(best, [...looked.values()]),
    missing: missing(q, scene),
  };
}

function bestOf(c: Here, x: SwingHere, lines: Line[], shots: number): Tried | null {
  let best: Tried | null = null;
  for (const line of lines) {
    const got = hit(c, x, line, shots);
    if (got && (!best || got.score < best.score)) best = got;
  }
  return best;
}

/** Within this of the shortest swing, metres past the flag, it is still a full shot. */
const CLOSER = 8;
/** And within this of the longest, the flag is still in reach. */
const NEAR = 15;
/** Share of shots into trees that has it looking for another way out. */
const STUCK = 0.3;

/** Lies that cost a club or more, by an estimate. */
const GUESSED = new Set<Lie>(['heavyRough', 'fairwayBunker', 'greensideBunker', 'trees']);
/** Low, medium or high. How far ahead of the next club it is counts, and so does everything that isn't known. */
function sureness(q: CaddieQuestion, scene: Scene, bag: Bag, best: Tried, next: Tried | null): CaddieAnswer['confidence'] {
  const { setup: s } = q;
  const poor = s.laserM === null ? (s.accuracyM ?? 0) : 0;
  const doubts =
    +(next !== null && next.score - best.score < 0.04) +
    +(poor > 12) + +(poor > 25) +
    +(!scene.ground) + +!s.wind + +best.swing.t.carryIsEstimate + +!scene.known.greenOutline +
    +(best.counts[ON.trees]! > 0.25 * best.n);
  // Any of these keeps it from being high: how it scatters is a guess, or what a bad lie does, or there may be hazards that aren't
  // on the map. No bunker or water anywhere is more likely a gap in the map than in the course.
  const guess = bag.handicap === null || (!s.effect && GUESSED.has(s.lie)) || (!scene.known.bunkers && !scene.known.water) || scene.known.trees === 'none';
  return doubts > 1 ? 'low' : doubts || guess ? 'medium' : 'high';
}

interface SwingHere {
  club: TunedBag[number]['club'];
  t: TunedSwing;
  pattern: Pattern;
  shots: Float32Array;
  /** What it does on the level on a still day, and about what it does in this wind and up or down this hole. */
  usual: number;
  goes: number;
}
/** One swing sent one way. */
interface Line {
  /** Compass way it should finish. */
  deg: number;
  /** How many steps it is off the middle. */
  off: number;
  /** The way its flight was worked out for, which is near enough for lines close by. */
  flownDeg: number;
}
interface Tried {
  swing: SwingHere;
  line: Line;
  flown: Flown;
  n: number;
  finish: number;
  score: number;
  strokes: number;
  counts: Float64Array;
  /** For each kind of trouble, what it costs and where it is: strokes, metres along and right. */
  trouble: Map<number, { cost: number; along: number; right: number; n: number }>;
  /** Along and right of the line, where each one that missed the trees finished. Null when most of them don't. */
  ends: Float32Array | null;
}
interface Down {
  path: number[];
  /** The first point of it that is underground. */
  i: number;
  carry: number;
  side: number;
  heightM: number;
  /** Less than nothing for one still going up. */
  deg: number;
}
interface Flown {
  carry: number;
  landingDeg: number;
  startDeg: number;
  /** How far it goes to be `level` metres up or down on the ball again, whatever is in the way. */
  far: number;
  level: number;
  /** Metres longer or shorter it goes here for each metre the swing is on a still, level day. */
  each: number;
  /** How far the wind leaves one hit half as far off the line. A softer shot isn't blown as far as the aim allows for. */
  bend: number;
  /** Several times a second, and on below the ground: share of `far`, metres to the side, and metres over a straight line from the ball to there. */
  path: Float32Array;
}

/** The place a shot is played from, for the working below. */
interface Place {
  q: CaddieQuestion;
  scene: Scene;
  ball: XY;
  flag: XY;
  target: XY;
  /** Metres above the sea where the ball is. The heights below are from there. */
  base: number;
  table: Strokes;
  flagM: number;
  /** How far the longest swing goes here. */
  reachM: number;
  air: (deg: number) => Air;
  /** Strokes to finish the hole from here, for one that has to be hit again. */
  here: number;
}
/**
 * A class, and the working below outside `range`, for speed alone. A browser tunes its code to the very functions and objects it
 * has run. With new ones for every question it had to start again, and the second answer took twice as long as the third.
 */
class Here {
  q; scene; ball; flag; target; base; table; flagM; reachM; air; here; trees;
  /** Lower than any ground there is, and higher than anything a ball could meet. */
  bottom; ceiling;
  /** Worked out once each: flights, trees in the way of the next shot, and metres from the middle of the hole. */
  flights = new Map<string, Flown | null>();
  views = new Map<number, number>();
  away = new Map<number, number>();
  constructor(p: Place) {
    this.q = p.q;
    this.scene = p.scene;
    this.ball = p.ball;
    this.flag = p.flag;
    this.target = p.target;
    this.base = p.base;
    this.table = p.table;
    this.flagM = p.flagM;
    this.reachM = p.reachM;
    this.air = p.air;
    this.here = p.here;
    this.trees = treesOf(p.scene);
    const { low, high } = extent(p.scene);
    this.bottom = low - p.base - 3;
    this.ceiling = high - p.base;
  }
}

function fly(c: Here, x: SwingHere, deg: number): Flown | null {
  const key = `${x.t.clubId} ${x.t.size} ${deg}`;
  let got = c.flights.get(key);
  if (got !== undefined) return got;
  const w = c.air(deg);
  const ground = groundAlong(c.scene, c.ball, deg);
  let startDeg = x.t.launch.startDeg ?? 0;
  let down = follow(c, x.t.launch, w, ground);
  // Aimed off for the wind, as in the calculator, and for a side slope.
  for (let i = 0; i < 2 && down && (w.windAcross || startDeg); i++) {
    const off = Math.atan2(down.side, down.carry) / RAD;
    if (Math.abs(off) < 0.3) break;
    startDeg -= off;
    down = follow(c, { ...x.t.launch, startDeg }, w, ground);
  }
  got = down && scaled(x, w, down, startDeg);
  c.flights.set(key, got);
  return got;
}
/**
 * A flight carried on down through the ground, so that a shot a little longer or shorter can be followed to wherever it
 * comes down itself, and where this one meets the ground.
 */
function follow(c: Here, launch: Launch, w: Air, ground: Ground): Down | null {
  const p = simulate(launch, w, { targetHeight: c.bottom, pathStep: 0.12, step: 0.02 }).path;
  for (let i = 3, over = 0; i < p.length; i += 3) {
    const gap = p[i + 2]! - ground(p[i]!, p[i + 1]!);
    const fell = p[i - 1]! - p[i + 2]!;
    if (gap <= 0 && (fell > 0 || p[i]! > CLEAR_START)) {
      const k = over / (over - gap);
      const [dx, dy] = [p[i]! - p[i - 3]!, p[i + 1]! - p[i - 2]!];
      return { path: p, i, carry: p[i - 3]! + dx * k, side: p[i - 2]! + dy * k, heightM: p[i - 1]! - fell * k, deg: Math.atan2(fell, Math.hypot(dx, dy)) / RAD };
    }
    over = Math.max(0, gap);
  }
  return null;
}
function scaled(x: SwingHere, w: Air, d: Down, startDeg: number): Flown {
  const p = d.path;
  let { carry: far, side, heightM: level, i } = d;
  if (d.deg < 0) {
    // A bank caught it on the way up. What the ones that clear it do is judged by how far it would have gone on the level.
    level = 0;
    while (i < p.length - 3 && !(p[i + 2]! < 0 && p[i - 1]! >= 0)) i += 3;
    const k = p[i - 1]! / (p[i - 1]! - p[i + 2]!) || 0;
    [far, side] = [p[i - 3]! + k * (p[i]! - p[i - 3]!), p[i - 2]! + k * (p[i + 1]! - p[i - 2]!)];
  }
  const path: number[] = [];
  const add = (px: number, py: number, pz: number) => {
    const share = px / far;
    path.push(share, py - side * share + (share < 1 ? curveAt(x.pattern.shape, far, share) : 0), pz - level * share);
  };
  // Close in, where a tree matters most, the ball covers a lot of ground between points. High up there is nothing to meet.
  for (let j = 0; j < p.length; j += j < 18 || p[j + 2]! < HIGH ? 3 : 6) {
    if (j && j < 18) add((p[j]! + p[j - 3]!) / 2, (p[j + 1]! + p[j - 2]!) / 2, (p[j + 2]! + p[j - 1]!) / 2);
    add(p[j]!, p[j + 1]!, p[j + 2]!);
  }
  // A softer swing, to see how much a poor strike costs in this wind and down this hill.
  const slow = softer(x.t);
  const soft = slow && simulate({ ...slow.launch, startDeg }, w, { targetHeight: level, targetDistance: far, step: 0.02 }).landing;
  const share = soft ? soft.carry / far : 0;
  const good = share > 0.6 && share < 0.98;
  return {
    carry: d.carry, landingDeg: d.deg, startDeg, far, level, path: Float32Array.from(path),
    each: good ? (far - soft!.carry) / slow!.lost : far / x.pattern.carryM,
    bend: good ? (soft!.side - side * share) / (4 * share * (1 - share)) : 0,
  };
}

/** What is on the ground there, and how high the trees are. */
const kindAt = (c: Here, x: number, y: number): number => {
  const i = cellAt(c.scene, x, y);
  return i < 0 ? beyond(c.scene, x, y) : c.scene.surface[i]!;
};
const treeAt = (c: Here, i: number): number => (c.trees[i] && !c.scene.canopy ? MAPPED_TREE : c.trees[i]!);

/** Trees between a place and the flag, as strokes. Worked out once for each patch of ground. */
function view(c: Here, x: number, y: number, d: number): number {
  const { scene, flag, views } = c;
  const { canopy, ground: land } = scene;
  if (d < 40 || (!canopy && scene.known.trees === 'none')) return 0;
  const key = Math.round(x / 6) * 4096 + Math.round(y / 6);
  let v = views.get(key);
  if (v === undefined) {
    const [ux, uy] = [(flag[0] - x) / d, (flag[1] - y) / d];
    const low = land ? heightAt(scene, x, y) : 0;
    let hidden = 0;
    for (let m = 6; m < Math.min(130, d - 10); m += 4) {
      const i = cellAt(scene, x + ux * m, y + uy * m);
      if (i < 0) continue;
      const tree = treeAt(c, i);
      if (tree && tree + (land ? land[i]! - low : 0) > Math.min(m * 0.33, 22, (d - m) * 0.9)) hidden++;
    }
    v = Math.min(0.5, hidden * 0.12);
    views.set(key, v);
  }
  return v;
}

/** Metres from the middle of the hole, near enough. */
function offLine({ scene, away }: Here, x: number, y: number): number {
  const key = Math.round(x / 4) * 4096 + Math.round(y / 4);
  let v = away.get(key);
  if (v === undefined) away.set(key, (v = nearestOnLine([Math.round(x / 4) * 4, Math.round(y / 4) * 4], scene.line).distance));
  return v;
}

/** Strokes from where a ball finishes. `ux`, `uy` is the way it was going and `back` how far it came. */
export function after(c: Here, x: number, y: number, kind: number, ux: number, uy: number, back: number): number {
  const { scene, flag, table, here } = c;
  const d = Math.hypot(flag[0] - x, flag[1] - y);
  const grass = strokesAt(table, 'rough', d);
  const off = offLine(c, x, y);
  const astray = ASTRAY * Math.max(0, Math.min(1, (off - OWN) / (ELSEWHERE - OWN)));
  if (kind === ON.green) return strokesAt(table, 'green', d);
  if (kind === ON.fairway || kind === ON.tee) return strokesAt(table, 'fairway', d) + view(c, x, y, d) + astray;
  if (kind === ON.rough || kind === ON.path) {
    if (!scene.known.greenOutline && Math.hypot(x - scene.green[0], y - scene.green[1]) < 10) return strokesAt(table, 'green', d);
    if (scene.known.fairways) return grass + view(c, x, y, d) + astray;
    // The map doesn't say where the fairway is, and near the middle of the hole is the likeliest place for one.
    const share = Math.max(0.2, Math.min(1, (off - 12) / 23));
    return grass * share + strokesAt(table, 'fairway', d) * (1 - share) + view(c, x, y, d) + astray;
  }
  let v: number;
  if (kind === ON.bunker) v = strokesAt(table, 'sand', d);
  else if (kind === ON.water) {
    // One penalty stroke, and back to where it last crossed the edge.
    let m = 0;
    do m += 2;
    while (m < back && kindAt(c, x - ux * m, y - uy * m) === ON.water);
    v = 1 + strokesAt(table, 'rough', Math.hypot(flag[0] - x + ux * m, flag[1] - y + uy * m));
  } else if (kind === ON.out) v = 1 + here;
  else {
    let deep = 0;
    if (kind === ON.trees) for (const [dx, dy] of ROUND) if (kindAt(c, x + dx, y + dy) === ON.trees) deep++;
    const lost = 0.04 + 0.05 * deep;
    v = (1 - lost) * strokesAt(table, 'recovery', d) + lost * (1 + here);
  }
  return v;
}

export function hit(c: Here, x: SwingHere, line: Line, n: number): Tried | null {
  const flown = fly(c, x, line.flownDeg);
  if (!flown) return null;
  const { q, scene, ball, flag, target, table, base, ceiling, flagM, reachM } = c;
  const { setup: s } = q;
  const { canopy, ground: land, west, south, columns, rows } = scene;
  const [bx, by] = ball;
  const perM = 1 / scene.stepM;
  const weight = TROUBLE[q.strategy];
  const [ux, uy] = [Math.sin(line.deg * RAD), Math.cos(line.deg * RAD)];
  const ground: Ground = groundAlong(scene, ball, line.deg);
  const { t, pattern, shots } = x;
  const { far, level, path, each, bend, carry, landingDeg } = flown;
  const start = flown.startDeg * RAD;
  const counts = new Float64Array(SURFACES.length);
  const ends = new Float32Array(2 * n);
  const trouble: Tried['trouble'] = new Map();
  let [strokes, extra, finish] = [0, 0, 0];
  const run = (px: number, py: number): number => {
    const slope = (ground(px + 2, py) - ground(px - 2, py)) / 4;
    const usual = roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg, firmness: s.firmness, slope });
    const kind = (m: number) => kindAt(c, ball[0] + ux * m + uy * py, ball[1] + uy * m - ux * py);
    return runOut(
      ground, px, py, usual,
      (m) => { const k = kind(m); return k === ON.bunker || (scene.known.fairways && (k === ON.rough || k === ON.path)); },
      (m) => { const k = kind(m); return k === ON.water || k === ON.trees || k === ON.building; },
    );
  };
  // On a tee they pick a spot that is clear.
  const unsure = s.lie === 'tee' ? 0 : (s.accuracyM ?? 0);
  const wooded = canopy !== null || scene.known.trees === 'map';
  let missed = 0;
  for (let i = 0; i < n; i++) {
    const share = Math.max(0.03, 1 + (shots[2 * i]! * each) / far);
    // The shot starts off line, and the wind does the same to it as it would have.
    const off = start + Math.atan(shots[2 * i + 1]! / pattern.carryM);
    const reach = (far * share * Math.cos(off)) / Math.cos(start);
    const wide = (far * share * (Math.sin(off) - Math.sin(start))) / Math.cos(start);
    const blown = 4 * bend * (1 - share);
    const beside = BESIDE[i]! * unsure;
    const luck = LUCK[i]!;
    let px = 0;
    let py = 0;
    let gap = 0;
    let up = 0;
    let clear = 1;
    let own = s.lie !== 'trees';
    let caught = false;
    let rising = false;
    // Along its flight until it meets a tree or the ground.
    for (let k = 3; k < path.length; k += 3) {
      const m = path[k]! * reach;
      const side = path[k]! * (wide + blown * share) + path[k + 1]! * share + beside * Math.max(0, 1 - path[k]!);
      const z = level * path[k]! + path[k + 2]! * share;
      if (z > ceiling) {
        px = m;
        py = side;
        gap = up = z;
        own = false;
        continue;
      }
      const east = bx + ux * m + uy * side;
      const north = by + uy * m - ux * side;
      const col = Math.floor((east - west) * perM);
      const row = Math.floor((north - south) * perM);
      const cell = col < 0 || row < 0 || col >= columns || row >= rows ? -1 : row * columns + col;
      let floor = !land ? 0 : (cell >= 0 ? land[cell]! : heightAt(scene, east, north)) - base;
      if (m < CLEAR_START) floor = Math.min(0, floor);
      if (z <= floor && (z < up || m > CLEAR_START)) {
        const back = gap > 0 ? gap / (gap + floor - z) : 1;
        px += (m - px) * back;
        py += (side - py) * back;
        rising = z > up;
        break;
      }
      if (wooded && cell >= 0) {
        const tree = treeAt(c, cell);
        if (!tree) own = false;
        // The tree the position puts the ball in is most likely beside it, and a low one can go under the branches.
        else if (z < floor + tree && !(own && m <= OWN_TREE) && !(tree > UNDER.tall && z < floor + UNDER.gap)) {
          clear *= Math.exp((px - m) / LEAFY);
          if (clear < luck) {
            // It drops out of the tree.
            caught = true;
            px = m;
            py = side;
            break;
          }
        }
      }
      px = m;
      py = side;
      gap = z - floor;
      up = z;
    }
    const end = caught || rising ? px : px + run(px, py);
    const wx = bx + ux * end + uy * py;
    const wy = by + uy * end - ux * py;
    let kind = kindAt(c, wx, wy);
    if (caught && kind !== ON.out) kind = ON.trees;
    // Another hole's green is only somewhere to drop beside.
    if (kind === ON.green && Math.hypot(wx - scene.green[0], wy - scene.green[1]) > OTHER_GREEN) kind = ON.fairway;
    const v = after(c, wx, wy, kind, ux, uy, end);
    const bad = kind === ON.green || kind === ON.fairway || kind === ON.tee || kind === ON.rough || kind === ON.path ? 0 : Math.max(0, v - strokesAt(table, 'rough', Math.hypot(flag[0] - wx, flag[1] - wy)));
    counts[kind]!++;
    strokes += v;
    extra += bad;
    finish += end;
    if (!caught) {
      ends[2 * missed] = end;
      ends[2 * missed++ + 1] = py;
    }
    if (bad > 0) {
      let had = trouble.get(kind);
      if (!had) trouble.set(kind, (had = { cost: 0, along: 0, right: 0, n: 0 }));
      had.cost += bad / n;
      had.along += end;
      had.right += py;
      had.n++;
    }
  }
  const mean = 1 + strokes / n;
  const middle = carry + (landingDeg < 0 ? 0 : run(carry, 0));
  let score = mean + ((weight - 1) * extra) / n + FUSSY * Math.abs(line.off);
  if (q.picked) score += OFF_TARGET * Math.hypot(bx + ux * middle - target[0], by + uy * middle - target[1]);
  else if (q.favouriteM !== null && reachM < flagM - NEAR) {
    const left = Math.hypot(flag[0] - ball[0] - ux * middle, flag[1] - ball[1] - uy * middle);
    score -= LIKED * Math.exp(-(((left - q.favouriteM) / 15) ** 2));
  }
  return { swing: x, line, flown, n, finish: middle, score, strokes: mean, counts, trouble, ends: missed > n / 3 ? ends.subarray(0, 2 * missed) : null };
}

/** Everything about the place a shot is played from that doesn't change from club to club. */
export function range(q: CaddieQuestion, scene: Scene, bag: Bag, tuned: TunedBag) {
  const { setup: s } = q;
  if (s.competition || s.lie === 'green') return null;
  const effect = effectOf(s.lie, s.effect && { [s.lie]: s.effect });
  let usable = fromHere(tuned.filter(({ club }) => canHit(club, s.lie)), effect, bag);
  const f = localFrame(scene.origin);
  const target = f.toXY(s.target);
  const flag = f.toXY(q.flag);
  let ball = f.toXY(s.from);
  const measured = dist(ball, target);
  // A laser is right about how far, so it is the ball that must be somewhere else along the line.
  if (s.laserM !== null && measured > 1) ball = [target[0] + ((ball[0] - target[0]) * s.laserM) / measured, target[1] + ((ball[1] - target[1]) * s.laserM) / measured];
  if (!usable.length || cellAt(scene, ...ball) < 0) return null;
  const flagM = dist(ball, flag);
  const targetDeg = bearing(ball, target);
  const flagDeg = bearing(ball, flag);
  const targetM = dist(ball, target);
  const table = tableFor(q.strokes, bag.handicap);
  const accuracyM = s.laserM === null ? (s.accuracyM ?? null) : null;
  const [bx, by] = ball;
  const base = heightAt(scene, bx, by);
  const { along } = nearestOnLine(ball, scene.line);

  // A ball on a slope comes out higher or lower, and off to one side.
  const slope = stanceAt(scene, f.toLngLat(ball), targetDeg, { lie: s.lie, accuracyM }) ?? LEVEL;
  const tipped = usable.map(({ club, t }) => ({ club, t: fromSlope(t, slope), flat: t.launch.launchDeg }));
  const up = tipped.filter(({ t, flat }) => t.launch.launchDeg >= GETS_UP * flat);
  usable = up.length ? up : tipped;
  const held = up.length > 0 && up.length < tipped.length;
  const wild = effect.spread * slopeSpread(slope);

  const swings: SwingHere[] = usable.map(({ club, t }) => {
    const carryM = t.carry * (t.lie ?? 1);
    const pattern = patternOf({ club, size: t.size, carryM, handicap: bag.handicap, leftHanded: bag.leftHanded, lieSpread: wild, accuracyM });
    return { club, t, pattern, shots: scatter(pattern, SHOTS), usual: carryM + t.roll, goes: carryM + t.roll };
  });

  const air = (deg: number): Air =>
    airFor({
      windKmh: s.wind?.kmh ?? 0,
      windFromDeg: s.wind ? relativeWind(s.wind.fromDeg, deg) : 0,
      tempC: s.tempC ?? bag.measuredTempC,
      altitudeM: q.altitudeM ?? bag.measuredAltitudeM,
      pressureHpa: s.pressureHpa,
      windGrowsWithHeight: s.windGrowsWithHeight,
    });

  const c = new Here({ q, scene, ball, flag, target, base, table, flagM, reachM: 0, air, here: strokesAt(table, PLACE_OF[s.lie], flagM) });
  // A gale or a big drop puts the flag in reach or out of it. The longest few are flown, as a low one can meet a rise that the
  // next goes over, and the others gain or lose about as much. One that a bank stops goes no further than the bank.
  const byUsual = [...swings].sort((a, b) => b.usual - a.usual);
  const flights = byUsual.slice(0, 3).map((x) => fly(c, x, flagDeg));
  const gains = flights.map((f, i) => (f ? f.far / byUsual[i]!.pattern.carryM : 1));
  byUsual.forEach((x, i) => (x.goes *= gains[i] ?? Math.max(...gains)));
  const reachM = (c.reachM = Math.max(...byUsual.map((x, i) => (flights[i] && flights[i].landingDeg < 0 ? flights[i].carry : x.goes))));

  /** The middle of the hole at a distance from the ball, or the flag for a shot that gets that far. */
  function wayFor(x: SwingHere): number {
    if (q.picked) return targetDeg;
    if (x.goes > flagM - NEAR) return flagDeg;
    let walked = 0;
    for (let i = 1; i < scene.line.length; i++) {
      const [a, b] = [scene.line[i - 1]!, scene.line[i]!];
      const long = dist(a, b);
      walked += long;
      if (walked < along || dist(ball, b) < x.goes) continue;
      const from = Math.max(0, 1 - (walked - along) / long);
      for (let k = from; k <= 1; k += 2 / long) {
        const p: XY = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        if (dist(ball, p) >= x.goes) return bearing(ball, p);
      }
      return bearing(ball, b);
    }
    return flagDeg;
  }
  function lines(x: SwingHere): Line[] {
    const middle = wayFor(x);
    const step = Math.atan((APART * x.pattern.sideM) / Math.max(20, x.usual)) / RAD;
    const out: Line[] = [];
    // They have chosen where it is to go. The caddie says which club, and what is there.
    if (q.picked) return [{ deg: middle, off: 0, flownDeg: middle }];
    for (let k = -LINES; k <= LINES; k += 2) out.push({ deg: middle + k * step, off: k, flownDeg: middle + Math.round((k * step) / 8) * 8 });
    return out;
  }

  /** All round, for getting out of trees. */
  function anyWay(x: SwingHere): Line[] {
    const middle = wayFor(x);
    return Array.from({ length: 21 }, (_, i) => (i - 10) * 8).map((turn) => ({ deg: middle + turn, off: turn / 8, flownDeg: middle + turn }));
  }

  /** How far off the line to aim for the wind, and for a side slope, where the ball doesn't start quite where the swing is aimed. */
  const aimedOff = (x: Tried) => x.flown.startDeg - (x.swing.t.launch.startDeg ?? 0);

  /** The same swing with every shot, on its line and the ones either side of it. */
  function closer(x: Tried): Tried {
    const step = Math.atan((APART * x.swing.pattern.sideM) / Math.max(20, x.swing.usual)) / RAD;
    const near = (q.picked ? [0] : [0, -1, -0.5, 0.5, 1]).flatMap((k) => hit(c, x.swing, { ...x.line, deg: x.line.deg + k * step, off: x.line.off + k }, SOME) ?? []);
    let best = near.reduce((a, b) => (b.score < a.score ? b : a));
    const { was } = q;
    if (was?.to && was.clubId === x.swing.club.id && was.size === x.swing.t.size) {
      const deg = bearing(ball, f.toXY(was.to)) - aimedOff(x);
      const turn = ((deg - x.line.flownDeg + 540) % 360) - 180;
      const same = Math.abs(turn) < 12 && hit(c, x.swing, { ...x.line, deg, off: x.line.off + (((deg - x.line.deg + 540) % 360) - 180) / step }, SOME);
      if (same && same.score < best.score + SAME_LINE) best = same;
    }
    return hit(c, x.swing, best.line, SHOTS)!;
  }

  function choice(x: Tried): Choice {
    const { carry } = x.flown;
    const { t, pattern } = x.swing;
    const flight = simulate({ ...t.launch, startDeg: x.flown.startDeg }, air(x.line.deg), { ground: groundAlong(scene, ball, x.line.deg), pathStep: 0.12 });
    const off = aimedOff(x);
    const deg = x.line.deg + off;
    const seen = checkTrees(skyline(scene, f.toLngLat(ball), x.line.deg, { underTrees: s.lie === 'trees' }), trackOf(flight.path), 0, { reach: pattern.depthM / pattern.carryM, sideDeg: Math.atan(pattern.sideM / pattern.carryM) / RAD });
    const [ux, uy] = [Math.sin(x.line.deg * RAD), Math.cos(x.line.deg * RAD)];
    const oval = x.ends ? ovalOf(x.ends) : { along: x.finish, right: 0, alongM: x.swing.pattern.depthM * 1.5, acrossM: x.swing.pattern.sideM * 1.5 };
    // A bank or a ridge can catch the very middle of a shot that nearly always clears it.
    const finish = Math.abs(oval.along - x.finish) > 0.1 * x.finish ? oval.along : x.finish;
    const far = finish > flagM - NEAR ? flagM : finish;
    const path: [number, number][] = [];
    for (let i = 0; i < flight.path.length; i += 3) path.push([flight.path[i]!, flight.path[i + 2]!]);
    return {
      option: {
        clubId: x.swing.club.id,
        name: x.swing.club.name,
        size: x.swing.t.size,
        carry: Math.min(finish, Math.max(carry, finish - t.roll)),
        finish,
        past: finish - targetM,
        drift: -targetM * Math.tan(off * RAD) || 0,
        apex: flight.apex,
        landingDeg: x.flown.landingDeg,
        estimate: x.swing.t.carryIsEstimate,
        path,
      },
      aimDeg: ((deg - targetDeg + 540) % 360) - 180,
      aim: f.toLngLat([ball[0] + far * Math.sin(deg * RAD), ball[1] + far * Math.cos(deg * RAD)]),
      lands: { at: f.toLngLat([ball[0] + ux * oval.along + uy * oval.right, ball[1] + uy * oval.along - ux * oval.right]), alongM: oval.alongM, acrossM: oval.acrossM, bearing: (x.line.deg + 360) % 360 },
      chances: Object.fromEntries(SURFACES.map((k, i) => [k, x.counts[i]! / x.n])) as Chances,
      strokes: x.strokes,
      trees: { verdict: seen.verdict, at: seen.at },
      layUp: reachM > flagM - NEAR && finish < flagM - 30,
      risk: riskOf(x),
    };
  }

  /** The full swing that would be picked by distance alone. */
  const byDistance = (xs: Tried[]): Tried | undefined =>
    xs.filter((x) => x.swing.t.size === 'full').sort((a, b) => (q.picked ? Math.abs(a.finish - targetM) - Math.abs(b.finish - targetM) : reachM > flagM - NEAR ? Math.abs(a.finish - flagM) - Math.abs(b.finish - flagM) : b.finish - a.finish))[0];
  const forFlag = (x: Tried) => x.finish > flagM - NEAR;
  /** What costs the most when it goes wrong, and which way that is. Null when it hardly ever does. */
  function worst(x: Tried): { kind: Surface; way: 'left' | 'right' | 'short' | 'long' } | null {
    const [kind, t] = [...x.trouble].filter(([, t]) => t.n > 0.05 * x.n).sort((a, b) => b[1].cost - a[1].cost)[0] ?? [];
    if (kind === undefined || !t || t.cost < 0.03) return null;
    const [along, right] = [t.along / t.n - (forFlag(x) ? flagM : x.finish), t.right / t.n];
    // Water right across is as much one side as the other, and calling it left or right would send the player the wrong way.
    const sideways = Math.abs(right) > Math.max(Math.abs(along) * 0.7, 0.4 * x.swing.pattern.sideM);
    return { kind: SURFACES[kind]!, way: sideways ? (right > 0 ? 'right' : 'left') : along > 0 ? 'long' : 'short' };
  }
  function riskOf(x: Tried): string | null {
    const w = worst(x);
    if (w?.kind === 'trees' && w.way === 'short' && x.counts[ON.trees]! > 0.25 * x.n) return 'Trees in the way';
    return w && `${upper(briefly(w.kind, w.way, forFlag(x), scene.known.outOfBounds))} in play`;
  }
  /** One reason, with no numbers in it: the screen has those. */
  function why(best: Tried, looked: Tried[]): string {
    if (q.picked) return looked.every((x) => Math.abs(best.finish - targetM) < Math.abs(x.finish - targetM) + 2) ? 'Finishes nearest the spot you picked' : 'Finishes close to the spot you picked';
    const inReach = reachM > flagM - NEAR;
    const words = (x: Tried, w: NonNullable<ReturnType<typeof worst>>) => (w.kind === 'bunker' && forFlag(x) ? 'the ' : '') + troubleWords(w.kind, w.way, forFlag(x), scene.known.outOfBounds);
    const cost = (x: Tried, kind: Surface) => x.trouble.get(ON[kind])?.cost ?? 0;
    if (looked.every((x) => x.counts[ON.trees]! > 0.15 * x.n) && best.counts[ON.trees]! > 0.25 * best.n) return 'Trees are close on every line from here';
    if (!inReach && q.favouriteM !== null && Math.abs(Math.hypot(flag[0] - bx - best.finish * Math.sin(best.line.deg * RAD), flag[1] - by - best.finish * Math.cos(best.line.deg * RAD)) - q.favouriteM) < 15) return 'Leaves the distance you like';
    const usual = byDistance(looked);
    const greens = (x: Tried) => x.counts[ON.green]! / x.n;
    if (usual && usual.swing.club !== best.swing.club) {
      const w = worst(usual);
      if (w && cost(best, w.kind) < 0.7 * cost(usual, w.kind)) return `${usual.swing.club.name} brings ${words(usual, w)} into play`;
      if (best.finish < flagM - 30 && inReach) return 'Laying up leaves an easier shot than going for it';
      if (!inReach) return best.counts[ON.fairway]! > usual.counts[ON.fairway]! * 1.1 ? `Finds the fairway more often than ${usual.swing.club.name}` : 'Leaves a better next shot';
      if (scene.known.greenOutline && greens(best) > greens(usual) + 0.04) return `Better chance of the green than ${usual.swing.club.name}`;
      return best.finish > usual.finish ? 'A bit more club, because poor strikes come up short' : 'Short of the flag is better than past it here';
    }
    if (Math.abs(best.line.off) >= 1.5) {
      const middle = wayFor(best.swing);
      const straight = hit(c, best.swing, { deg: middle, off: 0, flownDeg: middle }, SHOTS);
      const w = straight && worst(straight);
      if (w && w.way !== 'long' && cost(best, w.kind) < 0.7 * cost(straight, w.kind)) return `Aimed to miss ${words(straight, w)}`;
    }
    if (!inReach) return held ? 'As much club as this downhill lie allows' : 'Gets you furthest up the hole';
    if (!scene.known.greenOutline) return 'Finishes nearest the flag';
    if (greens(best) > 0.05 && looked.every((x) => greens(x) <= greens(best))) return 'Best chance of the green';
    // A near tie goes to the club anyone would expect, or to the one that was on the board a moment ago.
    return looked.every((x) => x.strokes > best.strokes - 0.005) ? 'Fewest strokes on average' : 'As good as any club from here';
  }
  return { here: c, swings, lines, anyWay, closer, choice, why, byDistance, air, ball, flagM, targetM, reachM };
}

/** Estimates. A tree with no height, how much leaf stops a ball two times in three, and the rest as in `trees.ts`. */
export const MAPPED_TREE = 10;
export const LEAFY = 5;
export const OWN_TREE = 10;
export const UNDER = { tall: 6, gap: BRANCHES_M };
/** Higher than any tree. */
const HIGH = 32;
/**
 * Estimate: a club that a downhill lie leaves with less than this share of its launch isn't one to hit from there. It rules out a
 * 3-wood down about 10%, a 5-iron down 13% and a 7-iron down 17%. They would skim the ground, and the caddie took them to be stopped
 * by the first rise.
 */
const GETS_UP = 0.6;
/** A bank this close doesn't stop the ball either, as in `scene.ts`. */
const CLEAR_START = 15;
/** Metres from the middle of the hole where it starts to be another hole's ground, where it is all the way, and what being there costs. */
const [OWN, ELSEWHERE, ASTRAY] = [30, 50, 0.35];
/** Further than this from the middle of the green is a different one. */
const OTHER_GREEN = 45;
/** Six metres each way: with trees on every side a ball is often lost. */
const ROUND: XY[] = [[6, 0], [-6, 0], [0, 6], [0, -6]];
/**
 * What leaving the distance the player asked for is worth, in strokes. The brief has lay-ups go there, so it beats a longer club that
 * gets up to about 60 m nearer, and no more: it is never worth going into trouble for.
 */
export const LIKED = 0.6;
/** And for each metre away from a target they put down themselves. */
const OFF_TARGET = 0.02;

const soft = new WeakMap<TunedSwing, { launch: Launch; lost: number } | null>();
/** The same swing hit with less, and how much shorter that is on a still, level day. */
function softer(t: TunedSwing): { launch: Launch; lost: number } | null {
  let got = soft.get(t);
  if (got === undefined) {
    const launch = { ...t.launch, ballSpeedMph: t.launch.ballSpeedMph * 0.92 };
    const [a, b] = [simulate(t.launch).landing, simulate(launch).landing];
    got = a && b && a.carry - b.carry > 1 ? { launch, lost: a.carry - b.carry } : null;
    soft.set(t, got);
  }
  return got;
}

const extents = new WeakMap<Scene, { low: number; high: number }>();
/** The lowest ground, and the highest ground with the tallest tree on it. */
function extent(s: Scene): { low: number; high: number } {
  let e = extents.get(s);
  if (!e) {
    let [low, high, tree] = [Infinity, -Infinity, s.canopy ? 0 : MAPPED_TREE];
    for (const h of s.ground ?? [0]) {
      if (h < low) low = h;
      if (h > high) high = h;
    }
    for (const t of s.canopy ?? []) if (t > tree) tree = t;
    extents.set(s, (e = { low, high: high + tree }));
  }
  return e;
}

let kept: { of: StrokesTable | null; handicap: number | null; table: Strokes } | null = null;
function tableFor(of: StrokesTable | null, handicap: number | null): Strokes {
  if (kept?.of !== of || kept.handicap !== handicap) kept = { of, handicap, table: strokesFor(of ?? usualStrokes(handicap)) };
  return kept.table;
}

const upper = (w: string): string => w[0]!.toUpperCase() + w.slice(1);
/** "front bunker", "water on the left". What is short or long is only called front or back of a green. */
function troubleWords(kind: Surface, way: 'left' | 'right' | 'short' | 'long', atGreen: boolean, marked: boolean): string {
  if (kind === 'bunker' && atGreen) return `${{ left: 'left', right: 'right', short: 'front', long: 'back' }[way]} bunker`;
  const what = { bunker: 'bunker', water: 'water', trees: 'trees', out: marked ? 'out of bounds' : 'the edge of the course', building: 'buildings' }[kind as 'bunker'];
  return `${what} ${way === 'short' ? 'in front' : way === 'long' ? (atGreen ? 'behind the green' : 'further on') : `on the ${way}`}`;
}

/** The same in as few words as a golfer would use, for the narrow rows: "water left", "trees ahead". */
function briefly(kind: Surface, way: 'left' | 'right' | 'short' | 'long', atGreen: boolean, marked: boolean): string {
  if (kind === 'bunker' && atGreen) return troubleWords(kind, way, atGreen, marked);
  return `${kind === 'out' ? (marked ? 'out of bounds' : 'course edge') : kind === 'building' ? 'buildings' : kind} ${way === 'short' && (kind === 'trees' || !atGreen) ? 'ahead' : way === 'long' && !atGreen ? 'further on' : way}`;
}

function missing({ setup: s }: CaddieQuestion, { known, ground }: Scene): string[] {
  const out: string[] = [];
  if (!ground) out.push('No laser heights here, so hills aren’t counted');
  if (!s.wind) out.push('No forecast, so wind isn’t counted');
  if (!known.greenOutline) out.push('The edge of the green isn’t mapped');
  if (!known.fairways) out.push('The fairway isn’t mapped');
  if (!known.bunkers) out.push('Bunkers aren’t mapped');
  if (!known.water) out.push('Water isn’t mapped');
  if (known.trees === 'none') out.push('Trees aren’t mapped');
  return out;
}
