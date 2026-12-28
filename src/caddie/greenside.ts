/**
 * The ground around one green, and how a ball lands and rolls on it. For chips and pitches, and never for reading a putt.
 *
 * Every figure for how grass and slopes hold a ball is an estimate. Metres in EPSG:2193, like the heights.
 */
import type { Course } from '../course/mine.ts';
import { slopeOfHole, type GreenSlope } from '../course/slope.ts';
import { sampleTerrain, type Terrain } from '../course/terrain.ts';
import type { Hole } from '../course/types.ts';
import { boxOf, distToPolygon, type Polygon, type XY } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import type { Firmness } from '../flight/roll.ts';

/** What a ball can come down on or roll over. `plain` is where the map doesn't say, because it has no fairways here. */
export const ROUGH = 0, PLAIN = 1, MOWN = 2, GREEN = 3, SAND = 4, WET = 5;
export type On = 0 | 1 | 2 | 3 | 4 | 5;

export interface Greenside {
  /** North-west corner, and how many cells each way. */
  e: number;
  n: number;
  size: number;
  on: Uint8Array;
  /** Rise for each metre east and north. NaN until somebody asks. */
  east: Float32Array;
  north: Float32Array;
  slope: GreenSlope | null;
  /** Only with the laser survey, and not if it is older than the green. */
  terrain: Terrain | null;
  /** Why the green's slope can't be counted. Null when it can. */
  noSlope: 'none' | 'older' | null;
  /** The green has an outline on the map. Without one it is taken as a circle round its middle. */
  outline: boolean;
  bunkers: boolean;
  firmness: Firmness;
}

const CELL = 0.5;
/** From the middle of the green to each side. A chip starts within about 50 m of the flag. */
const REACH = 95;
/** A green with no outline is taken to be this far from its middle to its edge. The usual one here is about 450 m². */
const USUAL_GREEN = 11;
/** The collar round a green is mown, whatever is or isn't mapped there. */
const COLLAR = 1;
/** Further than this from the outline, the green has been moved and the outline is the old one's. */
const MOVED = 15;

const made = new WeakMap<Course, Map<string, Greenside>>();
export function greenside(course: Course, terrain: Terrain | null, hole: Hole, firmness: Firmness): Greenside {
  let mine = made.get(course);
  if (!mine) made.set(course, (mine = new Map()));
  const key = `${hole.id}/${!!terrain}/${firmness}`;
  let g = mine.get(key);
  if (!g) mine.set(key, (g = build(course, terrain, hole, firmness)));
  return g;
}

function build(course: Course, terrain: Terrain | null, hole: Hole, firmness: Firmness): Greenside {
  const { pack } = course;
  const c = toNZTM(hole.green.centre);
  const [e, n] = [c[0] - REACH, c[1] + REACH];
  const size = (2 * REACH) / CELL;
  const [lng, lat] = hole.green.centre;
  const high = REACH / 111_000;
  const wide = high / Math.cos((lat * Math.PI) / 180);
  const near = ([x, y]: XY) => Math.abs(x - c[0]) < REACH && Math.abs(y - c[1]) < REACH;
  const shapes: { on: On; own: boolean; poly: Polygon<XY> }[] = [];
  const streams: XY[][] = [];
  const kinds: Partial<Record<string, On>> = { rough: ROUGH, wood: ROUGH, scrub: ROUGH, fairway: MOWN, tee: MOWN, green: MOWN, bunker: SAND, water: WET, water_hazard: WET, lateral_water_hazard: WET };
  // Rough, the open and the unmapped are the same thing on most maps, so only a fairway drawn here says what is off it.
  let fairways = hole.fairwayIds.length > 0;
  let bunkers = hole.bunkerIds.length > 0;
  let outline = false;
  for (const f of pack.features) {
    if (f.kind === 'stream' && f.geometry.type === 'LineString' && f.geometry.coordinates.some(([x, y]) => Math.abs(x - lng) < 8 * wide && Math.abs(y - lat) < 8 * high)) streams.push(f.geometry.coordinates.map(toNZTM));
    const on = kinds[f.kind];
    if (on === undefined || f.geometry.type !== 'Polygon' || !f.geometry.coordinates[0]) continue;
    bunkers ||= f.kind === 'bunker';
    // Most of a course is nowhere near, and turning it all into metres would take longer than everything else here.
    const box = boxOf(f.geometry.coordinates[0]);
    if (box.minX > lng + wide || box.maxX < lng - wide || box.minY > lat + high || box.maxY < lat - high) continue;
    const poly = f.geometry.coordinates.map((r) => r.map(toNZTM));
    const own = f.id === hole.green.featureId && distToPolygon(c, poly) < MOVED;
    outline ||= own;
    fairways ||= f.kind === 'fairway' && poly[0]!.some(near);
    shapes.push({ on: own ? GREEN : on, own, poly });
  }
  const on = new Uint8Array(size * size).fill(fairways ? ROUGH : PLAIN);
  const g: Greenside = {
    e, n, size, on, firmness, outline, bunkers,
    east: new Float32Array(size * size).fill(NaN), north: new Float32Array(size * size).fill(NaN),
    slope: null, terrain: null, noSlope: 'none',
  };
  for (const s of shapes.filter((x) => x.on <= MOWN).sort((a, b) => a.on - b.on)) fill(g, s.poly, s.on);
  const own = shapes.find((s) => s.own);
  const circle = (r: number): Polygon<XY> => [Array.from({ length: 33 }, (_, i): XY => [c[0] + r * Math.sin((i * Math.PI) / 16), c[1] + r * Math.cos((i * Math.PI) / 16)])];
  const green = own?.poly ?? circle(USUAL_GREEN);
  fill(g, green, GREEN);
  collar(g);
  for (const s of shapes.filter((x) => x.on > GREEN).sort((a, b) => a.on - b.on)) fill(g, s.poly, s.on);
  for (const line of streams) wet(g, line);

  if (terrain?.meta.ground.source === 'lidar-1m') {
    const slope = slopeOfHole(course, terrain, hole);
    if (slope === 'older') g.noSlope = 'older';
    else {
      g.terrain = terrain;
      g.slope = typeof slope === 'string' ? null : slope;
      g.noSlope = null;
    }
  }
  return g;
}

/** Marks every cell whose middle is inside, a row at a time. */
function fill(g: Greenside, poly: Polygon<XY>, on: On): void {
  const box = boxOf(poly[0]!);
  const first = Math.max(0, Math.floor((g.n - box.maxY) / CELL));
  const last = Math.min(g.size - 1, Math.ceil((g.n - box.minY) / CELL));
  for (let row = first; row <= last; row++) {
    const y = g.n - (row + 0.5) * CELL;
    const cuts: number[] = [];
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [a, b] = [ring[j]!, ring[i]!];
        if (a[1] > y !== b[1] > y) cuts.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const from = Math.max(0, Math.ceil((cuts[k]! - g.e) / CELL - 0.5));
      const to = Math.min(g.size, Math.ceil((cuts[k + 1]! - g.e) / CELL - 0.5));
      if (to > from) g.on.fill(on, row * g.size + from, row * g.size + to);
    }
  }
}
function collar(g: Greenside): void {
  const wide = COLLAR / CELL;
  const was = g.on.slice();
  for (let i = 0; i < was.length; i++) {
    if (was[i] !== GREEN) continue;
    for (let dy = -wide; dy <= wide; dy++) for (let dx = -wide; dx <= wide; dx++) if (was[i + dy * g.size + dx]! < MOWN) g.on[i + dy * g.size + dx] = MOWN;
  }
}
/** Mapped creeks are a line with no width. */
function wet(g: Greenside, line: XY[]): void {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL);
    for (let k = 0; k <= steps; k++) {
      const p = cell(g, a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps);
      for (const q of [p, p - 1, p + 1, p - g.size, p + g.size]) if (p >= 0 && q >= 0 && q < g.on.length) g.on[q] = WET;
    }
  }
}

/** −1 off the edge. */
function cell(g: Greenside, e: number, n: number): number {
  const x = Math.floor((e - g.e) / CELL);
  const y = Math.floor((g.n - n) / CELL);
  return x < 0 || y < 0 || x >= g.size || y >= g.size ? -1 : y * g.size + x;
}
export function whatIsAt(g: Greenside, e: number, n: number): On {
  const i = cell(g, e, n);
  return i < 0 ? ROUGH : (g.on[i] as On);
}
/** Whether any of the green is within so many metres. */
export function nearGreen(g: Greenside, e: number, n: number, within: number): boolean {
  for (let y = -within; y <= within; y++) for (let x = -within; x <= within; x++) if (x * x + y * y <= within * within && whatIsAt(g, e + x, n + y) === GREEN) return true;
  return false;
}
export const heightAt = (g: Greenside, e: number, n: number): number => (g.terrain ? sampleTerrain(g.terrain, 'ground', e, n) : NaN);
/** Metres of tree or building, 0 where there is none or no telling. */
export const treeAt = (g: Greenside, e: number, n: number): number => (g.terrain ? sampleTerrain(g.terrain, 'canopy', e, n) || 0 : 0);

/** Half the smallest slope the survey can be trusted with counts for nothing, and from there up to all of it counts more and more. */
const TRUST = 0.015;
function look(g: Greenside, i: number): void {
  const e = g.e + ((i % g.size) + 0.5) * CELL;
  const n = g.n - (Math.floor(i / g.size) + 0.5) * CELL;
  let [de, dn] = [NaN, NaN];
  const s = g.slope;
  if (s) {
    const x = Math.floor((e - s.originE) / s.stepM);
    const y = Math.floor((s.originN - n) / s.stepM);
    if (x >= 0 && y >= 0 && x < s.width && y < s.height) [de, dn] = [s.east[y * s.width + x]!, s.north[y * s.width + x]!];
  }
  if (Number.isNaN(de) && g.terrain) {
    de = (heightAt(g, e + 1.5, n) - heightAt(g, e - 1.5, n)) / 3;
    dn = (heightAt(g, e, n + 1.5) - heightAt(g, e, n - 1.5)) / 3;
  }
  const pct = Math.hypot(de, dn);
  const share = Number.isNaN(pct) || !pct ? 0 : Math.min(1, Math.max(0, (2 * pct) / TRUST - 1));
  g.east[i] = share && de * share;
  g.north[i] = share && dn * share;
}

/** How steeply the ground climbs along `ue`, `un`. 0 where it isn't known. */
export function riseAt(g: Greenside, e: number, n: number, ue: number, un: number): number {
  const i = cell(g, e, n);
  if (i < 0) return 0;
  if (Number.isNaN(g.east[i]!)) look(g, i);
  return g.east[i]! * ue + g.north[i]! * un;
}

const PULL = 9.81;
/** A rolling ball gets this much of the pull down a slope. */
const ROLLING = (5 / 7) * PULL;
/** How fast each kind of ground slows a ball, m/s². A green at 0.65 is a middling one for a club: a ball rolled off a stimpmeter goes 2.6 m. */
const SLOWS: Record<Firmness, [rough: number, plain: number, mown: number, green: number]> = {
  soft: [4.5, 2.6, 1.9, 0.8],
  normal: [4, 2.1, 1.5, 0.65],
  firm: [3.4, 1.6, 1.1, 0.53],
};
/** And how much of its speed it keeps when it comes down there and not on the green. */
const SOFTENS = [0.55, 0.8, 0.9, 1, 0, 0] as const;

export interface Rest {
  e: number;
  n: number;
  on: On;
  ranM: number;
}
/** Lets a ball go at `speed` along `ue`, `un` and says where it stops. Sand and water stop it dead. */
export function letRoll(g: Greenside, e: number, n: number, ue: number, un: number, speed: number): Rest {
  const slows = SLOWS[g.firmness];
  let on = whatIsAt(g, e, n);
  let [ve, vn] = [ue * speed * SOFTENS[on], un * speed * SOFTENS[on]];
  let ran = 0;
  for (let i = 0; i < 400 && on < SAND; i++) {
    const v = Math.hypot(ve, vn);
    const c = cell(g, e, n);
    if (c < 0) break;
    if (Number.isNaN(g.east[c]!)) look(g, c);
    const [pe, pn] = [-ROLLING * g.east[c]!, -ROLLING * g.north[c]!];
    if (v < 0.12 && Math.hypot(pe, pn) <= slows[on as 0 | 1 | 2 | 3]) break;
    const dt = Math.min(0.12, 0.3 / Math.max(v, 0.12));
    const slow = Math.min(v, slows[on as 0 | 1 | 2 | 3] * dt) / (v || 1);
    ve += pe * dt - ve * slow;
    vn += pn * dt - vn * slow;
    e += ve * dt;
    n += vn * dt;
    ran += Math.hypot(ve, vn) * dt;
    on = whatIsAt(g, e, n);
  }
  return { e, n, on, ranM: ran };
}
