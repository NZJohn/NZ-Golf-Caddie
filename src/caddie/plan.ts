/**
 * A plan for the whole hole, tee to green: a club and a place to put it for each shot.
 *
 * It is worked out backwards. First, for spots all the way up the hole, how many strokes it is likely to take from there: the
 * ones by the green first, and each one further back from those it can reach. Then the first shot is the one that leaves the
 * fewest, and so on from where that finishes. So a lay-up is short of the water, and at a distance the player has a club for,
 * because everywhere else costs more, and not by a rule of its own.
 */
import type { Bag } from '../bag/model.ts';
import { estimateSpread } from '../bag/estimate.ts';
import { simulate, type Air } from '../flight/physics.ts';
import { roll, type Firmness } from '../flight/roll.ts';
import { dist, localFrame, nearestOnLine, type LngLat, type XY } from '../geo/geo.ts';
import type { Lie } from '../round/types.ts';
import { UNITS, type Units } from '../ui/units.ts';
import type { CaddieQuestion, StrokesTable, Strategy } from './caddie.ts';
import { airFor, type TunedBag } from './calculator.ts';
import { fromLie, type SwingSize, type TunedSwing } from './calibrate.ts';
import { canHit, effectOf } from './lies.ts';
import { SURFACES, type Scene, type Surface } from './scene.ts';

export interface PlanQuestion extends CaddieQuestion {
  /** The middle of the hole, tee to green, off the map. */
  line: LngLat[];
  /** What the notes are in. */
  units: Units['long'];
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
const ALONG = 8;
const ACROSS = [-24, -12, 0, 12, 24];
/** A ball this near the flag has got there, and the rest is putting or a chip. */
const THERE = 18;
/** Trees and banks this near a planned spot are ignored: nobody knows to the metre where the ball will be. */
const CLEAR = 15;
const TREE_M = 2.5;
/** A part swing has to be this much better, in strokes, to beat a full one. They are harder to judge. */
const PART_COST = 0.04;
/** The most a favourite distance is worth, in strokes. It is the player's word that they hit that one better than the rest. */
const FAVOURITE = 0.15;
const FAVOURITE_WITHIN = 14;
/** More strokes than this never helps anyone. */
const MOST_SHOTS = 6;

// ---- One swing in the air ----

interface Arc {
  t: TunedSwing;
  /** Where it finishes on level ground. */
  level: number;
  depth: number;
  side: number;
  /** Metres out and up, along the way it goes. Down past level, for a target below the ball. */
  xs: number[];
  zs: number[];
}
const DEEP = 70;
function arcOf(t: TunedSwing, air: Air, firmness: Firmness, spread: { depth: number; side: number }): Arc | null {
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
  return { t, level: carry + roll({ base: t.roll, baseLandingDeg: t.landingDeg, landingDeg: t.landingDeg, firmness, slope: 0 }), ...spread, xs, zs };
}

// ---- Where shots go ----

/** How far out of the middle each of a run of shots is, in typical misses. The same every time, so a plan never changes by itself. */
interface Misses {
  depth: Float64Array;
  side: Float64Array;
}
function misses(n: number): Misses {
  const depth = new Float64Array(n);
  const side = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // Evenly spread over a square, and then pulled in to the middle as shots are.
    const [a, b] = [(0.5 + (i + 1) * 0.7548776662466927) % 1, (0.5 + (i + 1) * 0.5698402909980532) % 1];
    const r = Math.sqrt(-2 * Math.log(1 - a * 0.9999));
    depth[i] = r * Math.cos(2 * Math.PI * b);
    side[i] = r * Math.sin(2 * Math.PI * b);
  }
  return { depth, side };
}

// ---- The plan ----

const CODE = Object.fromEntries(SURFACES.map((s, i) => [s, i])) as Record<Surface, number>;
type Place = keyof StrokesTable;
const TABLE: Record<Surface, Place> = { rough: 'rough', fairway: 'fairway', green: 'green', tee: 'fairway', bunker: 'sand', water: 'rough', trees: 'recovery', out: 'rough', path: 'rough', building: 'rough' };
/** How much more, or less, a penalty stroke counts when choosing. It never changes the strokes that are shown. */
const PENALTY_WEIGHT: Record<Strategy, number> = { safe: 1.6, normal: 1, aggressive: 0.6 };

interface Tried {
  arc: Arc;
  /** The way it goes. */
  ux: number;
  uy: number;
  /** Where the middle one finishes. */
  end: XY;
  strokes: number;
  /** With penalties weighed the way the player wants, and what it leaves. This is what is compared. */
  judged: number;
  blocked: boolean;
}

export function planHole(q: PlanQuestion, scene: Scene, bag: Bag, tuned: TunedBag): HolePlan | null {
  const { setup } = q;
  if (setup.competition || q.line.length < 2) return null;
  const u = UNITS[q.units];
  const f = localFrame(scene.origin);
  const line = q.line.map(f.toXY);
  const flag = f.toXY(q.flag);
  const start = f.toXY(setup.from);

  // The map.
  const { surface, ground, canopy, columns, rows, stepM, known } = scene;
  const cell = (x: number, y: number): number => {
    const c = Math.floor((x - scene.west) / stepM);
    const r = Math.floor((y - scene.south) / stepM);
    return c < 0 || r < 0 || c >= columns || r >= rows ? -1 : r * columns + c;
  };
  const codeAt = (x: number, y: number): number => {
    const i = cell(x, y);
    return i < 0 ? CODE.rough : surface[i]!;
  };
  const heightAt = (x: number, y: number, otherwise: number): number => {
    const i = ground ? cell(x, y) : -1;
    const h = i < 0 ? NaN : ground![i]!;
    return Number.isNaN(h) ? otherwise : h;
  };

  // The hole as a line with a spot every few metres.
  const middle: XY[] = [];
  const across: XY[] = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const d = dist(a, b);
    if (d === 0) continue;
    for (let m = middle.length * 2 - walkedTo(line, i - 1); m < d; m += 2) {
      middle.push([a[0] + ((b[0] - a[0]) * m) / d, a[1] + ((b[1] - a[1]) * m) / d]);
      across.push([(b[1] - a[1]) / d, -(b[0] - a[0]) / d]);
    }
  }
  const length = middle.length * 2;

  // Strokes to finish by distance, every metre, from each place.
  const table = {} as Record<Place, Float64Array>;
  for (const place of ['tee', 'fairway', 'rough', 'sand', 'recovery', 'green'] as const) table[place] = everyMetre(q.strokes![place]);
  const left = (place: Place, d: number): number => table[place][Math.min(table[place].length - 1, Math.round(d))]!;

  // Swings, by the way they go, because of the wind.
  const swingsFor = (lie: Lie): TunedBag => {
    const effect = effectOf(lie, setup.effect && { [setup.lie]: setup.effect });
    return tuned.filter(({ club }) => canHit(club, lie)).flatMap(({ club, t }) => {
      const from = fromLie(t, effect, bag);
      return from ? [{ club, t: from }] : [];
    });
  };
  const arcs = new Map<string, Arc | null>();
  const windy = (setup.wind?.kmh ?? 0) >= 1;
  const arcFor = ({ club, t }: TunedBag[number], lie: Lie, ux: number, uy: number): Arc | null => {
    const way = windy ? (Math.round(Math.atan2(ux, uy) / (Math.PI / 12)) + 24) % 24 : 0;
    const key = `${club.id}/${t.size}/${lie}/${way}`;
    let arc = arcs.get(key);
    if (arc === undefined) {
      const air = airFor({
        tempC: setup.tempC ?? bag.measuredTempC,
        altitudeM: q.altitudeM ?? bag.measuredAltitudeM,
        pressureHpa: setup.pressureHpa,
        windKmh: setup.wind?.kmh ?? 0,
        windFromDeg: setup.wind ? (setup.wind.fromDeg - way * 15 + 720) % 360 : 0,
        windGrowsWithHeight: setup.windGrowsWithHeight,
      });
      const s = estimateSpread(club.kind as Exclude<typeof club.kind, 'putter'>, t.carry, bag.handicap);
      const wide = effectOf(lie).spread;
      arc = arcOf(t, air, setup.firmness, { depth: s.depth * wide, side: s.side * wide });
      arcs.set(key, arc);
    }
    return arc;
  };

  /** Along the hole and to the right of it. */
  const placeOn = (x: number, y: number): [along: number, right: number] => {
    let [best, at] = [Infinity, 0];
    for (let i = 0; i < middle.length; i += 8) {
      const d = (middle[i]![0] - x) ** 2 + (middle[i]![1] - y) ** 2;
      if (d < best) [best, at] = [d, i];
    }
    const [p, n] = [middle[at]!, across[at]!];
    return [at * 2 - (n[1] * (x - p[0]) - n[0] * (y - p[1])), (x - p[0]) * n[0] + (y - p[1]) * n[1]];
  };
  const mown = (code: number, right: number): boolean => code === CODE.fairway || code === CODE.green || code === CODE.tee || (!known.fairways && code === CODE.rough && Math.abs(right) < 22);

  // Strokes still to take from spots up the hole, on a good lie. NaN until it is known.
  const lanes = Math.floor(length / ALONG) + 2;
  const worth = new Float64Array(lanes * ACROSS.length).fill(NaN);
  const worthAt = (along: number, right: number): number => {
    const a = Math.max(0, Math.min(lanes - 1.001, along / ALONG));
    const b = Math.max(0, Math.min(ACROSS.length - 1.001, (right - ACROSS[0]!) / 12));
    const [i, j] = [Math.floor(a), Math.floor(b)];
    const [fa, fb] = [a - i, b - j];
    const k = i * ACROSS.length + j;
    return (worth[k]! * (1 - fb) + worth[k + 1]! * fb) * (1 - fa) + (worth[k + ACROSS.length]! * (1 - fb) + worth[k + ACROSS.length + 1]! * fb) * fa;
  };
  const restFrom = (x: number, y: number, place: Place, right: number, along: number): number => {
    const d = Math.hypot(x - flag[0], y - flag[1]);
    if (d < NEAR || place === 'green') return left(place, d);
    const w = worthAt(along, right);
    return (Number.isNaN(w) ? left('fairway', d) : w) + left(place, d) - left('fairway', d);
  };

  /** The swing sent one way: where it comes down, what is in the way, and what it leaves on average. */
  const tryShot = (arc: Arc, [x0, y0]: XY, ux: number, uy: number, by: Misses, stats?: Map<string, number>): Tried => {
    const g0 = heightAt(x0, y0, 0);
    const { xs, zs } = arc;
    let carry = xs.at(-1)!;
    let run = 0;
    let blocked = false;
    for (let i = 1; i < xs.length; i++) {
      const x = xs[i]!;
      if (x < CLEAR) continue;
      const [px, py] = [x0 + ux * x, y0 + uy * x];
      const h = ground ? heightAt(px, py, g0) - g0 : 0;
      if (zs[i]! > h) {
        const at = canopy ? cell(px, py) : -1;
        const tree = at < 0 ? 0 : canopy![at]!;
        if (tree > TREE_M && zs[i]! - h < tree) {
          blocked = true;
          carry = x;
          break;
        }
        continue;
      }
      const [bx, bz] = [xs[i - 1]!, zs[i - 1]!];
      const over = Math.max(0, bz - h);
      const fall = Math.max(0.01, bz - zs[i]!);
      carry = bx + ((x - bx) * Math.min(1, over / fall));
      if (zs[i]! >= bz) break; // into a bank on the way up
      const slope = ground ? (heightAt(x0 + ux * (carry + 3), y0 + uy * (carry + 3), g0 + h) - heightAt(x0 + ux * (carry - 3), y0 + uy * (carry - 3), g0 + h)) / 6 : 0;
      run = roll({ base: arc.t.roll, baseLandingDeg: arc.t.landingDeg, landingDeg: (Math.atan2(bz - zs[i]!, x - bx) * 180) / Math.PI, firmness: setup.firmness, slope });
      break;
    }
    const end: XY = [x0 + ux * (carry + run), y0 + uy * (carry + run)];
    if (blocked) {
      const [along, right] = placeOn(end[0], end[1]);
      const strokes = 1 + restFrom(end[0], end[1], 'recovery', right, along);
      return { arc, ux, uy, end, strokes, judged: strokes, blocked };
    }
    const n = by.depth.length;
    let sum = 0;
    let penalties = 0;
    let out = 0;
    for (let i = 0; i < n; i++) {
      const side = by.side[i]! * arc.side;
      const long = Math.max(5, carry + by.depth[i]! * arc.depth);
      let x = x0 + ux * long + uy * side;
      let y = y0 + uy * long - ux * side;
      let [along, right] = placeOn(x, y);
      let code = codeAt(x, y);
      if (code !== CODE.water && code !== CODE.bunker && code !== CODE.out && code !== CODE.trees && run > 0) {
        const on = mown(code, right) ? run : run / 4;
        x += ux * on;
        y += uy * on;
        along += on;
        code = codeAt(x, y);
      }
      if (stats) {
        const where = `${SURFACES[code]}/${side < -4 ? 'left' : side > 4 ? 'right' : 'middle'}`;
        stats.set(where, (stats.get(where) ?? 0) + 1 / n);
      }
      if (code === CODE.out) {
        out++;
        continue;
      }
      if (code === CODE.water) {
        // Dropped back along the way it came, on the near side.
        for (let k = 0; k < 60 && codeAt(x, y) === CODE.water; k++) {
          x -= ux * 5;
          y -= uy * 5;
        }
        [along, right] = placeOn(x, y);
        penalties++;
        sum += restFrom(x, y, 'rough', right, along);
        continue;
      }
      if (!known.greenOutline && Math.hypot(x - flag[0], y - flag[1]) < 12) code = CODE.green;
      sum += restFrom(x, y, mown(code, right) && code !== CODE.green ? 'fairway' : TABLE[SURFACES[code]!], right, along);
    }
    // Out of bounds is this shot again, and one more for the penalty.
    const share = Math.min(0.9, out / n);
    const strokes = (1 + sum / n + penalties / n + share) / (1 - share);
    const judged = strokes + (PENALTY_WEIGHT[q.strategy] - 1) * (penalties / n + 2 * share);
    return { arc, ux, uy, end, strokes, judged, blocked };
  };

  /** Every swing, aimed at the flag if it gets there and up the middle of the hole if not, and to both sides of that. */
  const allFrom = (at: XY, along: number, swings: TunedBag, lie: Lie, sides: number[], by: Misses): Tried[] => {
    const toFlag = dist(at, flag);
    const out: Tried[] = [];
    for (const swing of swings) {
      // The wind hardly changes over the few degrees between the ways it could go, so the way up the hole will do to begin with.
      const first = arcFor(swing, lie, (flag[0] - at[0]) / toFlag, (flag[1] - at[1]) / toFlag);
      if (!first) continue;
      if (first.t.size !== 'full' && first.level < toFlag - 30) continue;
      let to = flag;
      if (first.level < toFlag - 15) {
        let i = Math.min(middle.length - 1, Math.max(0, Math.floor(along / 2)));
        while (i < middle.length - 1 && dist(at, middle[i]!) < first.level) i++;
        to = middle[i]!;
      }
      const d = dist(at, to) || 1;
      const [dx, dy] = [(to[0] - at[0]) / d, (to[1] - at[1]) / d];
      for (const s of sides) {
        const a = s / Math.max(40, d);
        const [ux, uy] = [dx * Math.cos(a) + dy * Math.sin(a), dy * Math.cos(a) - dx * Math.sin(a)];
        const arc = arcFor(swing, lie, ux, uy);
        if (arc) out.push(tryShot(arc, at, ux, uy, by));
      }
    }
    return out;
  };
  const cost = (t: Tried): number => t.judged + (t.arc.t.size === 'full' ? 0 : PART_COST);
  const pick = (all: Tried[]): Tried | null => all.reduce<Tried | null>((best, t) => (!best || cost(t) < cost(best) ? t : best), null);

  // Backwards up the hole.
  const [begin] = placeOn(start[0], start[1]);
  const few = misses(36);
  const good = swingsFor('fairway');
  const favourite = q.favouriteM;
  for (let i = lanes - 1; i >= 0 && i * ALONG > begin + 20; i--) {
    const m = Math.min(middle.length - 1, (i * ALONG) / 2);
    ACROSS.forEach((s, j) => {
      const [p, n] = [middle[m]!, across[m]!];
      const at: XY = [p[0] + n[0] * s, p[1] + n[1] * s];
      const d = dist(at, flag);
      let w = left('fairway', d);
      if (d >= NEAR) {
        const best = pick(allFrom(at, m * 2, good, 'fairway', [-10, 0, 10], few));
        if (best) w = best.strokes;
        if (favourite !== null) w -= FAVOURITE * Math.max(0, 1 - Math.abs(d - favourite) / FAVOURITE_WITHIN);
      }
      worth[i * ACROSS.length + j] = w;
    });
  }
  return null;
}

/** Metres along a line to one of its corners. */
function walkedTo(line: XY[], corner: number): number {
  let m = 0;
  for (let i = 1; i <= corner; i++) m += dist(line[i - 1]!, line[i]!);
  return m;
}
/** Read off between the distances in the table, and on in a straight line past either end. */
function everyMetre(rows: [distanceM: number, strokes: number][]): Float64Array {
  const out = new Float64Array(700);
  let i = 0;
  for (let d = 0; d < out.length; d++) {
    while (i < rows.length - 2 && d > rows[i + 1]![0]) i++;
    const [[d0, s0], [d1, s1]] = [rows[i]!, rows[i + 1] ?? [rows[i]![0] + 1, rows[i]![1]]];
    out[d] = s0 + ((s1 - s0) * (Math.max(rows[0]![0], d) - d0)) / (d1 - d0);
  }
  return out;
}
