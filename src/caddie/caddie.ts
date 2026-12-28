/**
 * The smart caddie: every club and swing, aimed several ways, hit a few hundred times each with the player's own scatter,
 * and judged by how many strokes it is likely to take from wherever the ball finishes.
 *
 * In a competition none of this runs. `adviseShot` returns the distance alone before any of it is asked.
 */
import type { Bag } from '../bag/model.ts';
import { roll, runOut } from '../flight/roll.ts';
import type { Air, Flight, Ground } from '../flight/physics.ts';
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
  const { swings } = r;
  const nearest = Math.min(...swings.map((x) => x.usual));
  if (nearest > r.flagM + 8) return null; // closer than any swing in the bag: that is the short game

  // A first look at every club on every line, then a proper one at the best line for each.
  const tried = swings.flatMap((x) => {
    let best: Tried | null = null;
    for (const line of r.lines(x)) {
      const got = r.hit(x, line, FIRST);
      if (got && (!best || got.score < best.score)) best = got;
    }
    return best ? [best] : [];
  });
  if (!tried.length) return null;
  const first = [...tried].sort((a, b) => a.score - b.score);
  const full = tried.filter((x) => x.swing.t.size === 'full').sort((a, b) => a.finish - b.finish);
  const top = first[0]!;
  const beside = [full.find((x) => x.finish > top.finish && x.swing.club !== top.swing.club), full.findLast((x) => x.finish < top.finish && x.swing.club !== top.swing.club)];
  const was = q.was && tried.find((x) => x.swing.club.id === q.was!.clubId && x.swing.t.size === q.was!.size);
  const closer = [...new Set([...first.slice(0, 5), ...beside, was])].flatMap((x) => (x ? [r.closer(x)] : []));
  const isWas = (x: Tried) => x.swing.club.id === q.was?.clubId && x.swing.t.size === q.was.size;
  const value = (x: Tried) => x.score - (isWas(x) ? STEADY : 0);
  const best = closer.reduce((a, b) => (value(b) < value(a) ? b : a));
  const rest = closer.filter((x) => x.swing.club !== best.swing.club).sort((a, b) => a.score - b.score);
  const seen = new Set<string>();
  const others = rest.filter((x) => !seen.has(x.swing.club.id) && seen.add(x.swing.club.id));
  return {
    best: r.choice(best),
    others: others.slice(0, 5).map(r.choice),
    confidence: 'medium',
    why: '',
    missing: missing(scene),
  };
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
  /** Share of the way, metres to the side and metres up, a few times a second. */
  path: Float32Array;
}

/** Everything about the place a shot is played from that doesn't change from club to club. */
function range(q: CaddieQuestion, scene: Scene, bag: Bag, tuned: TunedBag) {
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
      const p = flight.path;
      const path = new Float32Array(Math.ceil(p.length / 6) * 3);
      for (let i = 0, k = 0; i < p.length; i += 6, k += 3) {
        const share = p[i]! / l.carry;
        path[k] = share;
        path[k + 1] = p[i + 1]! - l.side * share + curveAt(x.club.shape, l.carry, share);
        path[k + 2] = p[i + 2]!;
      }
      got = { flight, startDeg, carry: l.carry, heightM: l.height, tan: Math.tan(Math.max(12, l.landingDeg) * RAD), path };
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
    const { carry, heightM, tan, path } = flown;
    const scale = carry / pattern.carryM;
    const { landingDeg, hitWhileRising } = flown.flight.landing!;
    const drift = carry * Math.tan(-flown.startDeg * RAD);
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
      let px = Math.max(3, carry + shots[2 * i]! * scale);
      const share = px / carry;
      const py = (shots[2 * i + 1]! / pattern.carryM) * px + drift * (Math.pow(share, 1.7) - share);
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
      risk: null,
    };
  }
  return { swings, lines, hit, closer, choice, flagM, reachM };
}

/** Estimates. A tree with no height, how much leaf stops a ball two times in three, and how near the ball trees are left to the player's eye. */
const MAPPED_TREE = 10;
const LEAFY = 5;
const CLEAR_OF_BALL = 6;
/** Six metres each way: with trees on every side a ball is often lost. */
const ROUND: XY[] = [[6, 0], [-6, 0], [0, 6], [0, -6]];
/** What leaving a favourite distance is worth, in strokes. */
const LIKED = 0.12;

let kept: { of: StrokesTable | null; handicap: number | null; table: Strokes } | null = null;
function tableFor(of: StrokesTable | null, handicap: number | null): Strokes {
  if (kept?.of !== of || kept.handicap !== handicap) kept = { of, handicap, table: strokesFor(of ?? usualStrokes(handicap)) };
  return kept.table;
}

function missing({ known }: Scene): string[] {
  const out: string[] = [];
  if (!known.greenOutline) out.push('Edge of the green not mapped');
  if (!known.fairways) out.push('Fairway not mapped');
  if (!known.bunkers) out.push('Bunkers not mapped');
  if (!known.water) out.push('Water not mapped');
  if (known.trees === 'none') out.push('Trees not mapped');
  return out;
}
