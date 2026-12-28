/**
 * A plan for the whole hole, tee to green: a club and a place to put it for each shot.
 *
 * It is worked out backwards. First, for spots all the way up the hole, how many strokes it is likely to take from there: the
 * ones by the green first, and each one further back from those it can reach. Then the first shot is the one that leaves the
 * fewest, and so on from where that finishes. So a lay-up is short of the water, and at a distance the player has a club for,
 * because everywhere else costs more, and not by a rule of its own.
 */
import type { Bag, Club } from '../bag/model.ts';
import { simulate, type Air } from '../flight/physics.ts';
import { roll, type Firmness } from '../flight/roll.ts';
import { dist, localFrame, type LngLat, type XY } from '../geo/geo.ts';
import type { Lie } from '../round/types.ts';
import { UNITS, type Units } from '../ui/units.ts';
import type { CaddieQuestion, Strategy } from './caddie.ts';
import { airFor, type TunedBag } from './calculator.ts';
import { fromLie, type SwingSize, type TunedSwing } from './calibrate.ts';
import { canHit, effectOf } from './lies.ts';
import { cellAt, heightAt, ON, SURFACES, type Scene, type Surface } from './scene.ts';
import { patternOf, scatter } from './spread.ts';
import { strokesFor, usualStrokes, type Place, type Strokes } from './strokes.ts';

export interface PlanQuestion extends CaddieQuestion {
  /** What the notes are in. Metres if it isn't said. */
  units?: Units['long'];
}

export interface PlannedShot {
  from: LngLat;
  /** Where it finishes. For the last one, the flag. */
  to: LngLat;
  /** Null for a chip or a pitch shorter than any swing in the bag. */
  clubId: string | null;
  clubName: string;
  size: SwingSize;
  distanceM: number;
  /** Such as "Short of the water" or "Leaves 95 m, your favourite". */
  note: string | null;
}
export interface HolePlan {
  shots: PlannedShot[];
  /** Average strokes to finish, putts included. */
  strokes: number;
  /** Such as "Driver brings the left bunker into play". */
  warnings: string[];
  /** What isn't on the map here and might matter. */
  missing: string[];
}

/** Nearer the flag than this, what is left is read off the strokes table and not planned. */
const NEAR = 40;
/** Between the spots that are worked out, along the hole and across it. */
const ALONG = 10;
const ACROSS = [-24, -12, 0, 12, 24];
const ASIDE = 12;
/** A ball this near the flag has got there, and the rest is putting or a chip. */
const THERE = 18;
/** Trees and banks this near a planned spot are ignored: nobody knows to the metre where the ball will be. */
const CLEAR = 15;
const TREE_M = 2.5;
/** A part swing has to be this much better, in strokes, to beat a full one. They are harder to judge. */
const PART_COST = 0.04;
/** With this little in it, the longer club: a plan to hit less than driver needs a reason. */
const LONGER = 0.04;
/** Strokes for each metre aimed off the middle, so that nothing is aimed away for no reason. */
const ASIDE_COST = 0.001;
/** The most a favourite distance is worth, in strokes. It is the player's word that they hit that one better than the rest. */
const FAVOURITE = 0.15;
const FAVOURITE_WITHIN = 14;
const MOST_SHOTS = 6;
/** Metres square that count as one place along the hole. */
const PATCH = 4;
const FEW = 32;
const MANY = 180;

// ---- One swing in the air ----

interface Arc {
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
type Tally = Map<string, number>;
interface Tried {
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

export function planHole(q: PlanQuestion, scene: Scene, bag: Bag, tuned: TunedBag): HolePlan | null {
  if (q.setup.competition || q.setup.lie === 'green' || scene.line.length < 2) return null;
  const plan = planOver(q, scene, bag, tuned);
  if (plan !== 'blocked') return plan;
  // The survey is years old and a tee is often under its trees. A plan without them is better than none, as long as it says so.
  const open = planOver(q, { ...scene, canopy: null }, bag, tuned);
  if (!open || open === 'blocked') return null;
  return { ...open, warnings: [`Trees may be in the way of the first shot${scene.known.treesFrom ? `. They were surveyed in ${scene.known.treesFrom}` : ''}`, ...open.warnings] };
}

/** Swings from a lie, in the wind of the way they are sent. */
type Swings = (lie: Lie) => TunedBag;
/** The hole as the planner sees it, and what every place on it is worth. Made once for a hole, a bag and the weather, whatever the shot. */
interface Hole {
  scene: Scene;
  flag: XY;
  table: Strokes;
  swingsFor: Swings;
  /** Along the hole and to the right of it. */
  placeOn: (x: number, y: number) => [along: number, right: number];
  surfaceOn: (x: number, y: number) => number;
  mown: (on: number, right: number) => boolean;
  allFrom: (at: XY, swings: TunedBag, lie: Lie, asides: number[], count: number) => Tried[];
  arcFor: (swing: TunedBag[number], lie: Lie, ux: number, uy: number) => Arc | null;
  tryShot: (arc: Arc, at: XY, ux: number, uy: number, aside: number, count: number, tally?: Tally) => Tried;
  /** Strokes to finish from a good lie there, with the shots after it planned. NaN near the green or off the hole, where the table does. */
  worthAt: (x: number, y: number) => number;
}

let kept: { key: string; tuned: TunedBag; scene: Scene; hole: Hole } | null = null;
function holeFor(q: PlanQuestion, scene: Scene, bag: Bag, tuned: TunedBag): Hole {
  const { setup: s } = q;
  const key = JSON.stringify([bag, q.flag, q.strategy, q.strokes, q.favouriteM, s.wind?.kmh, s.wind?.fromDeg, s.tempC, s.pressureHpa, s.firmness, s.windGrowsWithHeight, s.effect && [s.lie, s.effect]]);
  if (kept?.key !== key || kept.tuned !== tuned || kept.scene !== scene) kept = { key, tuned, scene, hole: makeHole(q, scene, bag, tuned) };
  return kept.hole;
}

function makeHole(q: PlanQuestion, scene: Scene, bag: Bag, tuned: TunedBag): Hole {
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
  const fly = ({ t, xs, zs }: Arc, [x0, y0]: XY, ux: number, uy: number): { carry: number; run: number; blocked: boolean } => {
    const g0 = heightAt(scene, x0, y0);
    for (let i = 1; i < xs.length; i++) {
      const x = xs[i]!;
      if (x < CLEAR) continue;
      const cell = cellAt(scene, x0 + ux * x, y0 + uy * x);
      const h = scene.ground && cell >= 0 ? scene.ground[cell]! - g0 : 0;
      const z = zs[i]!;
      if (z > h) {
        const tree = canopy && cell >= 0 ? canopy[cell]! : 0;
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
  const tryShot = (arc: Arc, at: XY, ux: number, uy: number, aside: number, count: number, tally?: Tally): Tried => {
    const { carry, run, blocked } = fly(arc, at, ux, uy);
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
        if (arc) out.push(tryShot(arc, at, ux, uy, s, count));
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
    scene, flag, table, swingsFor, placeOn, surfaceOn, mown, allFrom, arcFor, tryShot,
    worthAt: (x, y) => {
      if (Math.hypot(x - flag[0], y - flag[1]) < NEAR) return NaN;
      const [along, right] = placeOn(x, y);
      return worthOn(along, right);
    },
  };
}

// ---- And forwards, a shot at a time ----

function planOver(q: PlanQuestion, scene: Scene, bag: Bag, tuned: TunedBag): HolePlan | 'blocked' | null {
  const { setup } = q;
  const u = UNITS[q.units ?? 'metres'];
  const f = localFrame(scene.origin);
  const { flag, swingsFor, placeOn, surfaceOn, mown, allFrom, arcFor, tryShot } = holeFor(q, scene, bag, tuned);
  const shots: PlannedShot[] = [];
  const warnings: string[] = [];
  let at = f.toXY(setup.from);
  let lie = setup.lie;
  let strokes = 0;
  for (let n = 0; n < MOST_SHOTS; n++) {
    const toFlag = dist(at, flag);
    if (n && (toFlag <= THERE || surfaceOn(at[0], at[1]) === ON.green)) break;
    const swings = swingsFor(lie);
    const all = n || !q.picked ? allFrom(at, swings, lie, ASIDES, MANY) : towards(f.toXY(setup.target), swings);
    const best = n || !q.picked ? choose(all, toFlag) : least(all);
    if (!best) return null;
    if (best.blocked && !n) return 'blocked';
    if (!n) strokes = best.strokes;
    const from = f.toLngLat(at);
    const gets = dist(at, best.end);
    if (toFlag < NEAR + 25 && gets > toFlag + 12) {
      shots.push({ from, to: q.flag, clubId: null, clubName: 'Chip or pitch', size: 'half', distanceM: toFlag, note: null });
      break;
    }
    // It has to get somewhere, or there is no plan to speak of.
    if (gets < 20 || best.blocked) break;
    const d = dist(best.end, flag);
    const last = d <= THERE || surfaceOn(best.end[0], best.end[1]) === ON.green;
    const club = { clubId: best.arc.club.id, clubName: best.arc.club.name, size: best.arc.t.size };
    if (last) {
      shots.push({ from, to: q.flag, ...club, distanceM: toFlag, note: null });
      break;
    }
    const lastEnd: XY = best.end;
    const why = n || q.picked ? null : notLonger(best, all);
    if (why) warnings.push(why);
    shots.push({ from, to: f.toLngLat(lastEnd), ...club, distanceM: gets, note: noteOn(best, d, toFlag) });
    at = lastEnd;
    lie = lieAt(lastEnd);
  }
  return shots.length ? { shots, strokes, warnings, missing: notKnown(scene) } : null;

  /** Straight at a place the player picked: whatever finishes nearest to it. */
  function towards(to: XY, swings: TunedBag): Tried[] {
    const d = dist(at, to) || 1;
    const [ux, uy] = [(to[0] - at[0]) / d, (to[1] - at[1]) / d];
    return swings.flatMap((s) => {
      const arc = arcFor(s, lie, ux, uy);
      if (!arc) return [];
      const t = tryShot(arc, at, ux, uy, 0, MANY);
      return [{ ...t, cost: Math.abs(dist(at, t.end) - d) + (arc.t.size === 'full' ? 0 : 3) }];
    });
  }
  function choose(all: Tried[], toFlag: number): Tried | null {
    const best = least(all);
    if (!best || dist(best.end, flag) <= THERE) return best;
    const near = all.filter((t) => !t.blocked && t.arc.t.size === 'full' && t.cost <= best.cost + LONGER && dist(t.end, flag) < toFlag);
    const far = Math.max(...near.map((t) => t.arc.level));
    return least(near.filter((t) => t.arc.level === far)) ?? best;
  }
  /** A planned shot finishes where it was meant to, so a step or two off the fairway is still taken to be on it. */
  function lieAt([x, y]: XY): Lie {
    const on = surfaceOn(x, y);
    if (on === ON.bunker) return 'fairwayBunker';
    const [, right] = placeOn(x, y);
    const close = [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].some(([dx, dy]) => mown(surfaceOn(x + dx!, y + dy!), right));
    return close ? 'fairway' : 'lightRough';
  }
  /** What the shot is for: what it stops short of, and what it leaves. */
  function noteOn({ end, ux, uy, arc }: Tried, d: number, toFlag: number): string {
    const leaves = `leaves ${u.say(d)}${q.favouriteM !== null && Math.abs(d - q.favouriteM) <= 8 ? ', your favourite' : ''}`;
    const longest = Math.max(...swingsFor(lie).map((x) => arcFor(x, lie, ux, uy)?.level ?? 0));
    const short = arc.level < longest - 8 && arc.level < toFlag - 30 ? justPast(end, ux, uy) : null;
    const text = short ? `short of the ${short}, ${leaves}` : leaves;
    return `${text[0]!.toUpperCase()}${text.slice(1)}`;
  }
  /** The first water or sand on the same line, within a club or so. */
  function justPast([x, y]: XY, ux: number, uy: number): string | null {
    for (let m = 2; m <= 40; m += 2)
      for (const side of [0, -6, 6]) {
        const on = surfaceOn(x + ux * m + uy * side, y + uy * m - ux * side);
        if (on === ON.water) return 'water';
        if (on === ON.bunker) return 'bunker';
      }
    return null;
  }
  /** Why not the longest club, when it isn't. */
  function notLonger(best: Tried, all: Tried[]): string | null {
    const longest = Math.max(...all.map((t) => (t.arc.t.size === 'full' ? t.arc.level : 0)));
    if (best.arc.level >= longest - 1 || dist(best.end, flag) <= THERE) return null;
    const long = least(all.filter((t) => t.arc.level === longest))!;
    const name = long.arc.club.name;
    if (long.blocked) return `Trees are in the way of the ${low(name)}`;
    const tally = (t: Tried): Tally => {
      const got: Tally = new Map();
      tryShot(t.arc, at, t.ux, t.uy, 0, MANY, got);
      return got;
    };
    const [more, less] = [tally(long), tally(best)];
    let worst: { kind: Surface; cost: number; sides: Set<string> } | null = null;
    for (const [kind, each] of TROUBLE) {
      let cost = 0;
      const sides = new Set<string>();
      for (const side of ['left', 'middle', 'right']) {
        const extra = (more.get(`${kind}/${side}`) ?? 0) - (less.get(`${kind}/${side}`) ?? 0);
        cost += extra * each;
        if (extra > 0.02) sides.add(side);
      }
      if (cost > 0.02 && (!worst || cost > worst.cost)) worst = { kind, cost, sides };
    }
    const left = dist(long.end, flag);
    if (!worst) return left < 60 ? `The ${low(name)} leaves only ${u.say(left)}, less than a full swing` : `The ${low(name)} gains too little to be worth the risk`;
    if (worst.kind === 'rough') {
      const end = runsOut(long);
      return end ? `The ${low(name)} runs out of fairway at ${u.say(end)}` : `The fairway is narrow where the ${low(name)} finishes`;
    }
    const side = worst.sides.size === 1 && !worst.sides.has('middle') ? `${[...worst.sides][0]!} ` : '';
    const what = { water: `the water ${side ? `on the ${side}` : ''}`.trim(), bunker: `the ${side}bunkers`, trees: `the trees ${side ? `on the ${side}` : ''}`.trim(), out: 'out of bounds' }[worst.kind as 'water' | 'bunker' | 'trees' | 'out'];
    return `The ${low(name)} brings ${what} into play`;
  }
  /** Where the fairway ends on the way there, if that is before the ball stops. */
  function runsOut({ ux, uy, end }: Tried): number | null {
    const far = dist(at, end);
    let last = 0;
    for (let m = 40; m <= far; m += 2) if (surfaceOn(at[0] + ux * m, at[1] + uy * m) === ON.fairway) last = m;
    return last && last < far - 4 ? last : null;
  }
}
const low = (name: string): string => `${name[0]!.toLowerCase()}${name.slice(1)}`;
/** About what each costs, in strokes, to tell which matters most. */
const TROUBLE: [Surface, number][] = [['water', 1.2], ['out', 2], ['trees', 0.7], ['bunker', 0.5], ['rough', 0.2]];

const ASIDES = Array.from({ length: 15 }, (_, i) => (i - 7) * 4);
const least = (all: Tried[]): Tried | null => all.reduce<Tried | null>((best, t) => (!best || t.cost < best.cost ? t : best), null);

function notKnown(scene: Scene): string[] {
  const { known } = scene;
  const none = [!known.fairways && 'fairway', !known.bunkers && 'bunkers', !known.water && 'water'].filter((x) => x !== false);
  const out: string[] = [];
  if (none.length) out.push(`${none.map((x, i) => (i ? x : `${x[0]!.toUpperCase()}${x.slice(1)}`)).join(none.length > 2 ? ', ' : ' and ')} not mapped here`);
  if (known.trees === 'none') out.push('Trees aren’t known here');
  if (!scene.ground) out.push('No laser heights, so hills aren’t counted');
  return out;
}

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
