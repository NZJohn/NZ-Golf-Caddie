/** What a hole has on the map, what is missing and what the player changed, in words. Pure. */
import { cornersOf, direction, isDrawn, middleOf, whereOnHole } from '../../../course/draw.ts';
import { teeColours } from '../../../course/link.ts';
import { mapLine, TEE_COLOURS, type Course, type CourseEdit, type TeeColour, type TeeSpot } from '../../../course/mine.ts';
import type { CourseFeature, FeatureKind, Hole } from '../../../course/types.ts';
import { localFrame, nearestOnLine, type LngLat } from '../../../geo/geo.ts';
import { locate } from '../../../course/update.ts';
import type { Units } from '../../units.ts';

export type Part = 'tee' | 'green' | 'line' | 'bunker' | 'water' | 'fairway' | 'out_of_bounds' | 'number';
/** Things drawn as outlines, that a hole can have any number of. */
export type ShapePart = Extract<Part, 'bunker' | 'water' | 'fairway' | 'out_of_bounds'>;

export const NAMES: Record<Part, string> = {
  tee: 'Tees',
  green: 'Green',
  line: 'Hole line',
  bunker: 'Bunkers',
  water: 'Water',
  fairway: 'Fairway',
  out_of_bounds: 'Out of bounds',
  number: 'Number',
};
const ONE: Partial<Record<FeatureKind, string>> = {
  tee: 'tee', green: 'green', fairway: 'fairway', bunker: 'bunker', rough: 'rough', water: 'water', water_hazard: 'water', lateral_water_hazard: 'water',
  stream: 'stream', out_of_bounds: 'out of bounds',
};
export const nameOf = (kind: FeatureKind): string => ONE[kind] ?? 'shape';
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const partOf = (kind: FeatureKind): Part | null =>
  kind === 'tee' || kind === 'green' || kind === 'fairway' || kind === 'bunker' || kind === 'out_of_bounds'
    ? kind
    : kind === 'water' || kind === 'water_hazard' || kind === 'lateral_water_hazard' || kind === 'stream'
      ? 'water'
      : null;

export const holeName = (h: Pick<Hole, 'number'>): string => (h.number === null ? 'Hole with no number' : `Hole ${h.number}`);

/** Out of bounds isn't tied to a hole in the course files, so anything this close to the line counts. */
const BOUNDS_REACH = 80;

export function shapesOf(course: Pick<Course, 'pack'>, hole: Hole, part: ShapePart | 'tee' | 'green'): CourseFeature[] {
  const all = course.pack.features;
  if (part === 'out_of_bounds') {
    const f = localFrame(hole.line[0]!);
    const line = hole.line.map((p) => f.toXY(p));
    return all.filter((x) => x.kind === part && cornersOf(x.geometry).some((p) => nearestOnLine(f.toXY(p), line).distance <= BOUNDS_REACH));
  }
  const ids = { tee: hole.teeIds, green: hole.green.featureId ? [hole.green.featureId] : [], bunker: hole.bunkerIds, water: hole.waterIds, fairway: hole.fairwayIds }[part];
  const at = new Map(ids.map((id, i) => [id, i]));
  return all.filter((x) => at.has(x.id));
}

/** Nearest the tee first, which is how a golfer meets them. */
export const inOrder = (hole: Hole, shapes: CourseFeature[]): CourseFeature[] => {
  const key = new Map(shapes.map((s) => [s.id, whereOnHole(hole.line, middleOf(cornersOf(s.geometry)))?.fromTeeM ?? 0]));
  return [...shapes].sort((a, b) => key.get(a.id)! - key.get(b.id)!);
};

export interface Tee {
  key: string;
  name: string;
  colour: TeeColour | null;
  point: LngLat;
  /** The player's own spot, or null for one from the map. */
  spot: TeeSpot | null;
  /** The map's outline under it. */
  id: string | null;
}
const asColour = (s: string): TeeColour | null => TEE_COLOURS.find((c) => c === s) ?? null;
/** The player's own spots, then the map's tees that they haven't placed themselves. */
export function teesOf(course: Pick<Course, 'pack' | 'teeSpots'>, hole: Hole): Tee[] {
  const own = (course.teeSpots[hole.id] ?? []).map((s): Tee => ({ key: s.name.toLowerCase(), name: s.name, colour: s.colour, point: s.point, spot: s, id: null }));
  const map = shapesOf(course, hole, 'tee').flatMap((x): Tee[] => {
    const point = middleOf(cornersOf(x.geometry));
    const colours = teeColours(x);
    if (!colours.length) return [{ key: x.id, name: 'Tee', colour: null, point, spot: null, id: x.id }];
    return colours.map((c) => ({ key: c, name: capital(c), colour: asColour(c), point, spot: null, id: x.id }));
  });
  const rank = (t: Tee) => (t.colour ? TEE_COLOURS.indexOf(t.colour) : 99);
  const mine = new Set(own.map((t) => t.key));
  return [...own, ...map.filter((t) => !mine.has(t.key))].sort((a, b) => rank(a) - rank(b));
}

/** 'missing' is worth fixing. 'unknown' may be right as it is: nobody has mapped any, which isn't the same as there being none. */
export type State = 'ok' | 'missing' | 'unknown';
export interface About {
  part: Part;
  state: State;
  text: string;
  /** Whether the player has changed it. */
  mine: boolean;
}

const bends = (n: number): string => (n === 0 ? 'straight' : n === 1 ? '1 bend' : `${n} bends`);
const list = (names: string[]): string => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`);

export function aboutHole(course: Course, hole: Hole, units: Pick<Units, 'say'>): About[] {
  const mine = ownEdits(course, hole);
  const has = (part: Part): boolean => mine.some((e) => partOfEdit(course, e) === part);
  const tees = teesOf(course, hole);
  const named = [...new Set(tees.filter((t) => t.colour || t.spot).map((t) => t.name))];
  const { green } = hole;
  const odd = hole.issues.includes('length-implausible') || hole.issues.includes('line-drawn-backwards');
  const same = hole.issues.includes('duplicate-number');
  const shape = (part: ShapePart): About => {
    const n = shapesOf(course, hole, part).length;
    return { part, state: n ? 'ok' : 'unknown', text: part === 'fairway' || part === 'out_of_bounds' ? (n ? 'Mapped' : 'Not mapped') : n ? `${n} mapped` : 'None mapped', mine: has(part) };
  };
  return [
    { part: 'tee', state: tees.length ? 'ok' : 'missing', text: named.length ? list(named) : tees.length ? `${tees.length} mapped, no colours` : 'Not mapped', mine: has('tee') },
    {
      part: 'green',
      state: green.featureId || (green.front && green.back) ? 'ok' : 'missing',
      text: green.featureId ? 'Outlined' : green.front && green.back ? 'Front, middle, back' : 'Middle only',
      mine: has('green'),
    },
    { part: 'line', state: odd ? 'missing' : 'ok', text: `${units.say(hole.lineLengthM)}, ${odd ? 'check it' : bends(hole.line.length - 2)}`, mine: has('line') },
    shape('bunker'),
    shape('water'),
    shape('fairway'),
    shape('out_of_bounds'),
    { part: 'number', state: hole.number === null || same ? 'missing' : 'ok', text: hole.number === null ? 'Not set' : same ? `${hole.number}, used twice` : String(hole.number), mine: has('number') },
  ];
}

/** What to look at on a hole, in a few words. Empty when nothing stands out. */
export const toFix = (course: Course, hole: Hole, units: Pick<Units, 'say'>): string[] =>
  aboutHole(course, hole, units)
    .filter((a) => a.state === 'missing')
    .map((a) => ({ tee: 'tee not mapped', green: 'green has no outline', line: 'odd length', number: hole.number === null ? 'no number' : 'number used twice' })[a.part as 'tee'] ?? '');

/** The player's changes that belong to one hole, including shapes of the map's that they removed from it. */
export function ownEdits(course: Course, hole: Hole): CourseEdit[] {
  if (!course.edits.length) return [];
  const was = course.original.holes.find((h) => h.id === hole.id);
  const parts = ['tee', 'green', 'bunker', 'water', 'fairway', 'out_of_bounds'] as const;
  const shapes = new Set([
    ...parts.flatMap((p) => shapesOf(course, hole, p).map((x) => x.id)),
    ...(was ? parts.flatMap((p) => shapesOf({ pack: course.original }, was, p).map((x) => x.id)) : []),
  ]);
  const green = greenEdit(course, hole.id);
  return course.edits.filter((e) => (e.field === 'shape' ? shapes.has(e.target) : onHole(course, e, hole.id) || e === green));
}
/** Whether a change is to this hole, whose id on the map may be a new one since. */
export const onHole = (course: Course, e: CourseEdit, holeId: string): boolean =>
  e.target === holeId || (e.field !== 'shape' && !isDrawn(e.target) && mapLine(e.target) === mapLine(holeId) && locate(course.original, e)?.id === holeId);

type GreenEdit = Extract<CourseEdit, { field: 'green' }>;
/** On a nine played twice the 3rd and the 12th share a green, so a change made on one is a change to the other. */
export function greenEdit(course: Pick<Course, 'edits'>, holeId: string): GreenEdit | undefined {
  const all = course.edits.filter((e): e is GreenEdit => e.field === 'green' && mapLine(e.target) === mapLine(holeId));
  return all.sort((a, b) => b.updatedAt - a.updatedAt)[0];
}
/** Other holes along the same line on the map that still look just like this one. */
export const alike = (course: Pick<Course, 'pack'>, hole: Hole): Hole[] =>
  course.pack.holes.filter((h) => h.id !== hole.id && mapLine(h.id) === mapLine(hole.id) && JSON.stringify(h.line) === JSON.stringify(hole.line));

/** The change itself and, on a nine played twice, the same one to the other hole along that line. */
export const sameAs = (course: Course, edit: CourseEdit): string[] =>
  course.edits.flatMap((e) =>
    e.id === edit.id || (edit.field === 'line' && e.field === 'line' && mapLine(e.target) === mapLine(edit.target) && JSON.stringify(e.value) === JSON.stringify(edit.value)) ? [e.id] : [],
  );

/** The holes a shape counts on. */
export const holesWith = (course: Pick<Course, 'pack'>, id: string): Hole[] =>
  course.pack.holes.filter((h) => h.green.featureId === id || [h.teeIds, h.bunkerIds, h.waterIds, h.fairwayIds].some((l) => l.includes(id)));
export function partOfEdit(course: Course, e: CourseEdit): Part | null {
  switch (e.field) {
    case 'number':
    case 'line':
    case 'green':
    case 'tee':
      return e.field;
    case 'hole':
      return null;
    case 'shape': {
      const kind = e.value?.kind ?? course.original.features.find((x) => x.id === e.target)?.kind;
      return kind ? partOf(kind) : null;
    }
  }
}

export const isMine = (course: Course, id: string): boolean => isDrawn(id) || course.edits.some((e) => e.field === 'shape' && e.target === id);

/** "150 m from the tee, left" */
export function placeWords(hole: Hole, p: LngLat, units: Pick<Units, 'say'>): string {
  const w = whereOnHole(hole.line, p);
  if (!w) return '';
  const side = w.side === 'on the line' ? 'on the line' : w.side;
  if (w.toGreenM < 25) return w.side === 'on the line' ? 'at the green' : `at the green, ${side}`;
  if (w.fromTeeM < 5) return w.side === 'on the line' ? 'at the tee' : `beside the tee, ${side}`;
  return `${units.say(w.fromTeeM)} from the tee, ${side}`;
}
export function shapeWords(hole: Hole | null, x: CourseFeature, units: Pick<Units, 'say'>): string {
  const at = middleOf(cornersOf(x.geometry));
  return hole ? placeWords(hole, at, units) : '';
}
export const fromMiddle = (course: Course, p: LngLat, units: Pick<Units, 'say'>): string => {
  const [x, y] = localFrame(course.pack.centre).toXY(p);
  return `${units.say(Math.hypot(x, y))} ${direction(course.pack.centre, p)} of the middle of the course`;
};

/** The first number nobody has used, for the next hole to add. */
export function nextNumber(holes: Pick<Hole, 'number'>[]): number {
  const used = new Set(holes.map((h) => h.number));
  let n = 1;
  while (used.has(n)) n++;
  return n;
}
