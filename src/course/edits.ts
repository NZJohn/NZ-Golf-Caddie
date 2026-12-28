import { distanceM, localFrame, type LngLat, type LocalFrame, type XY } from '../geo/geo.ts';
import { buildLoops, byNumber, linkHoles, sameNumber, valueIssues, type HoleLine, type HoleLinks } from './link.ts';
import { TEE_COLOURS, type Change, type Course, type CourseEdit, type Scorecard, type TeeSpot } from './mine.ts';
import type { CourseFeature, CoursePack, Geometry, Green, Hole } from './types.ts';

type Of<F extends Change['field']> = Extract<CourseEdit, { field: F }>;
type GreenValue = Of<'green'>['value'];

export const isMine = (id: string): boolean => id.startsWith('user:');
/** Two holes played along one line on the map have this in common. */
const mapLine = (id: string): string => id.split('#')[0]!;

/** Smallest playable hole: where it starts and the middle of the green. */
export const addHoleChange = (number: number | null, tee: LngLat, green: LngLat, id = `user:${crypto.randomUUID()}`): Change => ({
  field: 'hole',
  target: id,
  value: { number, line: [tee, green] },
});

const samePoint = (a: LngLat | null, b: LngLat | null): boolean =>
  a === b || (!!a && !!b && Math.abs(a[0] - b[0]) < 3e-7 && Math.abs(a[1] - b[1]) < 3e-7);
const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const closed = (g: Geometry): Geometry =>
  g.type !== 'Polygon' || g.coordinates.every((r) => samePoint(r[0]!, r.at(-1)!))
    ? g
    : { type: 'Polygon', coordinates: g.coordinates.map((r) => (samePoint(r[0]!, r.at(-1)!) ? r : [...r, r[0]!])) };

interface Draft {
  /** The hole as the map has it, or null for one the player added. */
  map: Hole | null;
  id: string;
  number: number | null;
  line: LngLat[];
  green: Of<'green'> | null;
}

/** Puts the player's changes and scorecards on top of a pack. The pack itself is never touched. */
export function buildCourse(original: CoursePack, edits: CourseEdit[], cards: Scorecard[]): Course {
  const course: Course = { id: original.id, pack: original, original, teeSpots: {}, cards, edits, orphans: [] };
  if (!edits.length) return course;

  const changes = new Map<string, CourseEdit[]>();
  for (const e of edits) changes.set(e.target, [...(changes.get(e.target) ?? []), e]);
  const find = <F extends Change['field']>(target: string, field: F): Of<F> | undefined =>
    changes.get(target)?.find((e): e is Of<F> => e.field === field);

  const features = applyShapes(original.features, edits);
  const drafts = applyHoles(original, edits, find);
  const here = new Set([...original.features.map((x) => x.id), ...original.holes.map((h) => h.id)]);
  for (const e of edits) if (!isMine(e.target) && !here.has(e.target) && e.value !== null) course.orphans.push(e);

  course.teeSpots = teeSpots(edits, new Set(drafts.map((d) => d.id)));
  if (edits.some((e) => e.field !== 'tee')) course.pack = relink(original, drafts, features);
  return course;
}

function applyShapes(features: CourseFeature[], edits: CourseEdit[]): CourseFeature[] {
  const shapes = new Map(edits.flatMap((e) => (e.field === 'shape' ? [[e.target, e.value] as const] : [])));
  if (!shapes.size) return features;
  const changed = features.flatMap((x) => {
    const v = shapes.get(x.id);
    if (v === undefined) return [x];
    return v ? [{ ...x, kind: v.kind, geometry: closed(v.geometry), ...(v.name === undefined ? {} : { name: v.name }), source: 'user' as const }] : [];
  });
  const added = [...shapes]
    .flatMap(([id, v]) => (v && isMine(id) ? [{ id, kind: v.kind, geometry: closed(v.geometry), ...(v.name ? { name: v.name } : {}), source: 'user' as const }] : []))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  // The player's own come first, so that one drawn over the map's version is the one that counts.
  return [...added, ...changed];
}

function applyHoles(original: CoursePack, edits: CourseEdit[], find: <F extends Change['field']>(t: string, f: F) => Of<F> | undefined): Draft[] {
  const added = edits.flatMap((e) => (e.field === 'hole' && e.value && isMine(e.target) ? [e.target] : [])).sort();
  const start: (Hole | string)[] = [...original.holes, ...added];
  return start.flatMap((h): Draft[] => {
    const id = typeof h === 'string' ? h : h.id;
    const map = typeof h === 'string' ? null : h;
    const whole = find(id, 'hole');
    if (whole?.value === null) return [];
    const number = newest(whole, find(id, 'number'), (v) => v.number, map?.number ?? null);
    const line = newest(whole, find(id, 'line'), (v) => v.line, map?.line ?? []);
    return [{ map, id, number, line, green: find(id, 'green') ?? null }];
  });
}

/** A whole hole and one part of it can both have been set. The later one counts, and the part if they came together. */
function newest<T>(whole: Of<'hole'> | undefined, part: { value: T; updatedAt: number } | undefined, pick: (v: { number: number | null; line: LngLat[] }) => T, map: T): T {
  if (part && !(whole && whole.updatedAt > part.updatedAt)) return part.value;
  return whole?.value ? pick(whole.value) : map;
}

function teeSpots(edits: CourseEdit[], holes: Set<string>): Record<string, TeeSpot[]> {
  const out: Record<string, TeeSpot[]> = {};
  for (const e of edits) if (e.field === 'tee' && e.value && holes.has(e.target)) (out[e.target] ??= []).push(e.value);
  const rank = (t: TeeSpot) => (t.colour ? TEE_COLOURS.indexOf(t.colour) : TEE_COLOURS.length);
  for (const list of Object.values(out)) list.sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? -1 : 1));
  return out;
}

/** Works everything out again by the rules the pack was built with, keeping whatever comes out the same. */
function relink(original: CoursePack, drafts: Draft[], features: CourseFeature[]): CoursePack {
  const f = localFrame(original.centre);
  // Holes along one map line that haven't been pulled apart are still one line.
  const groups = new Map<string, { line: HoleLine; drafts: Draft[] }>();
  for (const d of drafts) {
    const moved = !!d.green || d.line !== d.map?.line;
    const key = moved ? d.id : mapLine(d.id);
    const g = groups.get(key);
    if (g) {
      g.drafts.push(d);
      if (d.number !== null) g.line.numbers.push(d.number);
      continue;
    }
    const green = d.green ? { centre: f.toXY(d.green.value.centre), front: xy(f, d.green.value.front), back: xy(f, d.green.value.back) } : null;
    const line = d.line.map(f.toXY);
    if (green) line[line.length - 1] = green.centre;
    groups.set(key, {
      drafts: [d],
      line: {
        id: d.id,
        twin: mapLine(d.id),
        numbers: d.number === null ? [] : [d.number],
        line,
        ...(green ? { green } : {}),
        issues: d.line === d.map?.line && d.map.issues.includes('line-drawn-backwards') ? ['line-drawn-backwards'] : [],
      },
    });
  }
  const all = [...groups.values()];
  const { links, ambiguous } = linkHoles(all.map((g) => g.line), features, f);
  const holes = all.flatMap((g, i) => g.drafts.map((d) => finish(d, g.line.line, links[i]!, f, original))).sort(byNumber);
  for (const h of sameNumber(holes)) if (!h.issues.includes('duplicate-number')) h.issues.push('duplicate-number');
  const kept = holes.map((h) => {
    const map = original.holes.find((x) => x.id === h.id);
    return map && sameHole(map, h) ? map : h;
  });
  const loops = buildLoops(kept, f);
  return {
    ...original,
    features,
    holes: sameList(kept, original.holes) ? original.holes : kept,
    loops: JSON.stringify(loops) === JSON.stringify(original.loops) ? original.loops : loops,
    ambiguous: JSON.stringify(ambiguous) === JSON.stringify(original.ambiguous) ? original.ambiguous : ambiguous,
  };
}

const xy = (f: LocalFrame, p: LngLat | null): XY | null => p && f.toXY(p);

function finish(d: Draft, line: XY[], link: HoleLinks, f: LocalFrame, original: CoursePack): Hole {
  const { map } = d;
  const end = f.toLngLat(line.at(-1)!);
  const ll = samePoint(end, d.line.at(-1)!) ? d.line : [...d.line.slice(0, -1), end];
  const own = {
    number: d.number,
    par: map?.par ?? { value: null, source: 'none' as const },
    strokeIndex: map?.strokeIndex ?? { value: null, source: 'none' as const },
    byTee: map?.byTee ?? {},
  };
  const green: Green = map && !d.green && sameGreen(map.green, link.green) ? map.green : { ...link.green, ...(d.green ? { source: 'user' as const } : {}) };
  const names = [...new Set(original.holes.map((h) => h.courseName))];
  const mine = !map || d.number !== map.number || ll !== map.line || !!d.green;
  return {
    id: d.id,
    ...own,
    courseName: map ? map.courseName : names.length === 1 ? names[0]! : null,
    name: map?.name ?? null,
    line: ll,
    lineLengthM: ll === map?.line ? map.lineLengthM : link.lineLengthM,
    green,
    teeIds: link.teeIds,
    fairwayIds: link.fairwayIds,
    bunkerIds: link.bunkerIds,
    waterIds: link.waterIds,
    // A height belongs to a place. `withHeights` reads the new ones from the terrain.
    teeElevationM: map && samePoint(map.line[0]!, ll[0]!) ? map.teeElevationM : null,
    greenElevationM: map && samePoint(map.green.centre, green.centre) ? map.greenElevationM : null,
    issues: [...link.issues, ...valueIssues(own)],
    ...(mine ? { source: 'user' as const } : {}),
  };
}

const near = (a: number | null, b: number | null): boolean => a === b || (a !== null && b !== null && Math.abs(a - b) < 0.1);
const sameGreen = (a: Green, b: Green): boolean =>
  a.featureId === b.featureId && samePoint(a.centre, b.centre) && samePoint(a.front, b.front) && samePoint(a.back, b.back) && near(a.depthM, b.depthM);
const sameHole = (a: Hole, b: Hole): boolean =>
  a.number === b.number && a.source === b.source && a.line === b.line && a.green === b.green && near(a.lineLengthM, b.lineLengthM) &&
  (['teeIds', 'fairwayIds', 'bunkerIds', 'waterIds', 'issues'] as const).every((k) => sameList(a[k], b[k]));

void distanceM;
