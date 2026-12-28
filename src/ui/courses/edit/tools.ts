/** What each drawing tool asks for, and what it saves. Pure: the screen only shows it and passes on the spot under the cross. */
import {
  circle, closeRing, cornersOf, crosses, openRing, outline, placeFor, round, SAME_SPOT_M, save, sizeM, tangled, tidy, type Plan,
} from '../../../course/draw.ts';
import type { Change, Course, TeeColour } from '../../../course/mine.ts';
import type { CourseFeature, FeatureKind, Hole } from '../../../course/types.ts';
import { distanceM, localFrame, type LngLat } from '../../../geo/geo.ts';
import { alike, capital, greenEdit, holeName, nameOf, partOf, type Part } from './about.ts';

export type Tool =
  | { do: 'tee'; name: string; colour: TeeColour | null }
  | { do: 'start' | 'middle' | 'front' | 'back' }
  /** A new hole: the tee, then the green. */
  | { do: 'hole'; number: number | null }
  /** The bends in a hole line. */
  | { do: 'line' }
  | { do: 'outline' | 'round'; kind: FeatureKind }
  | { do: 'reshape'; kind: FeatureKind; id: string };
export interface Draft {
  tool: Tool;
  /** The hole it is for. */
  hole: string | null;
  /** Placed so far, for tools that need more than one. */
  points: LngLat[];
  /** Taken back, so they can be put in again. */
  undone: LngLat[];
  /** The point being moved, where there is something to move already. */
  picked: number | null;
}
export const draftOf = (tool: Tool, hole: string | null): Draft => ({ tool, hole, points: [], undone: [], picked: null });

type GreenSpots = Extract<Change, { field: 'green' }>['value'];
export type Outcome =
  /** Not finished yet. */
  | { draft: Draft; said?: string }
  | { plan: Plan; label: string; hole: string | null; draft: Draft | null }
  /** Refused, and why. */
  | { no: string };

export const holeOf = (course: Pick<Course, 'pack'>, id: string | null): Hole | null => course.pack.holes.find((h) => h.id === id) ?? null;
const featureOf = (course: Course, id: string): CourseFeature | undefined => course.pack.features.find((x) => x.id === id);
const CROSSED = 'That would make the outline cross over itself. Try a different spot, or take back the last point.';
const SAME = 'That’s the same spot as the last one. Move the photo first.';
const SHORTEST_HOLE_M = 30;

/** Tools that change something already there, one point at a time. */
export const movesPoints = (t: Tool): boolean => t.do === 'line' || t.do === 'reshape';
/** The points such a tool works on, as they are now. */
export function pointsOf(course: Course, d: Draft): { points: LngLat[]; closed: boolean } {
  if (d.tool.do === 'line') return { points: holeOf(course, d.hole)?.line ?? [], closed: false };
  if (d.tool.do === 'reshape') {
    const g = featureOf(course, d.tool.id)?.geometry;
    return { points: g ? cornersOf(g) : [], closed: g?.type === 'Polygon' };
  }
  return { points: d.points, closed: false };
}

/** The list to come back to when a tool is done. */
export const partFor = (t: Tool): Part | null =>
  t.do === 'tee' || t.do === 'start' ? 'tee' : t.do === 'middle' || t.do === 'front' || t.do === 'back' ? 'green' : 'kind' in t ? partOf(t.kind) : null;

export interface Words {
  title: string;
  hint: string;
  /** The big button. */
  action: string;
}
export function wordsFor(course: Course, d: Draft): Words {
  const t = d.tool;
  const kind = 'kind' in t ? nameOf(t.kind) : '';
  const the = kind === 'out of bounds' ? 'the ground that is out of bounds' : `the ${kind}`;
  switch (t.do) {
    case 'tee':
      return { title: `${t.name} tee`, hint: 'Put the cross on the middle of the tee.', action: 'Place here' };
    case 'start':
      return { title: 'Start of the hole', hint: 'Put the cross where the hole starts, on the tee it is measured from.', action: 'Place here' };
    case 'middle':
      return { title: 'Middle of the green', hint: 'Put the cross on the middle of the green.', action: 'Place here' };
    case 'front':
      return { title: 'Front of the green', hint: 'Put the cross on the edge you reach first.', action: 'Place here' };
    case 'back':
      return { title: 'Back of the green', hint: 'Put the cross on the edge furthest from the tee.', action: 'Place here' };
    case 'hole':
      return d.points.length
        ? { title: `${t.number === null ? 'New hole' : `Hole ${t.number}`}: green`, hint: 'Now put the cross on the middle of the green.', action: 'Green is here' }
        : { title: `${t.number === null ? 'New hole' : `Hole ${t.number}`}: tee`, hint: 'Tap the photo near the tee, then move it until the cross is on the tee.', action: 'Tee is here' };
    case 'round':
      return d.points.length
        ? { title: `New ${kind}`, hint: `Now put the cross on the edge of ${the}.`, action: 'Edge is here' }
        : { title: `New ${kind}`, hint: `Tap the photo near ${the}, then put the cross on its middle.`, action: 'Middle is here' };
    case 'outline': {
      const n = d.points.length;
      return {
        title: `New ${kind}`,
        hint: n === 0 ? `Put the cross on the edge of ${the}.` : n < 3 ? 'Go around the edge, one point at a time.' : 'Keep going around, or press Finish to join it up.',
        action: `Place point ${n + 1}`,
      };
    }
    case 'line':
    case 'reshape': {
      const { points } = pointsOf(course, d);
      const what = t.do === 'line' ? 'Hole line' : capital(kind);
      if (d.picked === null) return { title: what, hint: 'Tap a dot to pick it up, or add a new one under the cross.', action: t.do === 'line' ? 'Add a bend here' : 'Add a point here' };
      return { title: what, hint: `${pointName(d, points.length)}. Move the photo until the cross is where it should be.`, action: 'Put it here' };
    }
  }
}
export function pointName(d: Draft, count: number): string {
  const i = d.picked ?? 0;
  if (d.tool.do === 'line') return i === 0 ? 'Start of the hole' : i === count - 1 ? 'Middle of the green' : `Bend ${i} of ${count - 2}`;
  return `Point ${i + 1} of ${count}`;
}

/** Whether a spot is on the side of the middle of the green that the hole is played from. */
function isShort(hole: Hole, middle: LngLat, p: LngLat): boolean {
  const f = localFrame(middle);
  const [bx, by] = f.toXY(hole.line[hole.line.length - 2] ?? hole.line[0]!);
  const [x, y] = f.toXY(p);
  return x * bx + y * by > 0;
}
/** The edges the player set, as long as they still fit round a middle that has moved. Otherwise the front could be further than the middle. */
function edgesFor(hole: Hole, own: GreenSpots | null, middle: LngLat): Pick<GreenSpots, 'front' | 'back'> {
  const near = own !== null && distanceM(own.centre, middle) < 15;
  return {
    front: near && own.front && isShort(hole, middle, own.front) ? own.front : null,
    back: near && own.back && !isShort(hole, middle, own.back) ? own.back : null,
  };
}

/** The player pressed the big button with the cross on `spot`. `accuracyM` is given when they are standing on it. */
export function place(course: Course, d: Draft, spot: LngLat, accuracyM: number | null, newId: () => string): Outcome {
  const at = round(spot);
  const t = d.tool;
  const hole = holeOf(course, d.hole);
  const done = (plan: Plan, label: string): Outcome => ({ plan, label, hole: d.hole, draft: null });
  switch (t.do) {
    case 'hole': {
      const tee = d.points[0];
      if (!tee) return { draft: { ...d, points: [at], undone: [] }, said: 'Tee placed. Now the green' };
      if (distanceM(tee, at) < SHORTEST_HOLE_M) return { no: 'That’s too close to the tee to be the green.' };
      const id = `user:${newId()}`;
      return { plan: save({ field: 'hole', target: id, value: { number: t.number, line: [tee, at] } }), label: `${holeName(t)} added`, hole: id, draft: null };
    }
    case 'round': {
      const middle = d.points[0];
      if (!middle) return { draft: { ...d, points: [at], undone: [] }, said: 'Middle placed. Now the edge' };
      if (distanceM(middle, at) < 0.5) return { no: 'That’s the same spot as the middle. Move the photo first.' };
      return done(outline(`user:${newId()}`, t.kind, circle(middle, at)), `${capital(nameOf(t.kind))} added`);
    }
    case 'outline': {
      const points = [...d.points, at];
      const last = d.points[d.points.length - 1];
      if (last && distanceM(last, at) < SAME_SPOT_M) return { no: SAME };
      if (crosses(points, false, points.length - 1)) return { no: CROSSED };
      return { draft: { ...d, points, undone: [] }, said: `Point ${points.length} placed` };
    }
    case 'reshape':
    case 'line':
      return movePoint(course, d, at);
    default:
      break;
  }
  if (!hole) return { no: 'That hole has gone from the map.' };
  const old = greenEdit(course, hole.id);
  const own = old?.value ?? null;
  const target = old?.target ?? hole.id;
  switch (t.do) {
    case 'tee':
      return done(save({ field: 'tee', target: hole.id, key: t.name.toLowerCase(), value: { name: t.name, colour: t.colour, point: at, accuracyM } }), `${t.name} tee placed`);
    case 'start':
      if (distanceM(at, hole.green.centre) < SHORTEST_HOLE_M) return { no: 'That’s too close to the green to be the tee.' };
      return done(save({ field: 'line', target: hole.id, value: [at, ...hole.line.slice(1)] }), 'Start of the hole moved');
    case 'middle': {
      if (distanceM(at, hole.line[0]!) < SHORTEST_HOLE_M) return { no: 'That’s too close to the tee to be the green.' };
      return done(save({ field: 'green', target, value: { centre: at, ...edgesFor(hole, own, at) } }), 'Middle of the green moved');
    }
    case 'front':
    case 'back': {
      const nearer = isShort(hole, hole.green.centre, at);
      if (t.do === 'front' && !nearer) return { no: 'That’s past the middle of the green. The front is the side nearest the tee.' };
      if (t.do === 'back' && nearer) return { no: 'That’s short of the middle of the green. The back is the side furthest from the tee.' };
      const value = { centre: own?.centre ?? round(hole.green.centre), front: own?.front ?? null, back: own?.back ?? null, [t.do]: at };
      return done(save({ field: 'green', target, value }), `${capital(t.do)} of the green placed`);
    }
  }
}

/** Joins up an outline. */
export function finish(d: Draft, newId: () => string): Outcome {
  const t = d.tool;
  if (t.do !== 'outline' || d.points.length < 3) return { no: 'An outline needs at least three points.' };
  if (tangled(d.points)) return { no: 'Joining the last point to the first would cross over the outline. Take back a point, or add one to go around.' };
  if (sizeM(d.points)[1] < 0.5) return { no: 'Those points are all in a line, so there is no shape to fill in.' };
  return { plan: outline(`user:${newId()}`, t.kind, tidy(d.points, true)), label: `${capital(nameOf(t.kind))} added`, hole: d.hole, draft: null };
}

/** Saves changed points of a hole line or an outline. */
function savePoints(course: Course, d: Draft, points: LngLat[], label: string): Outcome {
  const done = (plan: Plan): Outcome => ({ plan, label, hole: d.hole, draft: { ...d, picked: null } });
  const t = d.tool;
  if (t.do === 'line') {
    const hole = holeOf(course, d.hole);
    if (!hole) return { no: 'That hole has gone from the map.' };
    const end = points[points.length - 1]!;
    // The line ends at the green, so moving its end moves the middle of the green.
    const moved = distanceM(end, hole.line[hole.line.length - 1]!) > 0.05;
    const old = greenEdit(course, hole.id);
    const green = { centre: end, ...edgesFor({ ...hole, line: points }, old?.value ?? null, end) };
    const lines = [hole, ...alike(course, hole)].map((h): Change => ({ field: 'line', target: h.id, value: points }));
    return done(save(...lines, ...(moved ? [{ field: 'green', target: old?.target ?? hole.id, value: green } as const] : [])));
  }
  const old = t.do === 'reshape' ? featureOf(course, t.id) : undefined;
  if (!old || t.do !== 'reshape') return { no: 'That shape has gone from the map.' };
  if (old.geometry.type === 'Polygon') return done(outline(old.id, old.kind, points, old));
  if (old.geometry.type === 'LineString') return done(save({ field: 'shape', target: old.id, value: { kind: old.kind, geometry: { type: 'LineString', coordinates: points }, ...(old.name !== undefined && { name: old.name }) } }));
  return done(save({ field: 'shape', target: old.id, value: { kind: old.kind, geometry: { type: 'Point', coordinates: points[0]! }, ...(old.name !== undefined && { name: old.name }) } }));
}

function movePoint(course: Course, d: Draft, at: LngLat): Outcome {
  const { points, closed } = pointsOf(course, d);
  if (!points.length) return { no: 'That has gone from the map.' };
  const line = d.tool.do === 'line';
  const adding = d.picked === null;
  const i = d.picked ?? placeFor(points, closed, at);
  const next = adding ? [...points.slice(0, i), at, ...points.slice(i)] : points.map((p, k) => (k === i ? at : p));
  if (next.some((p, k) => k !== i && distanceM(p, at) < SAME_SPOT_M)) return { no: 'There’s already a point there.' };
  if (crosses(next, closed, i)) return { no: line ? 'That would make the hole line cross over itself.' : CROSSED.replace(', or take back the last point', '') };
  if (line && distanceM(next[0]!, next[next.length - 1]!) < SHORTEST_HOLE_M) return { no: 'That puts the tee and the green too close together.' };
  return savePoints(course, d, next, adding ? (line ? 'Bend added' : 'Point added') : line ? 'Hole line changed' : 'Point moved');
}

/** Whether the picked point can go. The tee, the green and the last three corners can't. */
export function canRemove(course: Course, d: Draft): boolean {
  const { points, closed } = pointsOf(course, d);
  if (d.picked === null) return false;
  return d.tool.do === 'line' ? d.picked > 0 && d.picked < points.length - 1 : points.length > (closed ? 3 : 2);
}
export function removePoint(course: Course, d: Draft): Outcome {
  const { points, closed } = pointsOf(course, d);
  if (!canRemove(course, d)) return { no: 'That point has to stay.' };
  const next = points.filter((_, i) => i !== d.picked);
  if (closed && crosses(next, true, d.picked! % next.length)) return { no: 'Without that point the outline would cross over itself.' };
  return savePoints(course, d, next, d.tool.do === 'line' ? 'Bend removed' : 'Point removed');
}
export function straighten(course: Course, d: Draft): Outcome {
  const { points } = pointsOf(course, d);
  return points.length < 3 ? { no: 'It’s already straight.' } : savePoints(course, d, [points[0]!, points[points.length - 1]!], 'Hole line straightened');
}

/** The shape as it will be if the player presses the button now. */
export function preview(course: Course, d: Draft, cross: LngLat | null): { line: LngLat[]; closed: boolean; bad: boolean } {
  const t = d.tool;
  if (t.do === 'round') return d.points[0] && cross ? { line: circle(d.points[0], cross, 32), closed: true, bad: false } : { line: [], closed: false, bad: false };
  if (t.do === 'hole') return { line: cross ? [...d.points, cross] : d.points, closed: false, bad: false };
  if (t.do === 'outline') {
    const line = cross && d.points.length ? [...d.points, cross] : d.points;
    return { line, closed: line.length > 2, bad: line.length > 2 && crosses(line, false, line.length - 1) };
  }
  if (movesPoints(t)) {
    const { points, closed } = pointsOf(course, d);
    if (d.picked === null || !cross) return { line: points, closed, bad: false };
    const line = points.map((p, i) => (i === d.picked ? cross : p));
    return { line, closed, bad: crosses(line, closed, d.picked) };
  }
  return { line: [], closed: false, bad: false };
}
export const ringFor = (p: { line: LngLat[]; closed: boolean }): LngLat[] => (p.closed ? closeRing(openRing(p.line)) : p.line);
