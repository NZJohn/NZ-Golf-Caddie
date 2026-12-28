/**
 * Around the green: chip, pitch or bump and run, and out of the sand. Which club, where to land it and how far it runs.
 *
 * Every club the player might use is tried at every landing spot, hit a couple of dozen times with a player's usual errors over
 * the real slope of the green, and judged by about how many strokes it takes from wherever the ball stops. All of it is estimated.
 *
 * It is not a putting aid. It never shows a line or a break, and on the green it says nothing at all (DECISIONS 41 and 63).
 */
import type { Club } from '../bag/model.ts';
import type { Course } from '../course/mine.ts';
import type { Terrain } from '../course/terrain.ts';
import type { Hole } from '../course/types.ts';
import type { Firmness } from '../flight/roll.ts';
import type { LngLat, XY } from '../geo/geo.ts';
import { fromNZTM, toNZTM } from '../geo/nztm.ts';
import type { Lie, Wind } from '../round/types.ts';
import { GREEN, greenside, heightAt, letRoll, MOWN, nearGreen, PLAIN, riseAt, ROUGH, SAND, treeAt, WET, whatIsAt, type Greenside, type On, type Rest } from './greenside.ts';
import type { StrokesTable } from './caddie.ts';
import { effectOf, type LieChanges } from './lies.ts';
import { spaced } from './spread.ts';
import { strokesAt, strokesFor, usualStrokes, type Strokes } from './strokes.ts';
import { relativeWind, windParts } from './wind.ts';

export const SHORT_KINDS = ['chip', 'pitch', 'bump', 'sand', 'putt'] as const;
export type ShortKind = (typeof SHORT_KINDS)[number];

export interface ShortShot {
  kind: ShortKind;
  clubId: string;
  clubName: string;
  /** Where it comes down. For a putt from off the green that is the ball itself. */
  land: LngLat;
  carryM: number;
  /** Bounce and roll together. */
  runM: number;
  /** How far past the near edge of the green it comes down. Below 0 it lands short of the green. Null without an outline, or if it starts on the green's edge. */
  ontoM: number | null;
  /** How far to the right (+) or left (−) of the straight way to the flag, to let the slope bring it back. 0 when that is under a metre. */
  sideM: number;
  /** About where a good one stops: past (+) or short of (−) the flag. */
  pastM: number;
  why: string;
}
export interface ShortAnswer {
  best: ShortShot;
  /** Another way to play it that is nearly as good. */
  other: ShortShot | null;
  /** Where the green starts and stops, metres from the ball on the way to the flag. Null without an outline. */
  green: [from: number, to: number] | null;
  /** What couldn't be counted, in words fit to show. */
  missing: string[];
}
export interface ShortQuestion {
  from: LngLat;
  flag: LngLat;
  lie: Lie;
  clubs: Club[];
  handicap: number | null;
  firmness: Firmness;
  competition: boolean;
  /** Typed from a laser. The ball is moved along the line to suit. */
  laserM?: number | null;
  /** How far out the position could be. */
  accuracyM?: number | null | undefined;
  wind?: Wind | null;
  /** The player's own figures for lies. */
  lies?: LieChanges | undefined;
  /** The player's own table of strokes. Null or missing uses ours. */
  strokes?: StrokesTable | null | undefined;
  /** The last answer, so that a step to one side doesn't change the club for one that is no better. */
  last?: ShortShot | null;
}

/** Within this far of the flag it is a short shot, and further away a swing with a number to it. */
export const SHORT_M = 50;
/** Sand beside the green is always a short shot, and a big green can put its flag this far off. */
const SAND_M = 60;

/** Once it is a short shot it stays one for this many metres more, or the board would change back and forth on the edge of it. */
const LET_GO = 3;
/** Whether `shortGame` has anything to say from here. `already` is that it was saying it a moment ago. */
export const isShort = (distanceM: number, lie: Lie, already = false): boolean =>
  lie !== 'green' && lie !== 'tee' && distanceM >= 2 && distanceM <= (lie === 'greensideBunker' ? SAND_M : SHORT_M) + (already ? LET_GO : 0);

/** Ways of hitting it. `run` is a low ball that lands early, `soft` a high one, `splash` one out of sand. */
type Way = 'run' | 'soft' | 'splash';
interface Stroke {
  club: Club;
  way: Way;
  /** Tangent of the angle it leaves at. */
  up: number;
  /** Share of its forward speed left after it lands on a green. */
  keeps: number;
  least: number;
  most: number;
  /** Extra strokes for being the wrong tool for most players. */
  dislike: number;
  sand?: true;
}
const TAN = (deg: number): number => Math.tan((deg * Math.PI) / 180);
const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

/**
 * Estimates, set so that on a level green of middling speed a chip with a pitching wedge runs twice as far as it flies, one with
 * an 8-iron nearly four times and one with a sand wedge about as far again. A pitch with a sand wedge runs a quarter of its flight,
 * and a splash out of sand about 40%.
 */
function strokeOf(club: Club, way: Way, rough: number): Stroke {
  const l = club.loft;
  const full = club.carry?.metres ?? 100;
  const grass = Math.sqrt(rough);
  // Putt when you can, chip when you can’t, and pitch when you must.
  const odd = (l >= 58 ? 0.06 : l < 38 ? 0.05 : 0) + (way === 'soft' ? 0.06 : 0);
  if (way === 'run') return { club, way, up: TAN(0.58 * l), keeps: grass * Math.max(0.3, 0.68 - 0.0135 * (l - 34)), least: 1.5, most: l < 44 ? 28 : 18, dislike: odd };
  if (way === 'soft') return { club, way, up: TAN(3 + 0.8 * l), keeps: grass * Math.max(0.2, 0.343 - 0.006 * (l - 42)), least: 5, most: Math.max(12, 0.72 * full), dislike: odd };
  return { club, way, up: TAN(3 + 0.8 * l), keeps: Math.max(0.28, 0.366 - 0.004 * (l - 46)), least: 3, most: 22 + 1.3 * (55 - l), dislike: l >= 58 ? 0.03 : 0, sand: true };
}

/** What a player carrying an iron and a wedge or two would think of hitting from here. */
function waysFor(clubs: Club[], lie: Lie, far: number): Stroke[] {
  const usable = clubs.filter((c) => c.enabled && c.kind !== 'putter' && c.kind !== 'driver' && c.kind !== 'wood' && c.loft >= 27);
  const most = Math.max(...usable.map((c) => c.loft));
  const least = lie === 'heavyRough' ? 44 : lie === 'lightRough' ? 38 : 30;
  const sand = lie === 'greensideBunker' || lie === 'fairwayBunker';
  const rough = lie === 'heavyRough' ? 1.4 : lie === 'lightRough' || lie === 'trees' ? 1.2 : 1;
  const out: Stroke[] = [];
  for (const c of usable) {
    const last = c.loft === most;
    if (sand) {
      if (c.loft >= 44 || last) out.push(strokeOf(c, 'splash', 1));
      if (far > 30 && c.loft >= 40 && (c.loft < 58 || last)) out.push({ ...strokeOf(c, 'soft', 1), least: 20, sand: true });
      continue;
    }
    if (c.loft >= least || last) out.push(strokeOf(c, 'run', rough));
    if (lie !== 'trees' && (c.loft >= 44 || last)) out.push(strokeOf(c, 'soft', rough));
  }
  return out;
}

// ---- Where one goes ----

const G = 9.81;
interface Shot {
  g: Greenside;
  from: XY;
  /** Height of the ball. NaN without a survey. */
  base: number;
}
/** One ball sent along `line` (radians, clockwise from north). `runs` is luck with the bounce, and `struck` how much faster or slower a bad one comes off the ground. Null if it can't get up there. */
function hit({ g, from, base }: Shot, s: Stroke, line: number, carry: number, runs = 1, struck = 1): { rest: Rest; land: XY } | null {
  const [ue, un] = [Math.sin(line), Math.cos(line)];
  const land: XY = [from[0] + ue * carry, from[1] + un * carry];
  const up = heightAt(g, ...land) - base || 0;
  const rise = carry * s.up - up;
  if (rise < 0.1 * carry) return null;
  const speed = Math.sqrt((G * carry * carry) / (2 * rise));
  // Against the ground it meets, which is flatter where that falls away.
  const falls = s.up - (2 * up) / carry + riseAt(g, ...land, ue, un);
  // Coming down flatter than it went up it skips on, and steeper it stops.
  const on = whatIsAt(g, ...land);
  // The first bounce on a green is much the same every time. Anywhere else it is a gamble.
  const luck = 1 + (runs - 1) * (on === GREEN ? 1 : on === MOWN ? 2 : 3);
  const keeps = s.keeps * clamp(Math.sqrt(s.up / Math.max(0.05, falls)), 0.7, 1.35) * (s.way === 'soft' ? Math.sqrt(clamp(1.25 - carry / 100, 0.8, 1.25)) : 1);
  // However thin it was hit, it never leaves the ground faster than it came down.
  return { rest: letRoll(g, ...land, ue, un, speed * Math.min(1, keeps * Math.max(0.2, luck) * struck)), land };
}

/** What a low ball has to get over on the way: a bank, the lip of a bunker or a tree. In metres short of clearing it. */
function stopped({ g, from, base }: Shot, s: Stroke, line: number, carry: number): number {
  if (!g.terrain) return 0;
  const [ue, un] = [Math.sin(line), Math.cos(line)];
  const up = heightAt(g, from[0] + ue * carry, from[1] + un * carry) - base || 0;
  let worst = 0;
  for (let x = 2; x < carry - 1; x += 1) {
    const [e, n] = [from[0] + ue * x, from[1] + un * x];
    const z = x * s.up - (x * x * (carry * s.up - up)) / (carry * carry);
    const ground = heightAt(g, e, n) - base || 0;
    worst = Math.max(worst, ground - z);
    const tree = treeAt(g, e, n);
    // Under the branches is open. How low they hang isn't known, so 2 m is a guess.
    if (tree > 3 && x > 3 && z - ground > 2 && z - ground < tree) worst = Math.max(worst, 1);
  }
  return worst;
}

// ---- How good it is ----

/** About how many strokes it takes from where the ball stopped. */
function after(t: Strokes, on: On, m: number): number {
  if (on === GREEN) return strokesAt(t, 'green', m);
  if (on === SAND) return strokesAt(t, 'sand', m);
  if (on === MOWN) return Math.min(strokesAt(t, 'green', m) + 0.2, strokesAt(t, 'fairway', m));
  return strokesAt(t, 'rough', m) + (on === WET ? 1 : 0);
}
let table: { key: string; t: Strokes } | null = null;
function tableFor(mine: StrokesTable | null | undefined, handicap: number | null): Strokes {
  const key = JSON.stringify(mine ?? handicap);
  if (table?.key !== key) table = { key, t: strokesFor(mine ?? usualStrokes(handicap)) };
  return table.t;
}

/** Close to the inverse of the normal curve. */
const bell = (p: number): number => 4.91 * (p ** 0.14 - (1 - p) ** 0.14);
/** Spread evenly over a bell curve, and always the same ones, so that two shots are compared on the same luck. */
const LUCK: [long: number, wide: number, run: number][] = Array.from({ length: 32 }, (_, i) => [bell(spaced(i, 2)), bell(spaced(i, 3)), bell(spaced(i, 5))]);

interface Errors {
  /** Typical, as a share of the flight. */
  long: number;
  /** Radians. */
  wide: number;
  run: number;
  /** One in how many is hit fat or thin. */
  mis: number;
}
/** Estimates, by handicap. The higher the ball goes, the more goes wrong. */
export function errorsOf(way: Way, loft: number, lie: Lie, handicap: number | null, lies?: LieChanges): Errors {
  const h = clamp(handicap ?? 20, 0, 54);
  const k = Math.sqrt(way === 'splash' ? 1 : effectOf(lie, lies).spread);
  const [long, wide, mis] = way === 'run' ? [0.09 + 0.0022 * h, 0.035 + 0.001 * h, 0.015 + 0.002 * h] : way === 'soft' ? [0.1 + 0.0028 * h, 0.04 + 0.0014 * h, 0.03 + 0.004 * h] : [0.15 + 0.004 * h, 0.05 + 0.0015 * h, 0.06 + 0.006 * h];
  return { long: long * k, wide: wide * k, run: 0.05 + 0.001 * h, mis: mis * k * (way === 'run' ? 1 + (loft - 40) / 30 : loft >= 58 ? 1.3 : 1) * (lie === 'bare' && way === 'soft' ? 1.8 : 1) };
}

interface Tried {
  s: Stroke;
  carry: number;
  line: number;
  land: XY;
  rest: Rest;
  /** It comes down before the green and runs up onto it. */
  early: boolean;
  cost: number;
}
interface Aim extends Shot {
  /** The map has the ball on the green, whatever the player calls the lie. A slope there would be help with a putt, so none is used or told. */
  onIt: boolean;
  t: Strokes;
  flag: XY;
  line: number;
  far: number;
}
const wayOff = (a: XY, r: Rest): number => Math.hypot(r.e - a[0], r.n - a[1]);

/** Aimed so that the slope brings it back to the flag, as near as it can be. Only the landing spot moves. */
function settle(a: Aim, s: Stroke, carry: number): { line: number; rest: Rest; land: XY } | null {
  let best: { line: number; rest: Rest; land: XY; off: number } | null = null;
  let turn = 0;
  for (let i = 0; i < 5; i++) {
    const got = hit(a, s, a.line + turn, carry);
    if (!got) break;
    const off = wayOff(a.flag, got.rest);
    if (!best || off < best.off) best = { line: a.line + turn, off, ...got };
    const [de, dn] = [got.rest.e - a.from[0], got.rest.n - a.from[1]];
    const wide = Math.atan2(de * Math.cos(a.line) - dn * Math.sin(a.line), de * Math.sin(a.line) + dn * Math.cos(a.line));
    if (a.onIt || Math.abs(wide) * a.far < 0.4) break;
    // Slopes are only known roughly, so it never goes far off the straight way.
    const most = Math.min(MOST_TURN, MOST_ASIDE / carry);
    const next = clamp(turn - (i ? 0.6 : 1) * wide, -most, most);
    if (Math.abs(next - turn) * a.far < 0.2) break;
    turn = next;
  }
  return best;
}
/** Radians, and metres. */
const MOST_TURN = 0.22;
const MOST_ASIDE = 4;

/** How far a bad one flies, its luck with the bounce, and what its speed off the ground is multiplied by. */
type Bad = [carry: number, runs: number, struck: number];
const FAT = (carry: number): Bad => [Math.max(1, carry * 0.4), 1, 0.5];
const THIN = (carry: number): Bad => [Math.min(carry * 1.3, carry + 12), 1, 1.4];

/** Strokes for landing it somewhere else than on the green. Short grass is nearly as good, and nobody means to land it in the rough. */
const OFF_GREEN: Record<On, number> = [0.4, 0.2, 0.1, 0, 9, 9];

/** And for each metre it has to run before it gets there. What the grass is like there is a guess, and more of one where the map doesn’t say. */
const RUN_UP: Record<On, number> = [0.05, 0.05, 0.012, 0, 0, 0];
const runUp = (g: Greenside, [e, n]: XY, line: number, on: On): number => {
  let m = 0;
  while (on !== GREEN && m < 40 && whatIsAt(g, e + m * Math.sin(line), n + m * Math.cos(line)) !== GREEN) m++;
  return m * RUN_UP[on];
};
/** And for landing it less than this far in from the edge, metres. Nobody aims that fine. */
const ROOM = 1.5;
const TOO_CLOSE = 0.06;
/** Where leaving it past the flag is hardly any better, go at the flag. Strokes for each metre. */
const NEAR_IT = 0.03;

/** For skimming one over sand or water that a higher shot would clear. */
const LOW_OVER = 0.15;

function price(a: Aim, s: Stroke, carry: number, e: Errors, over: boolean): Tried | null {
  const mid = settle(a, s, carry);
  // It has to finish on the green, or on the short grass beside it. Leaving it short of trouble is for the longer clubs.
  if (!mid || (mid.rest.on !== GREEN && (mid.rest.on !== MOWN || wayOff(a.flag, mid.rest) > 7))) return null;
  if (wayOff(a.flag, mid.rest) > 4 + (along(a, mid.rest) < a.far ? 0.08 : 0.15) * a.far) return null;
  const lands = whatIsAt(a.g, ...mid.land);
  if (lands === SAND || lands === WET) return null;
  const from = (r: { rest: Rest } | null): number => (r ? after(a.t, r.rest.on, wayOff(a.flag, r.rest)) : after(a.t, ROUGH, a.far) + 0.2);
  // However short the shot, nobody lands it to the centimetre.
  const long = Math.hypot(e.long * carry, 0.35);
  let sum = 0;
  for (const [l, w, r] of LUCK) sum += from(hit(a, s, mid.line + w * e.wide, Math.max(1, carry + l * long), Math.max(0.3, 1 + r * e.run)));
  const [fat, thin] = [FAT(carry), THIN(carry)].map((bad) => from(hit(a, s, mid.line, ...bad))) as [number, number];
  const lip = stopped(a, s, mid.line, carry);
  const cost = (1 - e.mis) * (sum / LUCK.length) + (e.mis * (fat + thin)) / 2 + s.dislike + (over && s.way === 'run' ? LOW_OVER : 0) + (lip > 0.1 ? 0.6 + 0.5 * Math.min(2, lip) : 0) + (lands === GREEN && whatIsAt(a.g, mid.land[0] - ROOM * Math.sin(mid.line), mid.land[1] - ROOM * Math.cos(mid.line)) !== GREEN ? TOO_CLOSE : OFF_GREEN[lands]) + runUp(a.g, mid.land, mid.line, lands) + NEAR_IT * wayOff(a.flag, mid.rest);
  return { s, carry, line: mid.line, land: mid.land, rest: mid.rest, early: lands !== GREEN, cost };
}

/** A new club has to be this much better than the last one, or a step to one side would change it back and forth. */
const STICK = 0.08;
/** And another way of playing it is worth a mention if it is within this. */
const ALSO = 0.25;

const kindOf = (t: Pick<Tried, 's' | 'early'>, far: number): ShortKind =>
  t.s.sand ? 'sand' : t.s.way === 'soft' ? 'pitch' : far >= 14 && t.s.club.loft < (t.early ? 49 : 44) ? 'bump' : 'chip';

/** A flag can be this far off the green on the map, because either can be out. Any further and it is a spot on the way that they picked, which this knows nothing about. */
const OFF_IT = 8;

/** The place, and every shot worth thinking about there. */
function tryAll(course: Course, terrain: Terrain | null, hole: Hole, q: ShortQuestion): { a: Aim; ground: Between; tried: Tried[] } | null {
  if (q.competition) return null;
  let from = toNZTM(q.from);
  const flag = toNZTM(q.flag);
  let far = Math.hypot(flag[0] - from[0], flag[1] - from[1]);
  // A laser is right about how far, so it is the ball that must be somewhere else along the line.
  if (q.laserM != null && far > 1) {
    from = [flag[0] + ((from[0] - flag[0]) * q.laserM) / far, flag[1] + ((from[1] - flag[1]) * q.laserM) / far];
    far = q.laserM;
  }
  if (!isShort(far, q.lie, !!q.last)) return null;
  const g = greenside(course, terrain, hole, q.firmness);
  if (!nearGreen(g, ...flag, OFF_IT)) return null;
  const a: Aim = { g, onIt: whatIsAt(g, ...from) === GREEN, t: tableFor(q.strokes, q.handicap), from, flag, far, base: heightAt(g, ...from), line: Math.atan2(flag[0] - from[0], flag[1] - from[1]) };
  const ground = between(a);
  const tried: Tried[] = [];
  const step = Math.max(0.75, far / 24);
  for (const s of waysFor(q.clubs, q.lie, far)) {
    const e = errorsOf(s.way, s.club.loft, q.lie, q.handicap, q.lies);
    for (let carry = s.least; carry <= Math.min(s.most, far * 1.1); carry += step) {
      const got = price(a, s, carry, e, ground.sand || ground.wet);
      if (got) tried.push(got);
    }
  }
  return { a, ground, tried };
}

/** Null on the green, further out, in a competition, and when the bag has nothing to do it with. */
export function shortGame(course: Course, terrain: Terrain | null, hole: Hole, q: ShortQuestion): ShortAnswer | null {
  const all = tryAll(course, terrain, hole, q);
  if (!all) return null;
  const { a, ground, tried } = all;
  const { g, far, t } = a;
  const putter = q.clubs.find((c) => c.enabled && c.kind === 'putter');
  const roll = putter && canPutt(q.lie, ground) ? after(t, GREEN, far) - 1 + 0.04 + 0.06 * ground.toEdge : Infinity;
  if (!tried.length && roll === Infinity) return null;

  const cost = (t: Tried): number => t.cost - (q.last?.clubId === t.s.club.id && q.last.kind === kindOf(t, far) ? STICK : 0);
  const best = tried.length ? tried.reduce((x, y) => (cost(y) < cost(x) ? y : x)) : null;
  const aside = (t: Tried): number => (Math.abs(t.carry * Math.sin(t.line - a.line)) < 1 ? 0 : t.carry * Math.sin(t.line - a.line));
  const say = (t: Tried): ShortShot => ({
    kind: kindOf(t, far),
    clubId: t.s.club.id,
    clubName: t.s.club.name,
    land: fromNZTM(t.land),
    carryM: t.carry,
    runM: Math.hypot(t.rest.e - t.land[0], t.rest.n - t.land[1]),
    ontoM: g.outline && ground.toEdge > 0 ? onto(a, t) : null,
    sideM: aside(t),
    pastM: along(a, t.rest) - far,
    why: [reason(a, t, ground, q.lie, aside(t)), windy(a, t, q.wind)].filter(Boolean).join(' '),
  });
  const putt: ShortShot | null = putter && roll < Infinity ? { kind: 'putt', clubId: putter.id, clubName: putter.name, land: q.from, carryM: 0, runM: far, ontoM: null, sideM: 0, pastM: 0, why: 'If it’s short grass all the way, a putter goes wrong least.' } : null;
  const puttFirst = putt && roll - (q.last?.kind === 'putt' ? STICK : 0) < (best ? cost(best) : Infinity);
  const missing = [
    ...(g.noSlope === 'none' ? ['No laser heights here, so the green’s slope isn’t counted'] : g.noSlope === 'older' ? ['The laser survey is older than this green, so its slope isn’t counted'] : []),
    ...(g.outline ? [] : ['This green’s edge isn’t mapped, so check where it starts']),
    ...(q.laserM == null && (q.accuracyM ?? 0) > Math.max(ROUGH_FIX.m, ROUGH_FIX.share * far) ? ['Your position is only rough, so judge how far by eye'] : []),
  ];
  const green: ShortAnswer['green'] = g.outline ? [ground.toEdge, far + ground.behind] : null;
  if (putt && puttFirst) return { best: putt, other: best && say(best), green, missing };
  if (!best) return null;
  const rest = tried.filter((t) => kindOf(t, far) !== kindOf(best, far));
  const next = rest.length ? rest.reduce((x, y) => (y.cost < x.cost ? y : x)) : null;
  const other = putt && roll < (next?.cost ?? Infinity) && roll < best.cost + ALSO ? putt : next && next.cost < best.cost + ALSO ? say(next) : null;
  return { best: say(best), other, green, missing };
}

/** One go at it, for a practice round: where it comes down and where it stops. `next` gives numbers from 0 to 1. Null when there is nothing sensible to hit from here with these clubs. */
export function hitShort(course: Course, terrain: Terrain | null, hole: Hole, q: ShortQuestion, next: () => number): { land: LngLat; end: LngLat } | null {
  const all = tryAll(course, terrain, hole, q);
  if (!all?.tried.length) return null;
  const best = all.tried.reduce((x, y) => (y.cost < x.cost ? y : x));
  const e = errorsOf(best.s.way, best.s.club.loft, q.lie, q.handicap, q.lies);
  const luck = (): number => clamp(bell(next()), -2.6, 2.6);
  let carry = Math.max(1, best.carry + luck() * Math.hypot(e.long * best.carry, 0.35));
  const line = best.line + luck() * e.wide;
  let [runs, struck] = [Math.max(0.3, 1 + luck() * e.run), 1];
  if (next() < e.mis) [carry, runs, struck] = next() < 0.5 ? FAT(best.carry) : THIN(best.carry);
  // One that can't get up a bank stops in it.
  const got = hit(all.a, best.s, line, carry, runs, struck) ?? hit(all.a, best.s, line, 1, 0.3);
  return got && { land: fromNZTM(got.land), end: fromNZTM([got.rest.e, got.rest.n]) };
}

/** A position further out than this, and than this share of the shot, is no use for it. */
const ROUGH_FIX = { m: 6, share: 0.3 };
/** Metres a second along the line. Only a high ball that is up there a while is worth a word. */
const WINDY = 5.5;
function windy(a: Aim, t: Tried, wind: Wind | null | undefined): string | null {
  if (!wind || t.s.way !== 'soft' || t.carry < 20) return null;
  const { along } = windParts(wind.kmh, relativeWind(wind.fromDeg, (a.line * 180) / Math.PI));
  return along < -WINDY ? 'Into the wind, so hit it harder.' : along > WINDY ? 'Downwind, so hit it softer.' : null;
}

const along = (a: Aim, r: { e: number; n: number }): number => (r.e - a.from[0]) * Math.sin(a.line) + (r.n - a.from[1]) * Math.cos(a.line);

// ---- What is on the way ----

interface Between {
  /** Metres to the green along the line to the flag. 0 if the ball is on it already. */
  toEdge: number;
  /** Of green from there to the flag, or what there is of it. */
  room: number;
  /** Of green past the flag. */
  behind: number;
  sand: boolean;
  wet: boolean;
  /** The most of what isn't mown on the way. */
  rough: number;
  plain: number;
}
function between({ g, from, line, far }: Aim): Between {
  const b: Between = { toEdge: far, room: 0, behind: 0, sand: false, wet: false, rough: 0, plain: 0 };
  let there = false;
  for (let x = 0; x < far + 25; x += 0.5) {
    const on = whatIsAt(g, from[0] + Math.sin(line) * x, from[1] + Math.cos(line) * x);
    if (x > far) {
      if (on !== GREEN) break;
      b.behind += 0.5;
    } else if (on === GREEN) {
      if (!there) [there, b.toEdge] = [true, x];
      b.room += 0.5;
    } else if (!there && x > 0.5) {
      b.sand ||= on === SAND;
      b.wet ||= on === WET;
      if (on === ROUGH) b.rough += 0.5;
      if (on === PLAIN) b.plain += 0.5;
    }
  }
  return b;
}
/** Off the collar or a mown bank, a putter is the surest club there is. Further back, or in anything longer, it isn't. */
const canPutt = (lie: Lie, b: Between): boolean => (lie === 'fairway' || lie === 'bare') && b.toEdge <= 5 && !b.sand && !b.wet && b.rough <= 1 && b.plain <= 1;

/** Metres past where the green starts, the way this ball goes. */
function onto({ g, from }: Aim, t: Tried): number {
  const at = (x: number): On => whatIsAt(g, from[0] + Math.sin(t.line) * x, from[1] + Math.cos(t.line) * x);
  if (at(t.carry) === GREEN) {
    let x = t.carry;
    while (x > 0 && at(x) === GREEN) x -= 0.5;
    return t.carry - x;
  }
  for (let x = t.carry; x < t.carry + 40; x += 0.5) if (at(x) === GREEN) return t.carry - x;
  return 0;
}

/** The average rise over what it rolls across, as a share. */
function runsUp({ g }: Aim, t: Tried): number {
  const d = Math.hypot(t.rest.e - t.land[0], t.rest.n - t.land[1]);
  const up = heightAt(g, t.rest.e, t.rest.n) - heightAt(g, ...t.land);
  return d > 2 && !Number.isNaN(up) ? up / d : 0;
}

const ONTO_IT = 'Just onto the green, then let it run.';
const SOFTER = 'Higher and softer, with less run.';
const GOES_WITHOUT_SAYING = new Set([ONTO_IT, SOFTER]);
/** Why, in one or two short sentences with no figures in them. */
function reason(a: Aim, t: Tried, b: Between, lie: Lie, side: number): string {
  const slope = a.onIt ? 0 : runsUp(a, t);
  const tilt = slope <= -0.025 ? 'Downhill from there' : slope >= 0.025 ? 'Uphill from there' : null;
  const past = along(a, t.rest) - a.far;
  const run = Math.hypot(t.rest.e - t.land[0], t.rest.n - t.land[1]);
  const kind = kindOf(t, a.far);
  const out: string[] = [];
  if (kind === 'sand') out.push(t.s.way === 'soft' ? 'A long way for a bunker shot, so hit the ball first and not the sand.' : 'Hit the sand just behind the ball.');
  else if (lie === 'trees') out.push('Keep it low, under the branches.');
  else if (b.wet) out.push('Water on the way, so carry it.');
  else if (b.sand) out.push('Sand on the way, so carry it.');
  else if (past > 4 && b.room >= 9 && t.carry > a.far - 3) out.push('Long is better than short here.');
  else if (past > (b.room < 6 ? 2.5 : 4)) out.push(b.room < 9 ? 'Little green before the flag, so it won’t stop beside it.' : 'It won’t stop beside the flag from here.');
  else if (kind === 'pitch' && t.early) out.push(b.room < 9 ? 'Little green before the flag, so land it short and let it run on.' : 'Land it short, and let it run on.');
  else if (kind === 'pitch' && t.carry < 1.25 * run) out.push('Carry the edge of the green, then let it run.');
  else if (kind === 'pitch') out.push(b.room < 9 ? 'Little green before the flag, so it has to stop.' : b.rough > 3 ? 'Too much rough on the way to run it.' : a.far > 25 ? 'Too far to run it.' : SOFTER);
  else if (t.early) out.push(a.far < 14 ? 'Just short of the green, then let it run on.' : 'Land it short, and let it run up.');
  else if (kind === 'bump') out.push('Plenty of green, so keep it low and let it run.');
  else out.push(lie === 'heavyRough' || lie === 'lightRough' ? 'Over the long grass, then let it run.' : ONTO_IT);
  // What the slope does is worth more than these, and there is only room for so much.
  if ((side || tilt) && GOES_WITHOUT_SAYING.has(out[0]!)) out.pop();
  if (side) out.push(`The ground falls to the ${side < 0 ? 'right' : 'left'}, so land it ${side < 0 ? 'left' : 'right'} of the flag.`);
  else if (tilt) out.push(slope > 0 ? `${tilt}, which slows it.` : `${tilt}, so it runs on.`);
  return out.join(' ');
}
