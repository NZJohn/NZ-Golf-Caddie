/**
 * Bunkers and water near the line of a shot: how far to reach each, and to be past it. Distances only, so a competition
 * can show them. Only what is on the map is here, which is not everything that is on the course.
 */
import type { Course } from '../course/mine.ts';
import { dist, localFrame, pointInPolygon, type LngLat, type XY } from '../geo/geo.ts';

export interface Hazard {
  /** The first one's id, where several run together. */
  id: string;
  kind: 'bunker' | 'water';
  /** How many run together: bunkers in a row on one side are one thing to stay short of. */
  count: number;
  /** Straight from the ball to where it starts, and to where it ends. */
  reachM: number;
  carryM: number;
  side: 'left' | 'right' | 'across';
  /** From the line to the nearest part of it. 0 when it is across. */
  offM: number;
}
export interface HazardsAhead {
  /** Nearest first. */
  list: Hazard[];
  /** False when the course has none on its map at all, and nothing can be said about them. */
  bunkersMapped: boolean;
  waterMapped: boolean;
}

/** How far to either side counts. A shot further off line than this has other troubles. */
const WIDE = 30;
/** And past the target. */
const PAST = 40;
/** The edge of a hazard isn't square to the line, so the nearest and furthest parts of it in a strip this wide each way are what count. */
const STRIP = 4;
const TOGETHER = 8;
/** What crosses the line does so at a slant, so this near to where it does is all one thing. */
const SLANT = 30;
const WATER = new Set(['water', 'water_hazard', 'lateral_water_hazard', 'stream']);

export function hazardsAhead({ pack }: Course, from: LngLat, target: LngLat): HazardsAhead {
  const f = localFrame(from);
  const [tx, ty] = f.toXY(target);
  const length = Math.hypot(tx, ty);
  const out: HazardsAhead = { list: [], bunkersMapped: false, waterMapped: false };
  /** Metres along the line, then to the right of it. */
  const turn = (p: LngLat): XY => {
    const [x, y] = f.toXY(p);
    return [(x * tx + y * ty) / length, (x * ty - y * tx) / length];
  };
  const found: Hazard[] = [];
  for (const { id, kind: k, geometry: g } of pack.features) {
    const kind = k === 'bunker' ? 'bunker' : WATER.has(k) ? 'water' : null;
    if (!kind || g.type === 'Point') continue;
    out[kind === 'bunker' ? 'bunkersMapped' : 'waterMapped'] = true;
    if (length < 1) continue;
    const shape = g.type === 'Polygon' ? g.coordinates.map((r) => r.map(turn)) : [g.coordinates.map(turn)];
    if (g.type === 'Polygon' && pointInPolygon([0, 0], shape)) continue; // the ball is in it
    for (const h of along(shape, g.type === 'Polygon', length + PAST)) found.push({ id, kind, count: 1, ...h });
  }
  out.list = together(found.sort((a, b) => a.reachM - b.reachM));
  return out;
}

type Where = Pick<Hazard, 'reachM' | 'carryM' | 'side' | 'offM'>;
/** One shape can cross the line twice, as a creek does, and that is two things to carry. */
function along(shape: XY[][], filled: boolean, far: number): Where[] {
  const near = shape.flatMap((r) => bits(r)).filter(([x, y]) => x > 0 && x < far && Math.abs(y) <= WIDE);
  const over: [from: number, to: number][] = [];
  const at = shape.flatMap(crossings).sort((a, b) => a - b);
  for (let i = 0; i < at.length; i += filled ? 2 : 1) over.push([at[i]!, filled ? (at[i + 1] ?? at[i]!) : at[i]!]);
  const ahead = over.filter(([a, b]) => b > 0 && a < far);
  if (ahead.length) {
    const wide = ahead.map(([a, b]) => {
      const strip = near.flatMap(([x, y]) => (Math.abs(y) <= STRIP && x > a - 12 && x < b + 12 ? [Math.hypot(x, y)] : []));
      return [Math.max(0, Math.min(a, ...strip)), Math.max(b, ...strip)] as [number, number];
    });
    const joined: [number, number][] = [];
    for (const w of wide) {
      const last = joined.at(-1);
      if (last && w[0] - last[1] < TOGETHER) last[1] = Math.max(last[1], w[1]);
      else joined.push(w);
    }
    // A lake can run beside the line for a long way before it crosses, or after.
    const ends = [0, ...ahead.flat(), Infinity];
    const alongside = ends.flatMap((start, i) => {
      const end = ends[i + 1]!;
      return i % 2 ? [] : [-1, 1].map((side) => near.filter(([x, y]) => x > start && x < end && y * side > 0)).filter((p) => p.some(([x]) => x > (i && start + SLANT) && x < end - SLANT));
    });
    return [...joined.map(([reachM, carryM]): Where => ({ reachM, carryM, side: 'across', offM: 0 })), ...alongside.map(beside)];
  }
  return near.length ? [beside(near)] : [];
}
function beside(near: XY[]): Where {
  const how = near.map((p) => dist([0, 0], p));
  const offM = Math.min(...near.map(([, y]) => Math.abs(y)));
  const right = near.reduce((sum, [, y]) => sum + y, 0) > 0;
  return { reachM: Math.min(...how), carryM: Math.max(...how), side: right ? 'right' : 'left', offM };
}
/** Points along an outline no more than 2 m apart, so that a long straight bank isn't only its two ends. */
function bits(line: XY[]): XY[] {
  const out: XY[] = [];
  for (let i = 0; i < line.length; i++) {
    const [a, b] = [line[i]!, line[i + 1]];
    out.push(a);
    if (!b || (Math.min(a[0], b[0]) > 1000 && Math.min(Math.abs(a[1]), Math.abs(b[1])) > 1000)) continue;
    const n = Math.min(500, Math.ceil(dist(a, b) / 2));
    for (let k = 1; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}
/** Where an outline goes over the line of play, metres along it. */
function crossings(line: XY[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    if (a[1] > 0 !== b[1] > 0) out.push(a[0] + ((b[0] - a[0]) * a[1]) / (a[1] - b[1]));
  }
  return out;
}
/** Joins what runs together on one side. A creek is often drawn in several pieces. */
function together(list: Hazard[]): Hazard[] {
  const out: Hazard[] = [];
  for (const h of list) {
    const last = out.findLast((o) => o.kind === h.kind && o.side === h.side);
    if (last && h.reachM - last.carryM < TOGETHER) {
      last.carryM = Math.max(last.carryM, h.carryM);
      last.offM = Math.min(last.offM, h.offM);
      last.count++;
    } else out.push({ ...h });
  }
  return out;
}
