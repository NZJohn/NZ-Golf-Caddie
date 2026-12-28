/**
 * What happens to the player's changes when the map behind them is updated. Nothing they did is ever dropped
 * without asking.
 */
import { centroid, distanceM, lineLength, localFrame, pointInPolygon, polygonArea, type LngLat } from '../geo/geo.ts';
import { along } from './link.ts';
import { isMine, mapLine, mapShape, type Change, type Course, type CourseEdit, type Was } from './mine.ts';
import type { CourseFeature, CoursePack, FeatureKind, Geometry, Hole } from './types.ts';

/** The middle of a shape, and how big it is: square metres for an outline, metres for a line. */
export function measure(g: Geometry): { at: LngLat; size: number } {
  if (g.type === 'Point') return { at: g.coordinates, size: 0 };
  const f = localFrame(g.type === 'Polygon' ? g.coordinates[0]![0]! : g.coordinates[0]!);
  if (g.type === 'LineString') {
    const line = g.coordinates.map(f.toXY);
    return { at: f.toLngLat(along(line, 0.5)), size: lineLength(line) };
  }
  const poly = g.coordinates.map((r) => r.map(f.toXY));
  return { at: f.toLngLat(centroid(poly[0]!)), size: polygonArea(poly) };
}

/** How far the map can shift something before it is worth asking about. */
const MOVED = { green: 3, line: 5, shape: 3 } as const;
/** How much bigger or smaller an outline can get. */
const RESIZED = 0.25;

const holeOf = (pack: CoursePack, feature: string): Hole | undefined =>
  pack.holes.find((h) => h.green.featureId === feature || [h.bunkerIds, h.teeIds, h.waterIds, h.fairwayIds].some((l) => l.includes(feature)));

/** What to keep with a change, so that a later map can be compared with this one. */
export function stamp(pack: CoursePack, c: Change): Was {
  const was: Was = { map: pack.osmTimestamp, hole: null, at: null, to: null, size: null };
  if (isMine(c.target)) {
    // Drawn over something already there on purpose, so don't ask about it later.
    const twin = c.field === 'shape' && c.value ? twinShape(pack.features, c.value) : c.field === 'hole' && c.value ? twinHole(pack.holes, c.value) : undefined;
    return twin ? { ...was, at: 'line' in twin ? twin.line[0]! : measure(twin.geometry).at } : was;
  }
  if (c.field === 'shape') {
    const x = pack.features.find((y) => y.id === c.target);
    return x ? { ...was, hole: holeOf(pack, x.id)?.number ?? null, ...measure(x.geometry) } : was;
  }
  const h = pack.holes.find((y) => y.id === c.target);
  return h ? { ...was, hole: h.number, at: h.line[0]!, to: h.green.centre, size: h.lineLengthM } : was;
}

export function resized(a: number, b: number): boolean {
  return Math.abs(a - b) > RESIZED * Math.max(a, b);
}

/** The same thing in this pack, whose id may have changed a little. */
export function locate(pack: CoursePack, e: CourseEdit): Hole | CourseFeature | null {
  const { was } = e;
  if (e.field === 'shape') {
    const x = pack.features.find((y) => y.id === e.target);
    const fits = (y: CourseFeature): boolean => {
      if (!was?.at) return y.id === e.target;
      const m = measure(y.geometry);
      return distanceM(was.at, m.at) <= MOVED.shape && !resized(m.size, was.size ?? m.size);
    };
    if (x && fits(x)) return x;
    // One outline of several, whose order can change.
    return pack.features.find((y) => mapShape(y.id) === mapShape(e.target) && fits(y)) ?? x ?? null;
  }
  const exact = pack.holes.find((h) => h.id === e.target);
  if (exact) return exact;
  // "w1" becomes "w1#3" and "w1#12" when the map learns that a line is played twice, and the other way round.
  const line = pack.holes.filter((h) => mapLine(h.id) === mapLine(e.target));
  const number = Number(e.target.split('#')[1] ?? was?.hole ?? NaN);
  return line.find((h) => h.number === number) ?? (line.length === 1 ? line[0]! : null);
}

/** Whether the map now shows something else than it did when the player changed this, and than what they changed it to. */
export function mapMoved(now: Hole | CourseFeature, e: CourseEdit): boolean {
  const { was } = e;
  if (!was || !was.at) return false;
  const apart = (a: LngLat | null, b: LngLat | null, m: number): boolean => !!a && !!b && distanceM(a, b) > m;
  if ('geometry' in now) {
    if (e.field !== 'shape') return false;
    const m = measure(now.geometry);
    if (!apart(was.at, m.at, MOVED.shape) && !resized(m.size, was.size ?? m.size)) return false;
    if (!e.value) return true;
    const mine = measure(e.value.geometry);
    return apart(mine.at, m.at, MOVED.shape) || resized(mine.size, m.size);
  }
  const start = now.line[0]!;
  const end = now.green.centre;
  const line = apart(was.at, start, MOVED.line) || apart(was.to, end, MOVED.line) || Math.abs((was.size ?? now.lineLengthM) - now.lineLengthM) > MOVED.line;
  switch (e.field) {
    case 'number':
      return now.number !== was.hole && now.number !== e.value;
    case 'green':
      return apart(was.to, end, MOVED.green) && apart(e.value.centre, end, MOVED.green);
    case 'line':
      return line && (apart(e.value[0]!, start, MOVED.line) || apart(e.value.at(-1)!, end, MOVED.line));
    case 'hole':
      return line || now.number !== was.hole;
    default:
      return false; // a tee the player marked is where it is, whatever the map says
  }
}

/** A shape of the same kind in the same place. */
export function twinShape(features: CourseFeature[], mine: { kind: CourseFeature['kind']; geometry: Geometry }): CourseFeature | undefined {
  if (mine.geometry.type !== 'Polygon') return undefined;
  const f = localFrame(mine.geometry.coordinates[0]![0]!);
  const poly = mine.geometry.coordinates.map((r) => r.map(f.toXY));
  const centre = centroid(poly[0]!);
  return features.find((x) => {
    if (x.kind !== mine.kind || x.geometry.type !== 'Polygon' || distanceM(f.origin, x.geometry.coordinates[0]![0]!) > 2000) return false;
    const other = x.geometry.coordinates.map((r) => r.map(f.toXY));
    return pointInPolygon(centroid(other[0]!), poly) || pointInPolygon(centre, other);
  });
}
/** A hole on the map in the same place as one the player added. */
export function twinHole(holes: Hole[], mine: { number: number | null; line: LngLat[] }): Hole | undefined {
  return holes.find((h) => {
    if (h.number !== null && h.number !== mine.number) return false;
    const start = distanceM(h.line[0]!, mine.line[0]!);
    const end = distanceM(h.green.centre, mine.line.at(-1)!);
    return (start < 80 && end < 30) || (h.number !== null && (start < 60 || end < 60));
  });
}

/** Something the player added that the map has gained since. */
export function newTwin(original: CoursePack, e: CourseEdit, edits: CourseEdit[]): Hole | CourseFeature | undefined {
  if (!e.was || e.was.map === original.osmTimestamp || e.was.at || !e.value) return undefined;
  if (e.field === 'shape') return twinShape(original.features, e.value);
  return e.field === 'hole' ? twinHole(original.holes, addedHole(e, edits)!) : undefined;
}
type HoleEdit = Extract<CourseEdit, { field: 'hole' }>;
/** A hole the player added, with the number and the line they gave it after that. */
function addedHole(e: HoleEdit, edits: CourseEdit[]): HoleEdit['value'] {
  const value = e.value && { ...e.value };
  for (const x of edits) {
    if (!value || x.target !== e.target || x.updatedAt < e.updatedAt) continue;
    if (x.field === 'number') value.number = x.value;
    if (x.field === 'line') value.line = x.value;
  }
  return value;
}

// ---- Asking the player ----

export interface Choice {
  label: string;
  /** For `saveEdits`. Saving also records that the player has seen the map as it is now. */
  save: Change[];
  /** For `dropEdits`: ids of changes to let go. */
  drop: string[];
}
export interface Question {
  id: string;
  /** The hole it is about, to open the map there. */
  hole: number | null;
  /** Where to look, if that is known. */
  at: LngLat | null;
  text: string;
  /** Null when there is nothing left to put the change on. */
  mine: Choice | null;
  map: Choice;
  both?: Choice;
}

const THING: Partial<Record<FeatureKind, string>> = {
  green: 'a green', tee: 'a tee', fairway: 'a fairway', bunker: 'a bunker', rough: 'some rough', water: 'some water',
  water_hazard: 'some water', lateral_water_hazard: 'some water', stream: 'a stream', wood: 'some trees', tree: 'a tree',
  tree_row: 'a row of trees', scrub: 'some scrub', building: 'a building', path: 'a path', cart_track: 'a cart track',
  out_of_bounds: 'an out of bounds area', driving_range: 'a driving range', clubhouse: 'a clubhouse',
};
export const kindWords = (k: FeatureKind | undefined): string => (k && THING[k]) ?? 'something';

export const listWords = (l: string[]): string => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
/** The change by itself, without what was saved about it. */
export const bare = (e: CourseEdit): Change => {
  const { id: _, courseId: __, updatedAt: ___, was: ____, ...change } = e;
  return change as Change;
};
const partWords = (e: CourseEdit): string =>
  e.field === 'tee' ? `the ${e.value?.name.toLowerCase() ?? e.key} tee` : e.field === 'number' ? 'its number' : e.field === 'line' ? 'its line' : 'its green';

/** A question for each thing the player changed that the map has moved on from. */
export function orphanChoices(course: Course): Question[] {
  const { original, orphans } = course;
  const out: Question[] = [];
  const gone = new Map<string, CourseEdit[]>();
  for (const e of [...orphans].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (e.field === 'shape') out.push(askShape(course, e));
    else if (isMine(e.target) ? e.field === 'hole' : locate(original, e)) out.push(askHole(course, e));
    else gone.set(e.target, [...(gone.get(e.target) ?? []), e]);
  }
  for (const [target, edits] of gone) out.push(askGone(original, target, edits));
  return out.sort((a, b) => (a.hole ?? 99) - (b.hole ?? 99));
}

function askShape(course: Course, e: Extract<CourseEdit, { field: 'shape' }>): Question {
  const { original } = course;
  const now = isMine(e.target) ? null : (locate(original, e) as CourseFeature | null);
  const hole = holeOf(course.pack, e.target)?.number ?? e.was?.hole ?? null;
  const thing = `${kindWords(e.value?.kind ?? now?.kind)}${hole === null ? '' : ` on hole ${hole}`}`;
  const at = e.value ? measure(e.value.geometry).at : now ? measure(now.geometry).at : null;
  const ask = (text: string, mine: Choice, map: Partial<Choice> = {}): Question => ({
    id: e.id, hole, at, text, mine, map: { label: 'Use the map’s', save: [], drop: [e.id], ...map },
  });
  const keep: Choice = { label: 'Keep mine', save: [bare(e)], drop: [] };
  if (isMine(e.target)) {
    const twin = newTwin(original, e, course.edits)!;
    keep.save.push({ field: 'shape', target: twin.id, value: null });
    return ask(`You drew ${thing}, and now the map has one there too.`, keep);
  }
  if (now) {
    return e.value
      ? ask(`You changed ${thing}, but the map now draws it differently.`, { ...keep, save: [{ ...bare(e), target: now.id } as Change], drop: now.id === e.target ? [] : [e.id] })
      : ask(`You took off ${thing}, but the map has changed it since.`, { ...keep, label: 'Leave it off' }, { label: 'Put it back' });
  }
  const again = e.value && twinShape(original.features, e.value);
  return again
    ? ask(`You changed ${thing}, and the map has drawn it again since.`, { ...keep, save: [{ field: 'shape', target: again.id, value: e.value }], drop: [e.id] })
    : ask(`You changed ${thing}, but it has gone from the map.`, { ...keep, save: [{ field: 'shape', target: `user:${e.target}`, value: e.value }], drop: [e.id] }, { label: 'Take it off' });
}

/** The hole is still there, but not as it was. */
function askHole(course: Course, e: CourseEdit): Question {
  const { original, edits } = course;
  if (isMine(e.target)) {
    const v = addedHole(e as HoleEdit, edits)!;
    const twin = newTwin(original, e, edits)!;
    // All in one, or saving the hole again would take it back to how it was first drawn.
    const keep: Change = { field: 'hole', target: e.target, value: v };
    const parts = edits.filter((x) => x.target === e.target && (x.field === 'number' || x.field === 'line')).map((x) => x.id);
    return {
      id: e.id,
      hole: v.number,
      at: v.line[0]!,
      text: `You added ${v.number === null ? 'a hole' : `hole ${v.number}`}, and now the map has it too.`,
      mine: { label: 'Keep mine', save: [keep, { field: 'hole', target: twin.id, value: null }], drop: parts },
      map: { label: 'Use the map’s', save: [], drop: edits.filter((x) => x.target === e.target).map((x) => x.id) },
      both: { label: 'Keep both', save: [keep], drop: parts },
    };
  }
  const now = locate(original, e) as Hole;
  const hole = e.was?.hole ?? now.number;
  const name = hole === null ? 'a hole with no number' : `hole ${hole}`;
  const moved = now.id !== e.target;
  const q: Question = {
    id: e.id,
    hole: now.number,
    at: e.field === 'green' ? now.green.centre : now.line[0]!,
    text: '',
    mine: { label: 'Keep mine', save: [{ ...bare(e), target: now.id } as Change], drop: moved ? [e.id] : [] },
    map: { label: 'Use the map’s', save: [], drop: [e.id] },
  };
  if (e.field === 'green') q.text = `You moved the green on ${name}, but the map now has a new one.`;
  else if (e.field === 'line') q.text = `You changed the line of ${name}, but the map now draws it differently.`;
  else if (e.field === 'number') {
    const did = e.value === null ? `took the number off ${name}` : hole === null ? `numbered a hole ${e.value}` : `changed the number of ${name} to ${e.value}`;
    q.text = `You ${did}, but the map now ${now.number === null ? 'has no number for it' : `says ${now.number}`}.`;
  } else {
    q.text = `You took off ${name}, but the map has changed it since.`;
    q.mine!.label = 'Leave it off';
    q.map.label = 'Put it back';
  }
  return q;
}

/** The hole has gone from the map, or been drawn afresh. All the changes to it are asked about together. */
function askGone(original: CoursePack, target: string, edits: CourseEdit[]): Question {
  const pick = <F extends Change['field']>(field: F) => edits.find((e): e is Extract<CourseEdit, { field: F }> => e.field === field);
  const was = edits.find((e) => e.was)?.was;
  const at = was?.at ?? pick('line')?.value[0] ?? null;
  const to = was?.to ?? pick('line')?.value.at(-1) ?? pick('green')?.value.centre ?? null;
  const number = pick('number') ? pick('number')!.value : (was?.hole ?? null);
  const drop = edits.map((e) => e.id);
  const name = was?.hole ? `Hole ${was.hole}` : 'A hole you changed';
  const words = listWords(edits.filter((e) => e.field !== 'hole').map(partWords));
  const did = words ? ` You had changed ${words}.` : '';
  const again = at && to
    ? original.holes
        .map((h) => ({ h, d: distanceM(at, h.line[0]!) + distanceM(to, h.green.centre), same: h.number !== null && h.number === (was?.hole ?? number) }))
        .filter((x) => x.d < (x.same ? 300 : 60))
        .sort((a, b) => Number(b.same) - Number(a.same) || a.d - b.d)[0]?.h
    : undefined;
  const move = (e: CourseEdit, id: string): Change => ({ ...bare(e), target: id }) as Change;
  const q = { id: `gone|${target}`, hole: again?.number ?? number, at };
  if (again) {
    return {
      ...q,
      text: `${name} has been drawn again on the map.${did}`,
      mine: { label: 'Keep mine', save: edits.map((e) => move(e, again.id)), drop },
      map: { label: 'Use the map’s', save: [], drop },
    };
  }
  // The hole becomes the player's own.
  const line = pick('line')?.value ?? (at && to ? [at, to] : null);
  const own = isMine(target);
  const id = own ? target : `user:${target}`;
  const hole: Change | null = line && { field: 'hole', target: id, value: { number, line } };
  const rest = edits.flatMap((e) => (e.field === 'green' || e.field === 'tee' ? [move(e, id)] : []));
  return {
    ...q,
    text: own ? `You changed a hole that isn’t here any more.${did}` : `${name} has gone from the map.${did}`,
    mine: hole && { label: 'Keep the hole', save: own ? [hole] : [hole, ...rest], drop: own ? [] : drop },
    map: { label: hole ? 'Take it off' : 'Remove my change', save: [], drop },
  };
}
