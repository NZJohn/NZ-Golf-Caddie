/**
 * The smart caddie: every club and swing, aimed several ways, hit a few hundred times each with the player's own scatter,
 * and judged by how many strokes it is likely to take from wherever the ball finishes.
 *
 * In a competition none of this runs. `adviseShot` returns the distance alone before any of it is asked.
 */
import type { Bag } from '../bag/model.ts';
import { roll, runOut } from '../flight/roll.ts';
import { simulate, type Air, type Flight, type Ground, type Launch } from '../flight/physics.ts';
import { bearing, dist, localFrame, nearestOnLine, type LngLat, type XY } from '../geo/geo.ts';
import type { Option, TunedBag } from './calculator.ts';
import { airFor, flyAimed } from './calculator.ts';
import type { TunedSwing } from './calibrate.ts';
import { canHit, effectOf } from './lies.ts';
import { cellAt, groundAlong, heightAt, ON, SURFACES, TREE_M, type Scene, type Surface } from './scene.ts';
import { fromHere, type ShotQuestion } from './shot.ts';
import { curveAt, ovalOf, patternOf, scatter, spaced, type Pattern } from './spread.ts';
import { PLACE_OF, strokesAt, strokesFor, usualStrokes, type Strokes } from './strokes.ts';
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
  /** What was advised a moment ago from nearly the same spot. It stays unless something else is clearly better, so walking a metre doesn't flip it. */
  was?: { clubId: string; size: string } | null;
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
  /** Middle of where these shots finish, and the ellipse about two in three finish inside: from its middle to its edge, along `bearing` and across it. */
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
const SHOTS = 400;
/** Lines tried each side, and how far apart, as a share of the usual miss to the side. */
const LINES = 6;
const APART = 0.45;
/** Strokes it costs to aim away from the middle, so that it isn't done for next to nothing. */
const FUSSY = 0.004;
/** Something has to be this many strokes better to change what was advised a moment ago. */
const STEADY = 0.03;
const RAD = Math.PI / 180;

/** Runs in the worker. Null when the scene can't support an answer, and then the plain advice stands. */
export function chooseShot(q: CaddieQuestion, scene: Scene, bag: Bag, tuned: TunedBag): CaddieAnswer | null {
  const r = range(q, scene, bag, tuned);
  if (!r) return null;
  const { swings, flagM, reachM } = r;
  if (Math.min(...swings.map((x) => x.usual)) > flagM + CLOSER) return null; // that is the short game

  // A first look at each club on every line, and then a proper one at the likeliest.
  const look = (xs: SwingHere[], lines: (x: SwingHere) => Line[], shots: number) =>
    xs.flatMap((x) => {
      let best: Tried | null = null;
      for (const line of lines(x)) {
        const got = r.hit(x, line, shots);
        if (got && (!best || got.score < best.score)) best = got;
      }
      return best ? [best] : [];
    });
  const suits = (x: SwingHere) => (reachM < flagM - NEAR ? x.usual > 0.55 * reachM || Math.abs(flagM - x.usual - (q.favouriteM ?? 0)) < 15 : x.usual > 0.5 * flagM && x.usual < 1.35 * flagM);
  const likely = swings.filter(suits);
  let tried = look(likely.length ? likely : swings, r.lines, FIRST);
  const best1 = tried.reduce<Tried | null>((a, b) => (a && a.score <= b.score ? a : b), null);
  if (!best1 || best1.counts[ON.trees]! > STUCK * best1.n) {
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
  const value = (x: Tried) => x.score - (isWas(x) ? STEADY : 0);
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
    confidence: sureness(q, scene, best, others[0] ?? null),
    why: r.why(best, [...looked.values()]),
    missing: missing(q, scene),
  };
}

/** Within this of the shortest swing, metres past the flag, it is still a full shot. */
const CLOSER = 8;
/** And within this of the longest, the flag is still in reach. */
const NEAR = 10;
/** Share of shots into trees that has it looking for another way out. */
const STUCK = 0.3;

/** Low, medium or high. How far ahead of the next club it is counts, and so does everything that isn't known. */
function sureness(q: CaddieQuestion, scene: Scene, best: Tried, next: Tried | null): CaddieAnswer['confidence'] {
  const { setup: s } = q;
  const poor = s.laserM === null ? (s.accuracyM ?? 0) : 0;
  const doubts =
    +(next !== null && next.score - best.score < 0.04) +
    +(poor > 12) + +(poor > 25) +
    +(!scene.ground) + +!s.wind + +best.swing.t.carryIsEstimate + +!scene.known.greenOutline +
    +(best.counts[ON.trees]! > 0.25 * best.n);
  return doubts > 1 ? 'low' : doubts ? 'medium' : 'high';
}

interface SwingHere {
  club: TunedBag[number]['club'];
  t: TunedSwing;
  pattern: Pattern;
  shots: Float32Array;
  /** What it does on the level on a still day. */
  usual: number;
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
  /** Along and right of the line, where each one finished. */
  ends: Float32Array;
}
interface Flown {
  flight: Flight;
  startDeg: number;
  carry: number;
  heightM: number;
  tan: number;
  /** Metres longer or shorter it goes here for each metre the swing is on a still, level day. */
  each: number;
  /** How far the wind leaves one hit half as far off the line. A softer shot isn't blown as far as the aim allows for. */
  bend: number;
  /** Share of the way, metres to the side and metres up, a few times a second. */
  path: Float32Array;
}

/** Everything about the place a shot is played from that doesn't change from club to club. */
export function range(q: CaddieQuestion, scene: Scene, bag: Bag, tuned: TunedBag) {
  const { setup: s } = q;
  if (s.competition || s.lie === 'green') return null;
  const effect = effectOf(s.lie, s.effect && { [s.lie]: s.effect });
  const usable = fromHere(tuned.filter(({ club }) => canHit(club, s.lie)), effect, bag);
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
  const here = strokesAt(table, PLACE_OF[s.lie], flagM);
  const accuracyM = s.laserM === null ? (s.accuracyM ?? null) : null;
  const weight = TROUBLE[q.strategy];
  const { surface, columns, canopy, ground: land } = scene;
  const base = heightAt(scene, ...ball);
  const { along } = nearestOnLine(ball, scene.line);

  const swings: SwingHere[] = usable.map(({ club, t }) => {
    const carryM = t.carry * (t.lie ?? 1);
    const pattern = patternOf({ club, size: t.size, carryM, handicap: bag.handicap, lieSpread: effect.spread, accuracyM });
    return { club, t, pattern, shots: scatter(pattern, SHOTS), usual: carryM + t.roll };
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

  const flights = new Map<string, Flown | null>();
  function fly(x: SwingHere, deg: number): Flown | null {
    const key = `${x.t.clubId} ${x.t.size} ${deg}`;
    let got = flights.get(key);
    if (got !== undefined) return got;
    const { flight, startDeg } = flyAimed(x.t.launch, air(deg), { ground: groundAlong(scene, ball, deg), pathStep: 0.12 });
    const l = flight.landing;
    if (!l) got = null;
    else {
      const path: number[] = [];
      const p = flight.path;
      // Close in, where a tree matters most, the ball covers a lot of ground between points.
      for (let i = 0; i < p.length; i += i < 30 ? 3 : 6) {
        const share = p[i]! / l.carry;
        path.push(share, p[i + 1]! - l.side * share + curveAt(x.club.shape, l.carry, share), p[i + 2]!);
      }
      // A softer swing, to see how much a poor strike costs in this wind and down this hill.
      const slow = softer(x.t);
      const soft = l.hitWhileRising || !slow ? null : simulate({ ...slow.launch, startDeg }, air(deg), { targetHeight: l.height, targetDistance: l.carry }).landing;
      const share = soft && soft.carry / l.carry;
      const good = soft && slow && share! > 0.6 && share! < 0.98;
      got = {
        flight, startDeg, carry: l.carry, heightM: l.height, tan: Math.tan(Math.max(12, l.landingDeg) * RAD), path: Float32Array.from(path),
        each: good ? (l.carry - soft.carry) / slow.lost : l.carry / x.pattern.carryM,
        bend: good ? (soft.side - l.side * share!) / (4 * share! * (1 - share!)) : 0,
      };
    }
    flights.set(key, got);
    return got;
  }

  /** The middle of the hole at a distance from the ball, or the flag for a shot that gets that far. */
  function wayFor(x: SwingHere): number {
    if (q.picked) return targetDeg;
    if (x.usual > flagM - 15) return flagDeg;
    let walked = 0;
    for (let i = 1; i < scene.line.length; i++) {
      const [a, b] = [scene.line[i - 1]!, scene.line[i]!];
      const long = dist(a, b);
      walked += long;
      if (walked < along || dist(ball, b) < x.usual) continue;
      const from = Math.max(0, 1 - (walked - along) / long);
      for (let k = from; k <= 1; k += 2 / long) {
        const p: XY = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        if (dist(ball, p) >= x.usual) return bearing(ball, p);
      }
      return bearing(ball, b);
    }
    return flagDeg;
  }
  function lines(x: SwingHere): Line[] {
    const middle = wayFor(x);
    const step = Math.atan((APART * x.pattern.sideM) / Math.max(20, x.usual)) / RAD;
    const out: Line[] = [];
    for (let k = -LINES; k <= LINES; k++) out.push({ deg: middle + k * step, off: k, flownDeg: middle + Math.round((k * step) / 8) * 8 });
    return out;
  }

  /** All round, for getting out of trees. */
  function anyWay(x: SwingHere): Line[] {
    const middle = wayFor(x);
    return Array.from({ length: 21 }, (_, i) => (i - 10) * 8).map((turn) => ({ deg: middle + turn, off: turn / 8, flownDeg: middle + turn }));
  }

  /** What is on the ground there, and how high the trees are. */
  const kindAt = (x: number, y: number): number => {
    const i = cellAt(scene, x, y);
    return i < 0 ? ON.rough : surface[i]!;
  };
  const treeAt = (i: number): number => (canopy ? canopy[i]! : surface[i] === ON.trees ? MAPPED_TREE : 0);

  /** Trees between a place and the flag, as strokes. Worked out once for each patch of ground. */
  const views = new Map<number, number>();
  function view(x: number, y: number, d: number): number {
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
        const tree = treeAt(i);
        if (tree >= TREE_M && tree + (land ? land[i]! - low : 0) > Math.min(m * 0.33, 22, (d - m) * 0.9)) hidden++;
      }
      v = Math.min(0.5, hidden * 0.12);
      views.set(key, v);
    }
    return v;
  }

  /** Strokes from where a ball finishes, and how much of that is down to trouble and not to distance. */
  function after(x: number, y: number, kind: number, ux: number, uy: number, back: number): [strokes: number, trouble: number] {
    const d = Math.hypot(flag[0] - x, flag[1] - y);
    const grass = strokesAt(table, 'rough', d);
    if (kind === ON.green) return [strokesAt(table, 'green', d), 0];
    if (kind === ON.fairway || kind === ON.tee) return [strokesAt(table, 'fairway', d) + view(x, y, d), 0];
    if (kind === ON.rough || kind === ON.path) {
      if (!scene.known.greenOutline && dist([x, y], scene.green) < 10) return [strokesAt(table, 'green', d), 0];
      if (scene.known.fairways) return [grass + view(x, y, d), 0];
      // The map doesn't say where the fairway is, and near the middle of the hole is the likeliest place for one.
      const off = nearestOnLine([x, y], scene.line).distance;
      const share = Math.max(0.2, Math.min(1, (off - 12) / 23));
      return [grass * share + strokesAt(table, 'fairway', d) * (1 - share) + view(x, y, d), 0];
    }
    let v: number;
    if (kind === ON.bunker) v = strokesAt(table, 'sand', d);
    else if (kind === ON.water) {
      // One penalty stroke, and back to where it last crossed the edge.
      let m = 0;
      do m += 2;
      while (m < back && kindAt(x - ux * m, y - uy * m) === ON.water);
      v = 1 + strokesAt(table, 'rough', Math.hypot(flag[0] - x + ux * m, flag[1] - y + uy * m));
    } else if (kind === ON.out) v = 1 + here;
    else {
      let deep = 0;
      if (kind === ON.trees) for (const [dx, dy] of ROUND) if (kindAt(x + dx, y + dy) === ON.trees) deep++;
      const lost = 0.04 + 0.05 * deep;
      v = (1 - lost) * strokesAt(table, 'recovery', d) + lost * (1 + here);
    }
    return [v, Math.max(0, v - grass)];
  }

  function hit(x: SwingHere, line: Line, n: number): Tried | null {
    const flown = fly(x, line.flownDeg);
    if (!flown) return null;
    const [ux, uy] = [Math.sin(line.deg * RAD), Math.cos(line.deg * RAD)];
    const ground: Ground = groundAlong(scene, ball, line.deg);
    const { t, pattern, shots } = x;
    const { carry, heightM, tan, path, each, bend } = flown;
    const { landingDeg, hitWhileRising } = flown.flight.landing!;
    const counts = new Float64Array(SURFACES.length);
    const ends = new Float32Array(2 * n);
    const trouble: Tried['trouble'] = new Map();
    let [strokes, extra, finish] = [0, 0, 0];
    const run = (px: number, py: number): number => {
      if (hitWhileRising) return 0;
      const slope = (ground(px + 2, py) - ground(px - 2, py)) / 4;
      const usual = roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg, firmness: s.firmness, slope });
      const kind = (m: number) => kindAt(ball[0] + ux * m + uy * py, ball[1] + uy * m - ux * py);
      return runOut(
        ground, px, py, usual,
        (m) => { const k = kind(m); return k === ON.bunker || (scene.known.fairways && (k === ON.rough || k === ON.path)); },
        (m) => { const k = kind(m); return k === ON.water || k === ON.trees || k === ON.building; },
      );
    };
    const treesHere = canopy !== null || scene.known.trees === 'map';
    for (let i = 0; i < n; i++) {
      let px = Math.max(3, carry + shots[2 * i]! * each);
      const share = px / carry;
      const py = (shots[2 * i + 1]! / pattern.carryM) * px + 4 * bend * share * (1 - share);
      for (let k = 0; k < 2; k++) {
        const up = ground(px, py) - heightM;
        px = Math.max(3, px - Math.max(-25, Math.min(25, up / tan)) * (k ? 0.5 : 1));
      }
      let caught = false;
      if (treesHere) {
        const luck = spaced(i, 11);
        let through = 1;
        for (let k = 3; k < path.length; k += 3) {
          const m = path[k]! * px;
          if (m < CLEAR_OF_BALL) continue;
          const side = path[k]! * py + path[k + 1]! * share;
          const c = cellAt(scene, ball[0] + ux * m + uy * side, ball[1] + uy * m - ux * side);
          if (c < 0) continue;
          const tree = treeAt(c);
          if (tree < TREE_M) continue;
          if (path[k + 2]! * share > tree + (land ? land[c]! - base : 0)) continue;
          through *= Math.exp((-(path[k]! - path[k - 3]!) * px) / LEAFY);
          if (through < luck) {
            // It drops out of the tree, a little further on.
            px = Math.min(px, m + 3);
            caught = true;
            break;
          }
        }
      }
      const end = caught ? px : px + run(px, py);
      const [wx, wy] = [ball[0] + ux * end + uy * py, ball[1] + uy * end - ux * py];
      const kind = caught ? ON.trees : kindAt(wx, wy);
      const [v, bad] = after(wx, wy, kind, ux, uy, end);
      counts[kind]!++;
      strokes += v;
      extra += bad;
      finish += end;
      ends[2 * i] = end;
      ends[2 * i + 1] = py;
      if (bad > 0) {
        const had = trouble.get(kind) ?? { cost: 0, along: 0, right: 0, n: 0 };
        trouble.set(kind, { cost: had.cost + bad / n, along: had.along + end, right: had.right + py, n: had.n + 1 });
      }
    }
    const mean = 1 + strokes / n;
    const middle = carry + run(carry, 0);
    let score = mean + ((weight - 1) * extra) / n + FUSSY * Math.abs(line.off);
    if (q.picked) score += 0.02 * Math.abs(middle - targetM);
    else if (q.favouriteM !== null && reachM < flagM - 15) {
      const left = Math.hypot(flag[0] - ball[0] - ux * middle, flag[1] - ball[1] - uy * middle);
      score -= LIKED * Math.exp(-(((left - q.favouriteM) / 12) ** 2));
    }
    return { swing: x, line, flown, n, finish: middle, score, strokes: mean, counts, trouble, ends };
  }
  const reachM = Math.max(...swings.map((x) => x.usual));

  /** The same swing with every shot, on its line and the ones either side of it. */
  function closer(x: Tried): Tried {
    const step = Math.atan((APART * x.swing.pattern.sideM) / Math.max(20, x.swing.usual)) / RAD;
    const near = [-1, -0.5, 0, 0.5, 1].flatMap((k) => hit(x.swing, { ...x.line, deg: x.line.deg + k * step, off: x.line.off + k }, SHOTS) ?? []);
    return near.reduce((a, b) => (b.score < a.score ? b : a), near[2]!);
  }

  function choice(x: Tried): Choice {
    const { flight, startDeg, carry } = x.flown;
    const deg = x.line.deg + startDeg;
    const [ux, uy] = [Math.sin(x.line.deg * RAD), Math.cos(x.line.deg * RAD)];
    const oval = ovalOf(x.ends);
    const far = x.finish > flagM - 15 ? flagM : x.finish;
    const path: [number, number][] = [];
    for (let i = 0; i < flight.path.length; i += 3) path.push([flight.path[i]!, flight.path[i + 2]!]);
    return {
      option: {
        clubId: x.swing.club.id,
        name: x.swing.club.name,
        size: x.swing.t.size,
        carry,
        finish: x.finish,
        past: x.finish - targetM,
        drift: -targetM * Math.tan(startDeg * RAD) || 0,
        apex: flight.apex,
        landingDeg: flight.landing!.landingDeg,
        estimate: x.swing.t.carryIsEstimate,
        path,
      },
      aimDeg: ((deg - targetDeg + 540) % 360) - 180,
      aim: f.toLngLat([ball[0] + far * Math.sin(deg * RAD), ball[1] + far * Math.cos(deg * RAD)]),
      lands: { at: f.toLngLat([ball[0] + ux * oval.along + uy * oval.right, ball[1] + uy * oval.along - ux * oval.right]), alongM: oval.alongM, acrossM: oval.acrossM, bearing: (x.line.deg + 360) % 360 },
      chances: Object.fromEntries(SURFACES.map((k, i) => [k, x.counts[i]! / x.n])) as Chances,
      strokes: x.strokes,
      trees: { verdict: 'clear', at: null },
      layUp: reachM > flagM - 10 && x.finish < flagM - 30,
      risk: riskOf(x),
    };
  }

  const forFlag = (x: Tried) => x.finish > flagM - 15;
  /** What costs the most when it goes wrong, and which way that is. Null when it hardly ever does. */
  function worst(x: Tried): { kind: Surface; way: 'left' | 'right' | 'short' | 'long' } | null {
    const [kind, t] = [...x.trouble].filter(([, t]) => t.n > 0.05 * x.n).sort((a, b) => b[1].cost - a[1].cost)[0] ?? [];
    if (kind === undefined || !t || t.cost < 0.03) return null;
    const [along, right] = [t.along / t.n - (forFlag(x) ? flagM : x.finish), t.right / t.n];
    return { kind: SURFACES[kind]!, way: Math.abs(right) > Math.abs(along) * 0.7 ? (right > 0 ? 'right' : 'left') : along > 0 ? 'long' : 'short' };
  }
  function riskOf(x: Tried): string | null {
    const w = worst(x);
    return w && `${upper(troubleWords(w.kind, w.way, forFlag(x), scene.known.outOfBounds))} in play`;
  }
  /** One reason, with no numbers in it: the screen has those. */
  function why(best: Tried, looked: Tried[]): string {
    const inReach = reachM > flagM - NEAR;
    // The club that would be picked by distance alone.
    const usual = looked.filter((x) => x.swing.t.size === 'full').reduce<Tried | null>((a, b) => (!a || (inReach ? Math.abs(b.finish - flagM) < Math.abs(a.finish - flagM) : b.finish > a.finish) ? b : a), null);
    if (usual && usual.swing.club !== best.swing.club) {
      const w = worst(usual);
      const same = w && worst(best)?.kind === w.kind && (best.trouble.get(ON[w.kind])?.cost ?? 0) > 0.7 * usual.trouble.get(ON[w.kind])!.cost;
      if (w && !same) return `${usual.swing.club.name} brings ${troubleWords(w.kind, w.way, forFlag(usual), scene.known.outOfBounds)} into play`;
      if (best.finish < flagM - 30 && inReach) return 'Laying up leaves an easier shot than going for it';
      if (!inReach) return best.counts[ON.fairway]! > usual.counts[ON.fairway]! * 1.1 ? `Finds the fairway more often than ${usual.swing.club.name}` : 'Leaves a better next shot';
      return best.finish > usual.finish ? 'A bit more club, because poor strikes come up short' : 'Short of the flag is better than past it here';
    }
    if (Math.abs(best.line.off) >= 1.5) {
      const w = worst(hit(best.swing, { ...best.line, deg: wayFor(best.swing), off: 0, flownDeg: wayFor(best.swing) }, FIRST * 2) ?? best);
      if (w && w.way !== 'short' && w.way !== 'long') return `Aimed away from ${troubleWords(w.kind, w.way, forFlag(best), scene.known.outOfBounds)}`;
    }
    return inReach ? (scene.known.greenOutline ? 'Best chance of the green' : 'Finishes nearest the flag') : 'Gets you furthest up the hole';
  }
  return { swings, lines, anyWay, hit, closer, choice, why, after, air, ball, flagM, reachM };
}

/** Estimates. A tree with no height, how much leaf stops a ball two times in three, and how near the ball trees are left to the player's eye. */
export const MAPPED_TREE = 10;
export const LEAFY = 5;
export const CLEAR_OF_BALL = 6;
/** Six metres each way: with trees on every side a ball is often lost. */
const ROUND: XY[] = [[6, 0], [-6, 0], [0, 6], [0, -6]];
/** What leaving a favourite distance is worth, in strokes. */
const LIKED = 0.12;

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

let kept: { of: StrokesTable | null; handicap: number | null; table: Strokes } | null = null;
function tableFor(of: StrokesTable | null, handicap: number | null): Strokes {
  if (kept?.of !== of || kept.handicap !== handicap) kept = { of, handicap, table: strokesFor(of ?? usualStrokes(handicap)) };
  return kept.table;
}

const upper = (w: string): string => w[0]!.toUpperCase() + w.slice(1);
/** "the front bunker", "water on the left". What is short or long is only called front or back of a green. */
function troubleWords(kind: Surface, way: 'left' | 'right' | 'short' | 'long', atGreen: boolean, marked: boolean): string {
  if (kind === 'bunker' && atGreen) return `${{ left: 'left', right: 'right', short: 'front', long: 'back' }[way]} bunker`;
  const what = { bunker: 'bunker', water: 'water', trees: 'trees', out: marked ? 'out of bounds' : 'the edge of the course', building: 'buildings' }[kind as 'bunker'];
  return `${what} ${way === 'short' ? 'in front' : way === 'long' ? (atGreen ? 'behind the green' : 'further on') : `on the ${way}`}`;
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
