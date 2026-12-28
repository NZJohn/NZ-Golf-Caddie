/**
 * Looks ahead: what every place on a hole is worth, with the shots after it planned.
 *
 * It is worked out backwards. The places by the green come first, off the strokes table, and then each one further back, from
 * the best shot there is to one already done. So a place short of water that can't be carried from there costs more than the
 * same distance on an open hole, and one at a distance the player has a club for costs less.
 */
import type { Bag, Club } from '../bag/model.ts';
import { simulate, type Air } from '../flight/physics.ts';
import { roll, type Firmness } from '../flight/roll.ts';
import { dist, localFrame, type XY } from '../geo/geo.ts';
import type { Lie } from '../round/types.ts';
import type { CaddieQuestion, Strategy } from './caddie.ts';
import { airFor, type TunedBag } from './calculator.ts';
import { fromLie, type TunedSwing } from './calibrate.ts';
import { canHit, effectOf } from './lies.ts';
import { cellAt, heightAt, ON, SURFACES, type Scene, type Surface } from './scene.ts';
import { patternOf, scatter } from './spread.ts';
import { strokesFor, usualStrokes, type Place } from './strokes.ts';

/** Nearer the flag than this, what is left is read off the strokes table and not planned. */
export const NEAR = 40;
/** Between the spots that are worked out, along the hole and across it. */
const ALONG = 10;
const ACROSS = [-24, -12, 0, 12, 24];
const ASIDE = 12;
/** Trees and banks this near a planned spot are ignored: nobody knows to the metre where the ball will be. */
const CLEAR = 15;
/** Nobody builds a tee behind a tree. One this near is beside the way out, wherever the map has the markers. */
const CLEAR_OF_TEE = 45;
const TREE_M = 2.5;
/** A part swing has to be this much better, in strokes, to beat a full one. They are harder to judge. */
const PART_COST = 0.04;
/** Strokes for each metre aimed off the middle, so that nothing is aimed away for no reason. */
const ASIDE_COST = 0.001;
/** The most a favourite distance is worth, in strokes. It is the player's word that they hit that one better than the rest. */
const FAVOURITE = 0.15;
const FAVOURITE_WITHIN = 14;
/** Metres square that count as one place along the hole. */
const PATCH = 4;
const FEW = 32;
export const MANY = 180;

// ---- One swing in the air ----

export interface Arc {
  club: Club;
  t: TunedSwing;
  /** Where it finishes on level ground. */
  level: number;
  /** Long and right of the middle, long and right, and so on. The first few of them are a fair sample too. */
  misses: Float32Array;
  /** Metres out and up, along the way it goes. Down past level, for a target below the ball. */
  xs: number[];
  zs: number[];
}
const DEEP = 70;
function arcOf(club: Club, t: TunedSwing, air: Air, firmness: Firmness, lieSpread: number, bag: Bag): Arc | null {
  const { path } = simulate(t.launch, air, { targetHeight: -DEEP, pathStep: 0.1 });
  const xs: number[] = [];
  const zs: number[] = [];
  let carry = 0;
  for (let i = 0; i < path.length; i += 3) {
    xs.push(Math.hypot(path[i]!, path[i + 1]!));
    zs.push(path[i + 2]!);
    const n = xs.length;
    if (!carry && n > 1 && zs[n - 1]! < 0) carry = xs[n - 2]! + ((xs[n - 1]! - xs[n - 2]!) * zs[n - 2]!) / (zs[n - 2]! - zs[n - 1]!);
  }
  if (!carry) return null;
  const level = carry + roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg: t.landingDeg, firmness, slope: 0 });
  const pattern = patternOf({ club, size: t.size, carryM: t.carry * (t.lie ?? 1), handicap: bag.handicap, lieSpread, accuracyM: null });
  return { club, t, level, misses: scatter(pattern, MANY), xs, zs };
}

// ---- The plan ----

const TABLE: Record<Surface, Place> = { rough: 'rough', fairway: 'fairway', green: 'green', tee: 'fairway', bunker: 'sand', water: 'rough', trees: 'recovery', out: 'rough', path: 'rough', building: 'rough' };
/** How much more, or less, a penalty stroke counts when choosing. It never changes the strokes that are shown. */
const PENALTY_WEIGHT: Record<Strategy, number> = { safe: 1.6, normal: 1, aggressive: 0.6 };

/** Where shots finish, by what is there and which side of the hole. */
export type Tally = Map<string, number>;
export interface Tried {
  arc: Arc;
  /** The way it goes. */
  ux: number;
  uy: number;
  /** Metres to the right of the usual way it is aimed. */
  aside: number;
  /** Where the middle one finishes. */
  end: XY;
  strokes: number;
  /** With penalties weighed the way the player wants. This is what is compared. */
  cost: number;
  blocked: boolean;
}

/** A hole, and what every place on it is worth. Made once for a hole, a bag and the weather, whatever the shot. */
export interface Ahead {
  flag: XY;
  /** Every swing the player would hit from that lie. */
  swingsFor: (lie: Lie) => TunedBag;
  /** Along the hole and to the right of it. */
  placeOn: (x: number, y: number) => [along: number, right: number];
  surfaceOn: (x: number, y: number) => number;
  mown: (on: number, right: number) => boolean;
  allFrom: (at: XY, swings: TunedBag, lie: Lie, asides: number[], count: number) => Tried[];
  /** That swing in the wind of the way it is sent. */
  arcFor: (swing: TunedBag[number], lie: Lie, ux: number, uy: number) => Arc | null;
  tryShot: (arc: Arc, at: XY, lie: Lie, ux: number, uy: number, aside: number, count: number, tally?: Tally) => Tried;
  /** Strokes to finish from a good lie there, with the shots after it planned. NaN near the green or off the hole, where the table does. */
  worthAt: (x: number, y: number) => number;
}

let kept: { key: string; tuned: TunedBag; scene: Scene; ahead: Ahead } | null = null;
/** Runs in the worker, and takes about as long as choosing a club. The next question about the same hole gets the same one. */
export function lookAhead(q: CaddieQuestion, scene: Scene, bag: Bag, tuned: TunedBag): Ahead {
  const { setup: s } = q;
  const key = JSON.stringify([bag, q.flag, q.strategy, q.strokes, q.favouriteM, s.wind?.kmh, s.wind?.fromDeg, s.tempC, s.pressureHpa, s.firmness, s.windGrowsWithHeight, s.effect && [s.lie, s.effect]]);
  if (kept?.key !== key || kept.tuned !== tuned || kept.scene !== scene) kept = { key, tuned, scene, ahead: work(q, scene, bag, tuned) };
  return kept.ahead;
}

function work(q: CaddieQuestion, scene: Scene, bag: Bag, tuned: TunedBag): Ahead {
  const { setup } = q;
  const { surface, canopy, known } = scene;
  const flag = localFrame(scene.origin).toXY(q.flag);
  const table = strokesFor(q.strokes ?? usualStrokes(bag.handicap));
  const left = (place: Place, d: number): number => table[place][Math.min(table[place].length - 1, Math.round(d))]!;
  const surfaceOn = (x: number, y: number): number => {
    const i = cellAt(scene, x, y);
    return i < 0 ? ON.rough : surface[i]!;
  };

  // ---- The hole as a line with a spot every couple of metres ----

  const { middle, across } = spots(scene.line);
  const placeOn = (x: number, y: number): [along: number, right: number] => {
    let [near, at] = [Infinity, 0];
    for (let i = 0; i < middle.length; i += 8) {
      const d = (middle[i]![0] - x) ** 2 + (middle[i]![1] - y) ** 2;
      if (d < near) [near, at] = [d, i];
    }
    const [p, n] = [middle[at]!, across[at]!];
    return [at * 2 - n[1] * (x - p[0]) + n[0] * (y - p[1]), (x - p[0]) * n[0] + (y - p[1]) * n[1]];
  };
  // The same for every patch of ground, because it is asked for each of a million shots.
  const patches = Math.ceil((scene.columns * scene.stepM) / PATCH) + 1;
  const [alongs, rights] = [0, 1].map(() => new Float32Array(patches * (Math.ceil((scene.rows * scene.stepM) / PATCH) + 1))) as [Float32Array, Float32Array];
  for (let i = 0; i < alongs.length; i++) [alongs[i], rights[i]] = placeOn(scene.west + ((i % patches) + 0.5) * PATCH, scene.south + (Math.floor(i / patches) + 0.5) * PATCH);
  const patchAt = (x: number, y: number): number => {
    const c = Math.max(0, Math.min(patches - 1, Math.floor((x - scene.west) / PATCH)));
    const r = Math.max(0, Math.floor((y - scene.south) / PATCH));
    return Math.min(alongs.length - 1, r * patches + c);
  };
  /** Where a ball runs, and a full swing is no trouble. With no fairway drawn, the middle of the hole is the likeliest place for one. */
  const mown = (on: number, right: number): boolean => on === ON.fairway || on === ON.green || on === ON.tee || (!known.fairways && on === ON.rough && Math.abs(right) < 22);

  // ---- Swings ----

  const swingsFor = (lie: Lie): TunedBag => {
    const effect = effectOf(lie, setup.effect && { [setup.lie]: setup.effect });
    return tuned.flatMap(({ club, t }) => {
      const from = canHit(club, lie) ? fromLie(t, effect, bag) : null;
      return from ? [{ club, t: from }] : [];
    });
  };
  const arcs = new Map<TunedSwing, (Arc | null)[]>();
  const windy = (setup.wind?.kmh ?? 0) >= 1;
  /** One for every 15° where there is wind to tell apart. */
  const arcFor = ({ club, t }: TunedBag[number], lie: Lie, ux: number, uy: number): Arc | null => {
    const way = windy ? (Math.round(Math.atan2(ux, uy) / (Math.PI / 12)) + 24) % 24 : 0;
    let all = arcs.get(t);
    if (!all) arcs.set(t, (all = []));
    if (all[way] === undefined) {
      const air = airFor({
        tempC: setup.tempC ?? bag.measuredTempC,
        altitudeM: q.altitudeM ?? bag.measuredAltitudeM,
        pressureHpa: setup.pressureHpa,
        windKmh: setup.wind?.kmh ?? 0,
        windFromDeg: setup.wind ? (setup.wind.fromDeg - way * 15 + 720) % 360 : 0,
        windGrowsWithHeight: setup.windGrowsWithHeight,
      });
      all[way] = arcOf(club, t, air, setup.firmness, effectOf(lie).spread, bag);
    }
    return all[way]!;
  };

  // ---- What a place is worth ----

  /** Strokes still to take from spots up the hole, on a good lie. NaN until it is known. */
  const lanes = Math.floor((middle.length * 2) / ALONG) + 2;
  const wide = ACROSS.length;
  const worth = new Float64Array(lanes * wide).fill(NaN);
  const worthOn = (along: number, right: number): number => {
    const a = Math.max(0, Math.min(lanes - 1.001, along / ALONG));
    const b = Math.max(0, Math.min(wide - 1.001, (right - ACROSS[0]!) / ASIDE));
    const [i, j] = [Math.floor(a), Math.floor(b)];
    const [fa, fb, k] = [a - i, b - j, i * wide + j];
    return (worth[k]! * (1 - fb) + worth[k + 1]! * fb) * (1 - fa) + (worth[k + wide]! * (1 - fb) + worth[k + wide + 1]! * fb) * fa;
  };
  const restFrom = (x: number, y: number, place: Place, along: number, right: number): number => {
    const d = Math.hypot(x - flag[0], y - flag[1]);
    if (d < NEAR || place === 'green') return left(place, d);
    const w = worthOn(along, right);
    return Number.isNaN(w) ? left(place, d) : w + left(place, d) - left('fairway', d);
  };

  // ---- One swing, sent one way ----

  /** Where the middle one comes down over the real ground, or what stops it. */
  const fly = ({ t, xs, zs }: Arc, [x0, y0]: XY, ux: number, uy: number, lie: Lie): { carry: number; run: number; blocked: boolean } => {
    const g0 = heightAt(scene, x0, y0);
    for (let i = 1; i < xs.length; i++) {
      const x = xs[i]!;
      if (x < CLEAR) continue;
      const cell = cellAt(scene, x0 + ux * x, y0 + uy * x);
      const h = scene.ground && cell >= 0 ? scene.ground[cell]! - g0 : 0;
      const z = zs[i]!;
      if (z > h) {
        const tree = canopy && cell >= 0 && (lie !== 'tee' || x > CLEAR_OF_TEE) ? canopy[cell]! : 0;
        if (tree > TREE_M && z - h < tree) return { carry: x, run: 0, blocked: true };
        continue;
      }
      const [bx, bz] = [xs[i - 1]!, zs[i - 1]!];
      const carry = bx + (x - bx) * Math.min(1, Math.max(0, bz - h) / Math.max(0.01, bz - z));
      if (z >= bz) return { carry, run: 0, blocked: false }; // into a bank on the way up
      const slope = (heightAt(scene, x0 + ux * (carry + 3), y0 + uy * (carry + 3)) - heightAt(scene, x0 + ux * (carry - 3), y0 + uy * (carry - 3))) / 6;
      return { carry, run: roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg: (Math.atan2(bz - z, x - bx) * 180) / Math.PI, firmness: setup.firmness, slope }), blocked: false };
    }
    return { carry: xs.at(-1)!, run: 0, blocked: false };
  };
  const tryShot = (arc: Arc, at: XY, lie: Lie, ux: number, uy: number, aside: number, count: number, tally?: Tally): Tried => {
    const { carry, run, blocked } = fly(arc, at, ux, uy, lie);
    const [x0, y0] = at;
    const end: XY = [x0 + ux * (carry + run), y0 + uy * (carry + run)];
    if (blocked) {
      const strokes = 1 + restFrom(end[0], end[1], 'recovery', ...placeOn(end[0], end[1]));
      return { arc, ux, uy, aside, end, strokes, cost: strokes, blocked };
    }
    let [sum, wet, out] = [0, 0, 0];
    for (let i = 0; i < count; i++) {
      const long = Math.max(5, carry + arc.misses[2 * i]!);
      const wideM = arc.misses[2 * i + 1]!;
      let x = x0 + ux * long + uy * wideM;
      let y = y0 + uy * long - ux * wideM;
      let on = surfaceOn(x, y);
      let k = patchAt(x, y);
      if (run > 0 && on !== ON.water && on !== ON.bunker && on !== ON.out && on !== ON.trees) {
        const m = mown(on, rights[k]!) ? run : run / 4;
        x += ux * m;
        y += uy * m;
        on = surfaceOn(x, y);
        k = patchAt(x, y);
      }
      const off = rights[k]!;
      if (tally) {
        const key = `${SURFACES[on]}/${off < -5 ? 'left' : off > 5 ? 'right' : 'middle'}`;
        tally.set(key, (tally.get(key) ?? 0) + 1 / count);
      }
      if (on === ON.out) {
        out++;
        continue;
      }
      if (on === ON.water) {
        // Dropped back along the way it came, on the near side.
        for (let step = 0; step < 60 && surfaceOn(x, y) === ON.water; step++) {
          x -= ux * 5;
          y -= uy * 5;
        }
        k = patchAt(x, y);
        wet++;
        sum += restFrom(x, y, 'rough', alongs[k]!, rights[k]!);
        continue;
      }
      if (!known.greenOutline && Math.hypot(x - flag[0], y - flag[1]) < 12) on = ON.green;
      sum += restFrom(x, y, on === ON.rough && mown(on, off) ? 'fairway' : TABLE[SURFACES[on]!], alongs[k]!, off);
    }
    // Out of bounds is this shot again, and one more for the penalty.
    const lost = Math.min(0.9, out / count);
    const strokes = (1 + (sum + wet) / count + lost) / (1 - lost);
    const more = (PENALTY_WEIGHT[q.strategy] - 1) * (wet / count + 2 * lost);
    return { arc, ux, uy, aside, end, strokes, cost: strokes + more + Math.abs(aside) * ASIDE_COST + (arc.t.size === 'full' ? 0 : PART_COST), blocked };
  };

  /** Every swing, aimed at the flag if it gets there and up the middle of the hole if not, and to both sides of that. */
  const allFrom = (at: XY, swings: TunedBag, lie: Lie, asides: number[], count: number): Tried[] => {
    const toFlag = dist(at, flag);
    const [along] = placeOn(at[0], at[1]);
    const out: Tried[] = [];
    // The wind hardly changes over the few degrees between the ways it could go.
    const first = swings.map((s) => arcFor(s, lie, (flag[0] - at[0]) / toFlag, (flag[1] - at[1]) / toFlag));
    const longest = Math.max(...first.map((a) => a?.level ?? 0));
    first.forEach((usual, i) => {
      if (!usual) return;
      const { level, t } = usual;
      // Far too much club, or a short one that is no use from here even for a lay-up.
      if (level > toFlag + 45 || (level < toFlag - 30 && (t.size !== 'full' || level < longest * 0.45))) return;
      let to = flag;
      if (level < toFlag - 15) {
        let m = Math.min(middle.length - 1, Math.max(0, Math.floor(along / 2)));
        while (m < middle.length - 1 && dist(at, middle[m]!) < level) m++;
        to = middle[m]!;
      }
      const d = dist(at, to) || 1;
      const [dx, dy] = [(to[0] - at[0]) / d, (to[1] - at[1]) / d];
      for (const s of asides) {
        const a = s / Math.max(NEAR, d);
        const [ux, uy] = [dx * Math.cos(a) + dy * Math.sin(a), dy * Math.cos(a) - dx * Math.sin(a)];
        const arc = arcFor(swings[i]!, lie, ux, uy);
        if (arc) out.push(tryShot(arc, at, lie, ux, uy, s, count));
      }
    });
    return out;
  };

  // ---- Backwards up the hole ----

  const good = swingsFor('fairway');
  for (let i = lanes - 1; i >= 0; i--) {
    const m = Math.min(middle.length - 1, (i * ALONG) / 2);
    const [p, n] = [middle[m]!, across[m]!];
    ACROSS.forEach((s, j) => {
      const at: XY = [p[0] + n[0] * s, p[1] + n[1] * s];
      const d = dist(at, flag);
      let w = left('fairway', d);
      if (d >= NEAR) {
        const best = least(allFrom(at, good, 'fairway', [-10, 0, 10], FEW));
        if (best) w = best.strokes;
        if (q.favouriteM !== null) w -= FAVOURITE * Math.max(0, 1 - Math.abs(d - q.favouriteM) / FAVOURITE_WITHIN);
      }
      worth[i * wide + j] = w;
    });
  }
  return {
    flag, swingsFor, placeOn, surfaceOn, mown, allFrom, arcFor, tryShot,
    worthAt: (x, y) => {
      if (Math.hypot(x - flag[0], y - flag[1]) < NEAR) return NaN;
      const [along, right] = placeOn(x, y);
      return worthOn(along, right);
    },
  };
}

export const least = (all: Tried[]): Tried | null => all.reduce<Tried | null>((best, t) => (!best || t.cost < best.cost ? t : best), null);

function spots(line: XY[]): { middle: XY[]; across: XY[] } {
  const middle: XY[] = [];
  const across: XY[] = [];
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const d = dist(a, b);
    if (d === 0) continue;
    for (; middle.length * 2 - walked < d; ) {
      const m = middle.length * 2 - walked;
      middle.push([a[0] + ((b[0] - a[0]) * m) / d, a[1] + ((b[1] - a[1]) * m) / d]);
      across.push([(b[1] - a[1]) / d, -(b[0] - a[0]) / d]);
    }
    walked += d;
  }
  return { middle, across };
}
