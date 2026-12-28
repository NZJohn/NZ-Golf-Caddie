/**
 * What is on the ground around one hole, laid out as a grid the caddie can look things up in thousands of times a second.
 * Made once for a hole and sent to the background worker once. Every simulated shot is judged against it.
 */
import type { Course } from '../course/mine.ts';
import type { Terrain } from '../course/terrain.ts';
import type { CourseFeature, CoursePack, Hole } from '../course/types.ts';
import type { Ground } from '../flight/physics.ts';
import { boxOf, localFrame, nearestOnLine, type LngLat, type LocalFrame, type XY } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';

/** Where a ball can finish. The order is the number kept in the grid. */
export const SURFACES = ['rough', 'fairway', 'green', 'tee', 'bunker', 'water', 'trees', 'out', 'path', 'building'] as const;
export type Surface = (typeof SURFACES)[number];
/**
 * The same as numbers, for reading the grid. Written out, because an object made from `SURFACES` is the same kind to a browser as
 * the chances made from it later, and the numbers in those made it throw away everything it had tuned to this one.
 */
export const ON: Record<Surface, number> = { rough: 0, fairway: 1, green: 2, tee: 3, bunker: 4, water: 5, trees: 6, out: 7, path: 8, building: 9 };

export interface Scene {
  /** Changes when the hole, the course or the player's changes to it do. */
  key: string;
  /** The grid's south-west corner is at `west`, `south` metres from here. Rows run north, columns east, true north up. */
  origin: LngLat;
  west: number;
  south: number;
  stepM: number;
  columns: number;
  rows: number;
  /**
   * 'rough' is also any grass the map says nothing about, so look at `known.fairways` before calling it rough. 'out' is past the
   * course's own edge on the map as well as anywhere marked out of bounds, and scrub counts as trees.
   */
  surface: Uint8Array;
  /** Metres above sea level. Null without laser heights. Gaps in the survey carry on level, so there are none in here. */
  ground: Float32Array | null;
  /** Height of trees and buildings above the ground, from the laser. Null without it. */
  canopy: Float32Array | null;
  /** Tee to green, and the middle of the green, in metres from `origin`. */
  line: XY[];
  green: XY;
  /** What the map or the survey can and can't say here. Nothing may be claimed about what isn't known. */
  known: {
    fairways: boolean;
    bunkers: boolean;
    water: boolean;
    /** Marked as out of bounds. The edge of the course is only where its outline was drawn. */
    outOfBounds: boolean;
    trees: 'laser' | 'map' | 'none';
    greenOutline: boolean;
    /** Year of the survey the trees come from. They have grown or been felled since. */
    treesFrom: string | null;
    /** The survey has real trees close in front of a tee, and they were taken out: see `clearWayOut`. */
    treesLeftOut?: boolean;
  };
}

/** Room round the hole for a bad drive. */
const MARGIN = 75;
/** A very long hole on a slant would take too much memory at a metre. */
const MOST_CELLS = 420_000;
/** Anything lower is a bush, a fence or a mower. */
export const TREE_M = 2;
/** Estimates, for things drawn as a line or a spot. */
const HALF_WIDTHS = { stream: 1.2, path: 1.2, treeRow: 3, tree: 3 };
/** The outline of some courses cuts a corner off a hole, so this near to a hole is never off the course. */
const ON_COURSE = 40;
const EDGE = 5;
const WET = new Set(['water', 'water_hazard', 'lateral_water_hazard', 'stream']);

/** The grid around a hole: its line, tees and green with room on every side for a bad shot. Null for a hole with no line. */
export function buildScene(course: Course, terrain: Terrain | null, holeId: string): Scene | null {
  const { pack } = course;
  const hole = pack.holes.find((h) => h.id === holeId);
  if (!hole || hole.line.length < 2) return null;
  const origin = hole.line[0]!;
  const f = localFrame(origin);
  const line = hole.line.map(f.toXY);
  const green = f.toXY(hole.green.centre);
  const box = boxOf([...line, green, ...(course.teeSpots[hole.id] ?? []).map((t) => f.toXY(t.point))]);
  const west = Math.floor(box.minX - MARGIN);
  const south = Math.floor(box.minY - MARGIN);
  const [wide, tall] = [box.maxX + MARGIN - west, box.maxY + MARGIN - south];
  const stepM = Math.max(1, Math.sqrt((wide * tall) / MOST_CELLS));
  const grid: Grid = { west, south, stepM, columns: Math.ceil(wide / stepM), rows: Math.ceil(tall / stepM) };
  const laser = terrain?.meta.ground.source === 'lidar-1m' ? terrain : null;
  const ground = laser && heights(laser, grid, f, line[0]!, green);
  const canopy = terrain?.canopy ? trees(terrain, grid, f) : null;
  const leftOut = canopy !== null && clearWayOut(canopy, grid, line, (course.teeSpots[hole.id] ?? []).map((t) => f.toXY(t.point)));
  const surface = paint(pack, grid, f, canopy);
  const has = (...kinds: string[]) => pack.features.some((x) => kinds.includes(x.kind));
  return {
    key: keyOf(course, terrain, holeId),
    origin, ...grid, surface, ground, canopy, line, green,
    known: {
      fairways: fairwaysKnown(pack, hole),
      bunkers: has('bunker'),
      water: has(...WET),
      outOfBounds: has('out_of_bounds'),
      trees: canopy ? 'laser' : has('wood', 'tree', 'tree_row') ? 'map' : 'none',
      greenOutline: pack.features.some((x) => x.id === hole.green.featureId && x.geometry.type === 'Polygon'),
      treesFrom: canopy ? years(terrain!.meta.canopy?.surveys ?? []) : null,
      ...(leftOut && { treesLeftOut: true }),
    },
  };
}

function keyOf(course: Course, terrain: Terrain | null, holeId: string): string {
  const last = Math.max(0, ...course.edits.map((e) => e.updatedAt));
  return [course.id, holeId, course.pack.builtAt, course.edits.length, last, terrain ? terrain.meta.file || 'heights' : 'level'].join('|');
}
/** "2021", or "2020–2025" where a survey took years or several were joined. */
function years(surveys: string[]): string | null {
  const all = surveys.flatMap((s) => s.match(/\b(?:19|20)\d\d\b/g) ?? []).map(Number);
  if (!all.length) return null;
  const [a, b] = [Math.min(...all), Math.max(...all)];
  return a === b ? String(a) : `${a}–${b}`;
}
/** A short hole often has no fairway to draw, so there it goes by whether the others do. */
function fairwaysKnown(pack: CoursePack, hole: Hole): boolean {
  if (hole.fairwayIds.length) return true;
  if ((hole.par.value ?? 0) > 3 || hole.lineLengthM > 230) return false;
  const long = pack.holes.filter((h) => h.lineLengthM > 230);
  return long.length > 0 && long.filter((h) => h.fairwayIds.length).length > long.length / 2;
}

// ---- Making the grid ----

type Grid = Pick<Scene, 'west' | 'south' | 'stepM' | 'columns' | 'rows'>;

/** Fills whole rows inside an outline, so holes in a polygon stay out of it. */
function fill(out: Uint8Array, g: Grid, rings: XY[][], value: number): void {
  const box = boxOf(rings[0]!);
  const top = Math.min(g.rows - 1, Math.floor((box.maxY - g.south) / g.stepM));
  const cuts: number[] = [];
  for (let row = Math.max(0, Math.floor((box.minY - g.south) / g.stepM)); row <= top; row++) {
    const y = g.south + (row + 0.5) * g.stepM;
    cuts.length = 0;
    for (const r of rings) {
      for (let i = 1; i < r.length; i++) {
        const [a, b] = [r[i - 1]!, r[i]!];
        if (a[1] > y !== b[1] > y) cuts.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) span(out, g, row, cuts[k]!, cuts[k + 1]!, value);
  }
}
function span(out: Uint8Array, g: Grid, row: number, from: number, to: number, value: number): void {
  const a = Math.max(0, Math.ceil((from - g.west) / g.stepM - 0.5));
  const b = Math.min(g.columns, Math.ceil((to - g.west) / g.stepM - 0.5));
  if (b > a) out.fill(value, row * g.columns + a, row * g.columns + b);
}
function disc(out: Uint8Array, g: Grid, [x, y]: XY, r: number, value: number): void {
  const top = Math.min(g.rows - 1, Math.floor((y + r - g.south) / g.stepM));
  for (let row = Math.max(0, Math.floor((y - r - g.south) / g.stepM)); row <= top; row++) {
    const up = g.south + (row + 0.5) * g.stepM - y;
    const half = r * r - up * up;
    if (half > 0) span(out, g, row, x - Math.sqrt(half), x + Math.sqrt(half), value);
  }
}
function stroke(out: Uint8Array, g: Grid, line: XY[], r: number, value: number): void {
  const [e, n] = [g.west + g.columns * g.stepM + r, g.south + g.rows * g.stepM + r];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    if (Math.max(a[0], b[0]) < g.west - r || Math.max(a[1], b[1]) < g.south - r || Math.min(a[0], b[0]) > e || Math.min(a[1], b[1]) > n) continue;
    const parts = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(0.5, r / 3)));
    for (let k = 0; k <= parts; k++) {
      const p: XY = [a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts];
      if (p[0] > g.west - r && p[0] < e && p[1] > g.south - r && p[1] < n) disc(out, g, p, r, value);
    }
  }
}

function paint(pack: CoursePack, g: Grid, f: LocalFrame, canopy: Float32Array | null): Uint8Array {
  const out = new Uint8Array(g.columns * g.rows);
  const near = shapesNear(pack, g, f);
  const draw = (value: Surface, r: number, ...kinds: string[]) => {
    for (const s of near) {
      if (!kinds.includes(s.kind)) continue;
      if (s.type === 'Polygon') fill(out, g, s.rings, ON[value]);
      else if (s.type === 'LineString') stroke(out, g, s.rings[0]!, r, ON[value]);
      else disc(out, g, s.rings[0]![0]!, r, ON[value]);
    }
  };
  if (pack.boundary.length) {
    out.fill(ON.out);
    for (const poly of pack.boundary) {
      const rings = poly.map((r) => r.map(f.toXY));
      fill(out, g, rings, ON.rough);
      for (const r of rings) stroke(out, g, r, EDGE, ON.rough);
    }
    for (const h of pack.holes) {
      stroke(out, g, h.line.map(f.toXY), ON_COURSE, ON.rough);
      disc(out, g, f.toXY(h.green.centre), ON_COURSE, ON.rough);
    }
  }
  const course = out.slice();
  draw('trees', HALF_WIDTHS.tree, 'wood');
  if (canopy) thin(out, g, canopy);
  else {
    draw('trees', HALF_WIDTHS.tree, 'tree');
    draw('trees', HALF_WIDTHS.treeRow, 'tree_row');
  }
  draw('trees', 0, 'scrub');
  draw('path', HALF_WIDTHS.path, 'path', 'cart_track');
  draw('fairway', 0, 'fairway');
  if (canopy) for (let i = 0; i < out.length; i++) if (canopy[i]! >= TREE_M && out[i] !== ON.out) out[i] = ON.trees;
  draw('out', 0, 'out_of_bounds');
  draw('tee', 0, 'tee');
  draw('green', 0, 'green');
  draw('bunker', 0, 'bunker');
  draw('water', HALF_WIDTHS.stream, ...WET);
  draw('building', 3, 'building', 'clubhouse');
  // A wood, a path or a building goes on past the edge of the course, and the course doesn't. With no laser, the wood is all that says there are trees there.
  for (let i = 0; i < out.length; i++) if (course[i] === ON.out && (out[i] === ON.rough || out[i] === ON.path || out[i] === ON.building || (canopy && out[i] === ON.trees))) out[i] = ON.out;
  return out;
}

/** Woods are often drawn roughly. Where the laser saw no trees for metres around, there is only grass. */
const PATCH = 8;
function thin(out: Uint8Array, g: Grid, canopy: Float32Array): void {
  const across = Math.ceil(g.columns / PATCH);
  const count = new Uint8Array(across * Math.ceil(g.rows / PATCH));
  const patch = (i: number) => Math.floor(Math.floor(i / g.columns) / PATCH) * across + Math.floor((i % g.columns) / PATCH);
  for (let i = 0; i < canopy.length; i++) if (canopy[i]! >= TREE_M) count[patch(i)]!++;
  for (let i = 0; i < out.length; i++) if (out[i] === ON.trees && count[patch(i)]! < 4) out[i] = ON.rough;
}

interface Shape {
  kind: CourseFeature['kind'];
  type: CourseFeature['geometry']['type'];
  rings: XY[][];
}
function shapesNear(pack: CoursePack, g: Grid, f: LocalFrame): Shape[] {
  const [w, s] = f.toLngLat([g.west, g.south]);
  const [e, n] = f.toLngLat([g.west + g.columns * g.stepM, g.south + g.rows * g.stepM]);
  const out: Shape[] = [];
  for (const { kind, geometry: q } of pack.features) {
    const rings = q.type === 'Polygon' ? q.coordinates : q.type === 'LineString' ? [q.coordinates] : [[q.coordinates]];
    if (!rings[0]?.length) continue;
    const box = boxOf(rings[0]);
    if (box.maxX < w || box.minX > e || box.maxY < s || box.minY > n) continue;
    out.push({ kind, type: q.type, rings: rings.map((r) => r.map(f.toXY)) });
  }
  return out;
}

/** The survey's own grid is a little turned from true north, and over one hole a straight sum gets it right to a centimetre. */
function onSurvey(t: Terrain, g: Grid, f: LocalFrame): { col: number; row: number; perX: XY; perY: XY } {
  const at = (x: number, y: number): XY => {
    const [e, n] = toNZTM(f.toLngLat([x, y]));
    return [(e - t.meta.originE) / t.meta.resolutionM, (t.meta.originN - n) / t.meta.resolutionM];
  };
  const [w, h] = [g.columns * g.stepM, g.rows * g.stepM];
  const a = at(g.west, g.south);
  const b = at(g.west + w, g.south);
  const c = at(g.west, g.south + h);
  const perX: XY = [(b[0] - a[0]) / g.columns, (b[1] - a[1]) / g.columns];
  const perY: XY = [(c[0] - a[0]) / g.rows, (c[1] - a[1]) / g.rows];
  return { col: a[0] + (perX[0] + perY[0]) / 2, row: a[1] + (perX[1] + perY[1]) / 2, perX, perY };
}
function heights(t: Terrain, g: Grid, f: LocalFrame, tee: XY, green: XY): Float32Array | null {
  const { col, row, perX, perY } = onSurvey(t, g, f);
  const { width: w, height: h } = t.meta;
  const src = t.ground;
  const out = new Float32Array(g.columns * g.rows);
  for (let j = 0, k = 0; j < g.rows; j++) {
    for (let i = 0; i < g.columns; i++, k++) {
      const x = col + i * perX[0] + j * perY[0] - 0.5;
      const y = row + i * perX[1] + j * perY[1] - 0.5;
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) {
        out[k] = NaN;
        continue;
      }
      const [fx, fy, q] = [x - x0, y - y0, y0 * w + x0];
      out[k] = (src[q]! * (1 - fx) + src[q + 1]! * fx) * (1 - fy) + (src[q + w]! * (1 - fx) + src[q + w + 1]! * fx) * fy;
    }
  }
  // Heights that miss the tee or the green can't say how the hole climbs.
  if ([tee, green].some((p) => Number.isNaN(out[cellIn(g, p[0], p[1])]!))) return null;
  carryOn(out, g);
  return out;
}
/** Gaps, and anywhere past the edge of the survey, are level with the nearest height known. */
function carryOn(h: Float32Array, g: Grid): void {
  const { columns: w, rows } = g;
  const empty: number[] = [];
  for (let j = 0; j < rows; j++) {
    const start = j * w;
    let last = NaN;
    let gaps = false;
    for (let i = start; i < start + w; i++) {
      if (Number.isNaN(h[i]!)) gaps = true;
      else last = h[i]!;
      h[i] = last;
    }
    if (Number.isNaN(last)) empty.push(j);
    else if (gaps) for (let i = start + w - 2; i >= start; i--) if (Number.isNaN(h[i]!)) h[i] = h[i + 1]!;
  }
  for (const j of empty) if (j > 0 && !Number.isNaN(h[(j - 1) * w]!)) h.copyWithin(j * w, (j - 1) * w, j * w);
  for (const j of empty.reverse()) if (Number.isNaN(h[j * w]!)) h.copyWithin(j * w, (j + 1) * w, (j + 2) * w);
}
function trees(t: Terrain, g: Grid, f: LocalFrame): Float32Array {
  const { col, row, perX, perY } = onSurvey(t, g, f);
  const { width: w, height: h } = t.meta;
  const out = new Float32Array(g.columns * g.rows);
  for (let j = 0, k = 0; j < g.rows; j++) {
    for (let i = 0; i < g.columns; i++, k++) {
      const x = Math.floor(col + i * perX[0] + j * perY[0]);
      const y = Math.floor(row + i * perX[1] + j * perY[1]);
      const v = x < 0 || y < 0 || x >= w || y >= h ? 0 : t.canopy![y * w + x]!;
      out[k] = v > 0 ? v : 0; // a gap in the survey is over water, nearly always
    }
  }
  return out;
}

/** Metres in front of a tee, and to each side of the way out from it. */
export const WAY_OUT = { long: 80, wide: 12 };
/** Taking out this much of what is this tall is worth telling them: about one tree, and not a hedge. */
const A_TREE = { tallM: 4, areaM2: 50 };
/**
 * Nobody builds a tee behind a tree. What the survey saw this near in front of one, on the line of the hole, has gone since, or
 * the markers aren't quite where the map has them. Left in, it would have the caddie hit a wedge off a long hole. True if there
 * was enough of it to tell them.
 */
function clearWayOut(canopy: Float32Array, g: Grid, line: XY[], tees: XY[]): boolean {
  let area = 0;
  let [left, out] = [WAY_OUT.long, line.at(-1)!];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d >= left) {
      out = [a[0] + ((b[0] - a[0]) * left) / d, a[1] + ((b[1] - a[1]) * left) / d];
      break;
    }
    left -= d;
  }
  for (const from of [line[0]!, ...tees]) {
    const box = boxOf([from, out]);
    const r = WAY_OUT.wide;
    for (let row = Math.max(0, Math.floor((box.minY - r - g.south) / g.stepM)); row < Math.min(g.rows, (box.maxY + r - g.south) / g.stepM); row++)
      for (let col = Math.max(0, Math.floor((box.minX - r - g.west) / g.stepM)); col < Math.min(g.columns, (box.maxX + r - g.west) / g.stepM); col++)
        if (nearestOnLine([g.west + (col + 0.5) * g.stepM, g.south + (row + 0.5) * g.stepM], [from, out]).distance <= r) {
          if (canopy[row * g.columns + col]! >= A_TREE.tallM) area += g.stepM * g.stepM;
          canopy[row * g.columns + col] = 0;
        }
  }
  return area > A_TREE.areaM2;
}

// ---- Reading it ----

const cellIn = (g: Grid, x: number, y: number): number => {
  const i = Math.floor((x - g.west) / g.stepM);
  const j = Math.floor((y - g.south) / g.stepM);
  return i < 0 || j < 0 || i >= g.columns || j >= g.rows ? -1 : j * g.columns + i;
};
/** Which square of the grid a place is in, metres east and north of `origin`. −1 is off the grid. */
export const cellAt = (s: Scene, x: number, y: number): number => cellIn(s, x, y);
/** What is off the grid, as a number: more of the same where the edge of the grid is off the course, and otherwise grass nobody has looked at. */
export function beyond(s: Scene, x: number, y: number): number {
  const i = Math.max(0, Math.min(s.columns - 1, Math.floor((x - s.west) / s.stepM)));
  const j = Math.max(0, Math.min(s.rows - 1, Math.floor((y - s.south) / s.stepM)));
  return s.surface[j * s.columns + i] === ON.out ? ON.out : ON.rough;
}
/** What the map has at a place. Null is off the grid. */
export function surfaceAt(s: Scene, p: LngLat): Surface | null {
  const [x, y] = localFrame(s.origin).toXY(p);
  const i = cellIn(s, x, y);
  return i < 0 ? null : SURFACES[s.surface[i]!]!;
}
/** Smooth height above the sea, metres east and north of `origin`. 0 everywhere without laser heights. */
export function heightAt(s: Scene, x: number, y: number): number {
  const h = s.ground;
  if (!h) return 0;
  const u = Math.max(0, Math.min(s.columns - 1.001, (x - s.west) / s.stepM - 0.5));
  const v = Math.max(0, Math.min(s.rows - 1.001, (y - s.south) / s.stepM - 0.5));
  // Asked hundreds of thousands of times for one shot, so nothing here makes a list.
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fu = u - i;
  const fv = v - j;
  const w = s.columns;
  const k = j * w + i;
  return (h[k]! * (1 - fu) + h[k + 1]! * fu) * (1 - fv) + (h[k + w]! * (1 - fu) + h[k + w + 1]! * fu) * fv;
}
/** How high trees stand over the ground there. 0 is none known of. */
export function canopyAt(s: Scene, x: number, y: number): number {
  if (!s.canopy) return 0;
  const i = cellIn(s, x, y);
  return i < 0 ? 0 : s.canopy[i]!;
}

/** Metres in front of the ball where a bank doesn't stop it, as in `shot.ts`: the position isn't good enough to say. */
const CLEAR_START = 15;
/** The ground as the flight engine wants it: metres along a compass line and to the right of it, heights from the ball. */
export function groundAlong(s: Scene, from: XY, bearingDeg: number): Ground {
  const a = (bearingDeg * Math.PI) / 180;
  const [ux, uy] = [Math.sin(a), Math.cos(a)];
  const base = heightAt(s, from[0], from[1]);
  return (x, y) => {
    const h = heightAt(s, from[0] + x * ux + y * uy, from[1] + x * uy - y * ux) - base;
    return x < CLEAR_START ? Math.min(0, h) : h;
  };
}
