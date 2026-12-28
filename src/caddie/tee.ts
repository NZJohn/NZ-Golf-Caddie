/**
 * What a tee shot has to deal with: what it must carry, and how far it can go before the fairway runs out. These are
 * distances off the map and nothing else, so a competition can show them.
 */
import type { Course } from '../course/mine.ts';
import type { Hole } from '../course/types.ts';
import { dist, distanceM, distToPolygon, localFrame, pointInPolygon, type LngLat, type Polygon, type XY } from '../geo/geo.ts';
import type { Units } from '../ui/units.ts';
import { hazardsAhead, type Hazard } from './hazards.ts';

export interface TeeFacts {
  /** On the line or close beside it, and near enough to matter, nearest first. */
  hazards: Hazard[];
  /** Where the fairway starts and stops along the line. Null when this hole has none on the map, or the line misses it. */
  fairway: {
    fromM: number;
    toM: number;
    /** It carries on to the green, or past anything they can hit, so it doesn't run out. */
    goesOn: boolean;
    /** What is waiting just past the end. */
    then: Hazard['kind'] | null;
  } | null;
  fairwayMapped: boolean;
  bunkersMapped: boolean;
  waterMapped: boolean;
}

/** A path, a creek or a gap in the drawing this long doesn't end a fairway. */
const GAP = 20;
/** Shorter than this is a corner of one. */
const LEAST = 25;
/** The line stays on a fairway while either side of it, this far off, is. */
const EITHER_SIDE = 6;
/** The end of the fairway this near the green is only its apron. */
const APRON = 35;
/** How close beside the line something has to be. */
const CLOSE = 18;
/** Something beside the line in the first part of the shot is flown over. */
const EARLY = 0.45;
/** Behind the green, further back than this is out of the way. */
const BEHIND = 30;

/** `reachM` is how far the longest club goes. What is well past that is for the next shot. */
export function teeFacts(course: Course, hole: Hole, from: LngLat, target: LngLat, reachM: number): TeeFacts {
  const f = localFrame(from);
  const [tx, ty] = f.toXY(target);
  const targetM = Math.hypot(tx, ty) || 1;
  const [ux, uy] = [tx / targetM, ty / targetM];
  const on = (m: number, right = 0): XY => [ux * m + uy * right, uy * m - ux * right];
  const shape = (id: string | null): Polygon<XY> | null => {
    const g = id === null ? undefined : course.pack.features.find((x) => x.id === id)?.geometry;
    return g?.type === 'Polygon' ? g.coordinates.map((r) => r.map(f.toXY)) : null;
  };
  const far = Math.max(reachM, targetM) + 60;
  const ahead = hazardsAhead(course, from, f.toLngLat(on(far - 40)));
  const last = distanceM(target, hole.green.centre) < 30 ? targetM + BEHIND : Infinity;
  const hazards = ahead.list.filter((h) => h.reachM < Math.min(reachM + 25, last) && (h.side === 'across' ? h.carryM > 30 : h.offM <= CLOSE && h.carryM > EARLY * Math.min(reachM, targetM)));

  const mown = hole.fairwayIds.map(shape).filter((p) => p !== null);
  const facts = { hazards, fairway: null, fairwayMapped: mown.length > 0, bunkersMapped: ahead.bunkersMapped, waterMapped: ahead.waterMapped };
  const mownAt = (m: number): boolean => {
    const at = (right: number) => mown.some((p) => pointInPolygon(on(m, right), p));
    return at(0) || (at(-EITHER_SIDE) && at(EITHER_SIDE));
  };
  const parts: { fromM: number; toM: number }[] = [];
  for (let m = 0; m <= far; m++) {
    if (!mownAt(m)) continue;
    const part = parts.at(-1);
    if (part && m - part.toM <= GAP) part.toM = m;
    else parts.push({ fromM: m, toM: m });
  }
  const long = parts.filter((p) => p.toM - p.fromM >= LEAST);
  const part = long.findLast((p) => p.fromM <= Math.min(targetM, reachM)) ?? long[0];
  if (!part) return facts;
  const green = shape(hole.green.featureId);
  const end = on(part.toM);
  const goesOn = part.toM >= far - 1 || (green ? distToPolygon(end, green) : dist(end, f.toXY(hole.green.centre)) - 12) <= APRON;
  const then = ahead.list.find((h) => (h.side === 'across' || h.offM <= 10) && h.reachM > part.toM - 12 && h.reachM < part.toM + 25)?.kind ?? null;
  return { ...facts, fairway: { ...part, goesOn, then } };
}

const NAMES = { bunker: 'bunker', water: 'water' } as const;
/** Each one as a label and a distance. Never "no bunkers": the map may have missed some. */
export function teeWords(t: TeeFacts, reachM: number, u: Units): [label: string, distance: string][] {
  const rows = t.hazards.map((h): [string, string] => {
    const [from, to] = [u.show(h.reachM), u.show(h.carryM)];
    const what = h.count > 1 && h.kind === 'bunker' ? `${h.count} bunkers` : NAMES[h.kind];
    if (h.side === 'across') return h.carryM <= reachM ? [`Carry the ${h.count > 1 && h.kind === 'bunker' ? 'bunkers' : what}`, `${to} ${u.short}`] : [`${upper(what)} across, starts at`, `${from} ${u.short}`];
    return [`${upper(what)} ${h.side}`, to - from < 2 ? `${to} ${u.short}` : `${from} to ${to} ${u.short}`];
  });
  if (t.fairway && !t.fairway.goesOn && t.fairway.toM < reachM + 25) rows.push([`Fairway runs out${t.fairway.then ? `, then ${NAMES[t.fairway.then]}` : ''}`, `${u.show(t.fairway.toM)} ${u.short}`]);
  return rows;
}
const upper = (s: string): string => `${s[0]!.toUpperCase()}${s.slice(1)}`;
