/**
 * How a green slopes, from the 1 m laser survey heights. Pure: metres and percent.
 *
 * The heights are smoothed with a bell curve of 1.5 m either way, then the tilt is read off. Doing both
 * at once, by laying a weighted flat plate on the heights around each spot, gives the same answer
 * and stays right beside a gap in the survey, where plain smoothing would flatten the ground.
 */
import { bearing, boxOf, dist, distanceM, distToPolygon, polygonArea, type LngLat, type Polygon, type XY } from '../geo/geo.ts';
import { fromNZTM, toNZTM } from '../geo/nztm.ts';
import type { Course } from './mine.ts';
import type { Terrain } from './terrain.ts';
import type { Hole } from './types.ts';

export const SMOOTHING_M = 1.5;
const REACH = 3 * SMOOTHING_M;
/**
 * Heights just outside the green count in full, then fade out by this far. Any more, and the bank of
 * a bunker beside the green reads as a cliff along its edge.
 */
const FADE_FROM_M = 0.5;
const FADE_TO_M = 2;
/** Less than this much of the usual evidence around a spot, and it counts as not surveyed. */
const ENOUGH = 0.6;

/** Tilt below this is lost in the survey's own unevenness. See DECISIONS.md. */
export const TOO_SMALL_PCT = 1.5;
/** Where one band ends and the next starts, in percent. The first is "flat, or too small to tell". */
export const BAND_EDGES = [TOO_SMALL_PCT, 3, 5, 7] as const;
export const bandOf = (pct: number): number => {
  let b = 0;
  while (b < BAND_EDGES.length && pct >= BAND_EDGES[b]!) b++;
  return b;
};

/** Fine grid over one green, row by row from its north-west corner, in EPSG:2193 like the terrain. */
export interface GreenSlope {
  originE: number;
  originN: number;
  stepM: number;
  width: number;
  height: number;
  /** Rise in metres for each metre east, and for each metre north. NaN where there are no heights. */
  east: Float32Array;
  north: Float32Array;
  /** Percent. Also worked out just outside the outline, so a picture can be cut cleanly along it. */
  slope: Float32Array;
  /** Smoothed height, metres NZVD2016. */
  level: Float32Array;
  /** 1 inside the outline. */
  inside: Uint8Array;
  outline: Polygon<XY>;
  /** Share of the green with heights. */
  covered: number;
}

/** Fine enough to draw smooth edges, since the smoothed ground hardly bends in this distance. */
const STEP_M = 0.5;
/** The biggest South Island green is 3,100 m². Something far bigger is a slip of the finger, and would stall the phone. */
const TOO_BIG_M2 = 10_000;

/** Null when there aren't the heights to show it. */
export function greenSlope(outline: Polygon<LngLat>, terrain: Terrain): GreenSlope | null {
  if (terrain.meta.ground.source !== 'lidar-1m' || !outline[0] || outline[0].length < 4) return null;
  const poly = outline.map((r) => r.map(toNZTM));
  const box = boxOf(poly[0]!);
  const w = box.maxX - box.minX + 2;
  const h = box.maxY - box.minY + 2;
  const area = polygonArea(poly);
  if (!(area > 1 && area < TOO_BIG_M2)) return null;
  const stepM = STEP_M;
  const width = Math.ceil(w / stepM);
  const height = Math.ceil(h / stepM);
  const originE = box.minX - 1;
  const originN = box.maxY + 1;
  const { east, north, level } = tilt(terrain, poly, originE, originN, stepM, width, height);

  const n = width * height;
  const slope = new Float32Array(n);
  const inside = within(poly, originE, originN, stepM, width, height);
  let cells = 0;
  let known = 0;
  for (let i = 0; i < n; i++) {
    slope[i] = 100 * Math.hypot(east[i]!, north[i]!);
    if (!inside[i]) continue;
    cells++;
    if (!Number.isNaN(slope[i]!)) known++;
  }
  if (known < cells / 2 || known === 0) return null;
  return { originE, originN, stepM, width, height, east, north, slope, level, inside, outline: poly, covered: known / cells };
}

/** Which cells of a grid have their middle inside the outline, a row at a time. */
function within(poly: Polygon<XY>, originE: number, originN: number, step: number, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const n = originN - (y + 0.5) * step;
    const cuts: number[] = [];
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [e1, n1] = ring[j]!;
        const [e2, n2] = ring[i]!;
        if (n1 > n !== n2 > n) cuts.push(e1 + ((n - n1) * (e2 - e1)) / (n2 - n1));
      }
    }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const from = Math.max(0, Math.ceil((cuts[k]! - originE) / step - 0.5));
      const to = Math.min(width - 1, Math.ceil((cuts[k + 1]! - originE) / step - 0.5) - 1);
      if (to >= from) out.fill(1, y * width + from, y * width + to + 1);
    }
  }
  return out;
}
function toEdge([x, y]: XY, poly: Polygon<XY>): number {
  let best = Infinity;
  for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[j]!;
      const dx = ring[i]![0] - ax;
      const dy = ring[i]![1] - ay;
      const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, (x - ax - k * dx) ** 2 + (y - ay - k * dy) ** 2);
    }
  }
  return Math.sqrt(best);
}

/**
 * The weighted plate at every point of a fine grid. The bell curve splits into an east part and a
 * north part, so sums are made along each row of heights first and then across the rows.
 */
function tilt(t: Terrain, poly: Polygon<XY>, originE: number, originN: number, step: number, width: number, height: number) {
  const { originE: tE, originN: tN, resolutionM: r, width: tw, height: th } = t.meta;
  // Rows run north to south, so a cell's centre is half a cell south of its top edge.
  const row0 = Math.max(0, Math.floor((tN - originN - REACH) / r));
  const row1 = Math.min(th - 1, Math.ceil((tN - (originN - height * step) + REACH) / r));
  const col0 = Math.max(0, Math.floor((originE - REACH - tE) / r));
  const col1 = Math.min(tw - 1, Math.ceil((originE + width * step + REACH - tE) / r));
  const rows = Math.max(0, row1 - row0 + 1);
  const cols = Math.max(0, col1 - col0 + 1);
  const trust = new Float64Array(rows * cols);
  const z = new Float64Array(rows * cols);
  // Heights are worked with as differences from one near the green, to keep all their digits.
  let base = NaN;
  const inside = within(poly, tE + col0 * r, tN - row0 * r, r, cols, rows);
  for (let i = 0; i < z.length; i++) {
    const row = row0 + Math.floor(i / cols);
    const col = col0 + (i % cols);
    const away = inside[i] ? 0 : toEdge([tE + (col + 0.5) * r, tN - (row + 0.5) * r], poly);
    trust[i] = Math.max(0, Math.min(1, (FADE_TO_M - away) / (FADE_TO_M - FADE_FROM_M)));
    const v = t.ground[row * tw + col]!;
    if (Number.isNaN(base)) base = v;
    z[i] = v - base;
  }
  const bell = (d: number): number => Math.exp((-d * d) / (2 * SMOOTHING_M * SMOOTHING_M));

  const PARTS = 6;
  const sums = new Float64Array(rows * width * PARTS);
  for (let x = 0; x < width; x++) {
    const e = originE + (x + 0.5) * step;
    const c0 = Math.max(0, Math.ceil((e - REACH - tE) / r - 0.5) - col0);
    const c1 = Math.min(cols - 1, Math.floor((e + REACH - tE) / r - 0.5) - col0);
    for (let c = c0; c <= c1; c++) {
      const d = tE + (col0 + c + 0.5) * r - e;
      const k = bell(d);
      for (let y = 0; y < rows; y++) {
        const w = k * trust[y * cols + c]!;
        if (w === 0) continue;
        const a = (y * width + x) * PARTS;
        sums[a + 5]! += w;
        const h = z[y * cols + c]!;
        if (Number.isNaN(h)) continue;
        sums[a]! += w;
        sums[a + 1]! += w * d;
        sums[a + 2]! += w * d * d;
        sums[a + 3]! += w * h;
        sums[a + 4]! += w * d * h;
      }
    }
  }

  const n = width * height;
  const east = new Float32Array(n).fill(NaN);
  const north = new Float32Array(n).fill(NaN);
  const level = new Float32Array(n).fill(NaN);
  for (let j = 0; j < height; j++) {
    const nn = originN - (j + 0.5) * step;
    const y0 = Math.max(0, Math.ceil((tN - nn - REACH) / r - 0.5) - row0);
    const y1 = Math.min(rows - 1, Math.floor((tN - nn + REACH) / r - 0.5) - row0);
    for (let x = 0; x < width; x++) {
      let s = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0, sz = 0, szx = 0, szy = 0, hoped = 0;
      for (let y = y0; y <= y1; y++) {
        const d = tN - (row0 + y + 0.5) * r - nn;
        const k = bell(d);
        const a = (y * width + x) * PARTS;
        const m0 = sums[a]!, m1 = sums[a + 1]!, z0 = sums[a + 3]!;
        s += k * m0;
        sx += k * m1;
        sxx += k * sums[a + 2]!;
        sy += k * d * m0;
        sxy += k * d * m1;
        syy += k * d * d * m0;
        sz += k * z0;
        szx += k * sums[a + 4]!;
        szy += k * d * z0;
        hoped += k * sums[a + 5]!;
      }
      if (!(s > 0) || s < ENOUGH * hoped) continue;
      // Centre the sums, then solve two equations for the two tilts.
      const cxx = sxx - (sx * sx) / s, cyy = syy - (sy * sy) / s, cxy = sxy - (sx * sy) / s;
      const czx = szx - (sx * sz) / s, czy = szy - (sy * sz) / s;
      const det = cxx * cyy - cxy * cxy;
      if (!(det > 0.05 * s * s)) continue; // too thin a sliver to lay a plate on
      const i = j * width + x;
      const gx = (czx * cyy - czy * cxy) / det;
      const gy = (czy * cxx - czx * cxy) / det;
      east[i] = gx;
      north[i] = gy;
      level[i] = base + (sz - gx * sx - gy * sy) / s;
    }
  }
  return { east, north, level };
}

/**
 * Signs that this wasn't a green yet when the survey plane flew over: how far each height sits from
 * those 2 m either side of it, and how much of the green was under trees or buildings.
 */
export function groundCheck(outline: Polygon<LngLat>, t: Terrain): { roughM: number; treed: number } {
  const poly = outline.map((r) => r.map(toNZTM));
  const { originE: tE, originN: tN, resolutionM: r, width: tw, height: th } = t.meta;
  const box = boxOf(poly[0] ?? []);
  const bumps: number[] = [];
  let cells = 0;
  let treed = 0;
  const [r0, r1] = [Math.max(2, Math.floor((tN - box.maxY) / r)), Math.min(th - 2, Math.ceil((tN - box.minY) / r))];
  const [c0, c1] = [Math.max(2, Math.floor((box.minX - tE) / r)), Math.min(tw - 2, Math.ceil((box.maxX - tE) / r))];
  if (r1 <= r0 || c1 <= c0) return { roughM: NaN, treed: 0 };
  const inside = within(poly, tE + c0 * r, tN - r0 * r, r, c1 - c0, r1 - r0);
  for (let row = r0; row < r1; row++) {
    for (let c = c0; c < c1; c++) {
      if (!inside[(row - r0) * (c1 - c0) + c - c0]) continue;
      const i = row * tw + c;
      cells++;
      if (t.canopy && t.canopy[i]! > 1.5) treed++;
      const bump = Math.abs(t.ground[i]! - (t.ground[i - 2]! + t.ground[i + 2]! + t.ground[i - 2 * tw]! + t.ground[i + 2 * tw]!) / 4);
      if (!Number.isNaN(bump)) bumps.push(bump);
    }
  }
  bumps.sort((a, b) => a - b);
  return { roughM: bumps[bumps.length >> 1] ?? NaN, treed: cells ? treed / cells : 0 };
}
/** Mown greens come out at 0.01 m, and only 1 in 2,000 South Island greens is over 0.04. */
const ROUGH_M = 0.05;
const TREED = 0.3;

const spot = (g: GreenSlope, i: number): XY => [g.originE + ((i % g.width) + 0.5) * g.stepM, g.originN - (Math.floor(i / g.width) + 0.5) * g.stepM];
/** About one point to the square metre, which is as much as the survey knows. */
function points(g: GreenSlope): number[] {
  const step = Math.round(1 / g.stepM);
  const out: number[] = [];
  for (let y = step >> 1; y < g.height; y += step) {
    for (let x = step >> 1; x < g.width; x += step) {
      const i = y * g.width + x;
      if (g.inside[i] && !Number.isNaN(g.slope[i]!)) out.push(i);
    }
  }
  return out;
}

const [T, R, B, L] = [0, 1, 2, 3] as const;
/** How an outline crosses a square, by which corners are steep: 1 top left, 2 top right, 4 bottom right, 8 bottom left. The steep side is on the left. */
const CUTS: Record<number, [from: number, to: number]> = {
  1: [L, T], 2: [T, R], 3: [L, R], 4: [R, B], 6: [T, B], 7: [L, B], 8: [B, L], 9: [B, T], 11: [B, R], 12: [R, L], 13: [R, T], 14: [T, L],
};
/**
 * The outlines, in EPSG:2193, of everywhere at least this steep. Filled by the even-odd rule, and
 * reaching past the edge of the green, so cut them to its outline. `null` gives the parts with no heights.
 */
export function steeperThan(g: GreenSlope, pct: number | null): XY[][] {
  if (pct === null && g.covered === 1) return [];
  // One more row and column all round, always below, so every outline closes.
  const w = g.width + 2;
  const h = g.height + 2;
  const v = new Float32Array(w * h).fill(-1);
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      const s = g.slope[y * g.width + x]!;
      v[(y + 1) * w + x + 1] = pct === null ? (Number.isNaN(s) ? 1 : 0) : Number.isNaN(s) ? -1 : s;
    }
  }
  const t = pct ?? 0.5;
  // Every crossing sits on one side of one square. Sides are numbered: even runs east, odd runs south.
  const next = new Map<number, number>();
  for (let y = 0; y + 1 < h; y++) {
    for (let x = 0; x + 1 < w; x++) {
      const i = y * w + x;
      const [a, b, c, d] = [v[i]!, v[i + 1]!, v[i + w + 1]!, v[i + w]!];
      const code = (a >= t ? 1 : 0) | (b >= t ? 2 : 0) | (c >= t ? 4 : 0) | (d >= t ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const [top, right, bottom, left] = [2 * i, 2 * (i + 1) + 1, 2 * (i + w), 2 * i + 1];
      const side = [top, right, bottom, left];
      const go = (from: number, to: number) => next.set(side[from]!, side[to]!);
      const joined = (a + b + c + d) / 4 >= t;
      for (const [from, to] of code === 5 ? (joined ? [[R, T], [L, B]] : [[L, T], [R, B]]) : code === 10 ? (joined ? [[T, L], [B, R]] : [[T, R], [B, L]]) : [CUTS[code]!]) go(from!, to!);
    }
  }
  const place = (side: number): XY => {
    const i = side >> 1;
    const j = side % 2 ? i + w : i + 1;
    const f = (t - v[i]!) / (v[j]! - v[i]!);
    const x = (i % w) - 0.5 + (side % 2 ? 0 : f);
    const y = Math.floor(i / w) - 0.5 + (side % 2 ? f : 0);
    return [g.originE + x * g.stepM, g.originN - y * g.stepM];
  };
  const out: XY[][] = [];
  while (next.size) {
    const start = next.keys().next().value!;
    const ring: XY[] = [];
    for (let at: number | undefined = start; at !== undefined; ) {
      ring.push(place(at));
      const to: number | undefined = next.get(at);
      next.delete(at);
      at = to;
    }
    if (ring.length > 3) out.push(ring);
  }
  return out;
}

/** The way a player faces coming up to the green: a grid bearing in degrees. */
export function approach(hole: Hole): number {
  const { front, back, centre } = hole.green;
  if (front && back && distanceM(front, back) > 3) return bearing(toNZTM(front), toNZTM(back));
  const c = toNZTM(centre);
  const from = hole.line.map(toNZTM).findLast((p) => dist(p, c) > 20) ?? toNZTM(hole.line[0] ?? centre);
  return bearing(from, c);
}

export interface Arrow {
  at: XY;
  /** Which way is down: a grid bearing in degrees. */
  downhill: number;
  pct: number;
  band: number;
}
/**
 * One arrow for each square of a net laid along the approach, each the average over its square.
 * Below TOO_SMALL_PCT the direction can't be trusted, so those are for a dot and not an arrow.
 */
export function arrows(g: GreenSlope, spacingM: number, facing: number): Arrow[] {
  const box = boxOf(g.outline[0]!);
  const mid: XY = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
  const a = (facing * Math.PI) / 180;
  const net = new Map<string, { n: number; e: number; y: number; ge: number; gn: number }>();
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      const i = y * g.width + x;
      if (!g.inside[i] || Number.isNaN(g.slope[i]!)) continue;
      const p = spot(g, i);
      const dx = p[0] - mid[0];
      const dy = p[1] - mid[1];
      const key = `${Math.round((dx * Math.cos(a) - dy * Math.sin(a)) / spacingM)},${Math.round((dx * Math.sin(a) + dy * Math.cos(a)) / spacingM)}`;
      const s = net.get(key) ?? { n: 0, e: 0, y: 0, ge: 0, gn: 0 };
      net.set(key, { n: s.n + 1, e: s.e + p[0], y: s.y + p[1], ge: s.ge + g.east[i]!, gn: s.gn + g.north[i]! });
    }
  }
  const whole = (spacingM / g.stepM) ** 2;
  const out: Arrow[] = [];
  for (const s of net.values()) {
    const at: XY = [s.e / s.n, s.y / s.n];
    if (s.n < whole * 0.5 || toEdge(at, g.outline) < 0.36 * spacingM) continue; // it would stick out over the edge
    const pct = (100 * Math.hypot(s.ge, s.gn)) / s.n;
    out.push({ at, downhill: bearing([0, 0], [-s.ge, -s.gn]), pct, band: bandOf(pct) });
  }
  return out;
}

/** Seen by a player walking up to the green. */
export type Place = 'middle' | 'front' | 'back' | 'left' | 'right' | 'front left' | 'front right' | 'back left' | 'back right';
const AROUND: Place[] = ['back', 'back right', 'right', 'front right', 'front', 'front left', 'left', 'back left'];
/** 0 is straight on past the green, 90 is off to the right. */
const side = (deg: number): Place => AROUND[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
const NOWHERE: XY = [0, 0];

export interface Spot {
  at: LngLat;
  place: Place;
  levelM: number;
}
export interface SlopeSummary {
  /** Leaves out the outer 1.5 m, where banks beside the green get in the way. So does `steepPct`. */
  averagePct: number;
  /** Only a twentieth of the green is steeper. */
  steepPct: number;
  steepAt: Place;
  /** Share of the green that is flat, or too close to it to tell. */
  flatShare: number;
  high: Spot;
  low: Spot;
  /** Between the highest and lowest points. */
  dropM: number;
  /** The way the green tips as a whole, `downhill` being a grid bearing. Null when it doesn't tip one way: a dome, a bowl or two halves. */
  fall: { from: Place; to: Place; metres: number; pct: number; downhill: number } | null;
  /** Falls away on every side from the middle, or climbs on every side. */
  shape: 'dome' | 'bowl' | null;
  /** The edge is much steeper than the rest, which is usually the bank beside it. */
  steepEdge: boolean;
}

/** A green that drops less than this from end to end is called level. */
const LEVEL_M = 0.2;

export function summary(g: GreenSlope, facing: number): SlopeSummary {
  const a = (facing * Math.PI) / 180;
  /** Metres to the right and metres on, for someone facing the green. */
  const seen = ([e, n]: XY): XY => [e * Math.cos(a) - n * Math.sin(a), e * Math.sin(a) + n * Math.cos(a)];
  const box = boxOf(g.outline[0]!.map(seen));
  const place = (p: XY): Place => {
    const [x, y] = seen(p);
    const across = (2 * (x - box.minX)) / (box.maxX - box.minX) - 1;
    const on = (2 * (y - box.minY)) / (box.maxY - box.minY) - 1;
    return Math.hypot(across, on) < 0.4 ? 'middle' : side(bearing(NOWHERE, [across, on]));
  };

  const all = points(g).map((i) => ({ p: spot(g, i), pct: g.slope[i]!, level: g.level[i]! }));
  const middle = all.filter((q) => toEdge(q.p, g.outline) > 1.5);
  const main = (middle.length > 20 ? middle : [...all]).sort((p, q) => q.pct - p.pct);
  const steepest = main.slice(0, Math.max(1, Math.round(main.length / 10)));
  const steepPct = steepest[steepest.length >> 1]!.pct;
  const centre: XY = [mean(steepest, (q) => q.p[0]), mean(steepest, (q) => q.p[1])];
  // Steep in two places at once: name the steepest, not the flat spot between them.
  const together = mean(steepest, (q) => dist(q.p, centre)) < 5;
  const edge = all.filter((q) => !middle.includes(q)).sort((p, q) => q.pct - p.pct);

  const byLevel = [...all].sort((p, q) => q.level - p.level);
  const end = (q: (typeof all)[number]): Spot => ({ at: fromNZTM(q.p), place: place(q.p), levelM: q.level });
  const high = end(byLevel[0]!);
  const low = end(byLevel.at(-1)!);

  const dropM = high.levelM - low.levelM;
  // How far down (or up) from the middle the green gets on each of its eight sides.
  const round = (end: Spot): boolean =>
    end.place === 'middle' &&
    AROUND.every((way) => {
      const there = all.filter((q) => place(q.p) === way);
      return there.some((q) => Math.abs(q.level - end.levelM) > dropM / 2);
    });

  const plate = flatPlate(all);
  const to = side(plate.downhill - facing);
  const from = AROUND[(AROUND.indexOf(to) + 4) % 8]!;
  return {
    averagePct: mean(main, (q) => q.pct),
    steepPct,
    steepAt: place(together ? centre : steepest[0]!.p),
    flatShare: all.filter((q) => q.pct < TOO_SMALL_PCT).length / all.length,
    high,
    low,
    dropM,
    fall: plate.explained >= 0.6 && plate.metres >= LEVEL_M ? { from, to, metres: plate.metres, pct: plate.pct, downhill: plate.downhill } : null,
    shape: round(high) ? 'dome' : round(low) ? 'bowl' : null,
    steepEdge: middle.length > 20 && edge.length > 8 && edge[edge.length >> 3]!.pct > Math.max(BAND_EDGES[3], 1.5 * steepPct),
  };
}

const mean = <T>(list: T[], f: (x: T) => number): number => list.reduce((s, x) => s + f(x), 0) / list.length;

/** One flat plate laid over the whole green, and how much of the green's shape it explains (0 to 1). */
function flatPlate(q: { p: XY; level: number }[]): { downhill: number; pct: number; metres: number; explained: number } {
  const [mx, my, mz] = [mean(q, (a) => a.p[0]), mean(q, (a) => a.p[1]), mean(q, (a) => a.level)];
  let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0, zz = 0;
  for (const { p, level } of q) {
    const x = p[0] - mx, y = p[1] - my, z = level - mz;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xz += x * z;
    yz += y * z;
    zz += z * z;
  }
  const det = xx * yy - xy * xy;
  const e = (xz * yy - yz * xy) / det;
  const n = (yz * xx - xz * xy) / det;
  const along = q.map(({ p }) => e * (p[0] - mx) + n * (p[1] - my));
  return {
    downhill: bearing(NOWHERE, [-e, -n]),
    pct: 100 * Math.hypot(e, n),
    metres: Math.max(...along) - Math.min(...along),
    explained: zz > 0 ? (e * xz + n * yz) / zz : 0,
  };
}

const at = (p: Place): string => (p === 'middle' ? 'in the middle' : p === 'left' || p === 'right' ? `on the ${p}` : `at the ${p}`);

/** In plain words. `say` puts a height in the player's units. */
export function slopeWords(s: SlopeSummary, say: (metres: number) => string): string[] {
  const out: string[] = [];
  if (s.dropM < LEVEL_M) out.push(`Close to level, with less than ${say(LEVEL_M)} between its highest and lowest points.`);
  else if (s.fall) out.push(`Falls ${say(s.fall.metres)} from ${s.fall.from} to ${s.fall.to}.`);
  else if (s.shape) out.push(`${s.shape === 'dome' ? 'Highest in the middle and falls away' : 'Lowest in the middle and rises'} on every side, by up to ${say(s.dropM)}.`);
  else if (s.high.place === s.low.place) out.push(`Doesn’t tip one way. ${say(s.dropM)} between its highest and lowest points.`);
  else out.push(`Doesn’t tip one way. Highest ${at(s.high.place)}, lowest ${at(s.low.place)}, with ${say(s.dropM)} between them.`);
  if (s.steepPct < TOO_SMALL_PCT) out.push('Flat, or too close to flat to tell, all over.');
  else {
    const average = s.averagePct < TOO_SMALL_PCT ? `Under ${TOO_SMALL_PCT}%` : `About ${Math.round(s.averagePct)}%`;
    out.push(`${average} on average. Steepest ${at(s.steepAt)}, about ${Math.round(s.steepPct)}%.`);
  }
  if (s.steepEdge) out.push('Dark patches along the edge are usually the bank beside the green.');
  return out;
}

// ---- A whole course ----

/** Only the 1 m laser survey is good enough. */
export const hasSlopes = (course: Course): boolean => course.pack.terrain?.ground.source === 'lidar-1m';

/** "From a laser survey in 2024–2025." One file can join several surveys, and doesn't say where they meet. */
export function surveyWords(course: Course): string {
  const surveys = course.pack.terrain?.ground.surveys ?? [];
  const years = surveys.flatMap((x) => x.match(/\b(?:19|20)\d\d\b/g) ?? []).map(Number);
  if (!years.length) return 'From a laser survey.';
  const [from, to] = [Math.min(...years), Math.max(...years)];
  if (from === to) return `From a laser survey in ${from}.`;
  return surveys.length === 1 ? `From a laser survey in ${from}–${to}.` : `From laser surveys between ${from} and ${to}.`;
}

export type NoSlope = 'no-survey' | 'no-outline' | 'no-heights' | 'older';
export const NO_SLOPE_WORDS: Record<NoSlope, string> = {
  'no-survey': 'No laser survey here, so no slope map.',
  'no-outline': 'This green’s outline isn’t mapped, so its slopes can’t be shown.',
  'no-heights': 'The laser survey missed this green, so its slopes can’t be shown.',
  older: 'The laser survey looks older than this green, so its slopes can’t be shown.',
};

/** The mapped outline, unless the green has since been moved well away from it. */
function outlineOf(course: Course, hole: Hole): Polygon<LngLat> | null {
  const f = course.pack.features.find((x) => x.id === hole.green.featureId);
  if (f?.geometry.type !== 'Polygon') return null;
  const poly = f.geometry.coordinates.map((r) => r.map(toNZTM));
  return distToPolygon(toNZTM(hole.green.centre), poly) < 15 ? f.geometry.coordinates : null;
}

const done = new WeakMap<Terrain, Map<string, GreenSlope | null>>();
const looked = new WeakMap<Terrain, Map<string, boolean>>();
/** Works each green out once, however often the screen asks. */
function remember<T>(store: WeakMap<Terrain, Map<string, T>>, t: Terrain, outline: Polygon<LngLat>, work: () => T): T {
  let mine = store.get(t);
  if (!mine) store.set(t, (mine = new Map()));
  const key = JSON.stringify(outline);
  if (!mine.has(key)) mine.set(key, work());
  return mine.get(key)!;
}
const notYetBuilt = (outline: Polygon<LngLat>, t: Terrain): boolean =>
  remember(looked, t, outline, () => {
    const { roughM, treed } = groundCheck(outline, t);
    return roughM > ROUGH_M || treed > TREED;
  });

/** Two greens that weren't there yet mean the survey is older than the course, and none can be trusted. */
function olderThanCourse(course: Course, t: Terrain): boolean {
  const outlines = new Set(course.pack.holes.map((h) => outlineOf(course, h)).filter((x) => x !== null));
  return [...outlines].filter((o) => notYetBuilt(o, t)).length >= 2;
}

/** One outline's slopes, or why there are none. */
export function slopeOf(course: Course, t: Terrain, outline: Polygon<LngLat> | null): GreenSlope | NoSlope {
  if (!hasSlopes(course)) return 'no-survey';
  if (!outline) return 'no-outline';
  if (notYetBuilt(outline, t) || olderThanCourse(course, t)) return 'older';
  return remember(done, t, outline, () => greenSlope(outline, t)) ?? 'no-heights';
}
export const slopeOfHole = (course: Course, t: Terrain, hole: Hole): GreenSlope | NoSlope => slopeOf(course, t, outlineOf(course, hole));
