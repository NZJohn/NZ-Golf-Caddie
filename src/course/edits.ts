/**
 * Puts the player's changes on top of a pack, and works out everything that follows from them. The pack itself is
 * never touched, and changes are a set: the order they are listed in doesn't matter.
 */
import { centroid, dist, distanceM, distToPolygon, localFrame, nearestOnLine, type LngLat, type LocalFrame, type Polygon, type XY } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import { buildLoops, byNumber, GREEN_REACH, linkHoles, sameNumber, valueIssues, type HoleLine, type HoleLinks, type Linked } from './link.ts';
import { isMine, mapLine, newTarget, TEE_COLOURS, type Change, type Course, type CourseEdit, type Scorecard, type TeeSpot } from './mine.ts';
import { sampleTerrain, type Terrain } from './terrain.ts';
import type { CourseFeature, CoursePack, Geometry, Green, Hole } from './types.ts';
import { locate, mapMoved, newTwin } from './update.ts';

type Of<F extends Change['field']> = Extract<CourseEdit, { field: F }>;

/** Smallest playable hole: where it starts and the middle of the green. */
export const addHoleChange = (number: number | null, tee: LngLat, green: LngLat, target = newTarget()): Change => ({
  field: 'hole',
  target,
  value: { number, line: [tee, green] },
});

const samePoint = (a: LngLat | null, b: LngLat | null): boolean =>
  a === b || (!!a && !!b && Math.abs(a[0] - b[0]) < 3e-7 && Math.abs(a[1] - b[1]) < 3e-7);
const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const near = (a: number | null, b: number | null): boolean => a === b || (a !== null && b !== null && Math.abs(a - b) < 0.1);

const isClosed = (r: LngLat[]): boolean => r[0]![0] === r.at(-1)![0] && r[0]![1] === r.at(-1)![1];
const closed = (g: Geometry): Geometry =>
  g.type !== 'Polygon' || g.coordinates.every(isClosed) ? g : { type: 'Polygon', coordinates: g.coordinates.map((r) => (isClosed(r) ? r : [...r, r[0]!])) };

interface Placed {
  edit: CourseEdit;
  /** What it changes in this pack. Null when that has gone. */
  id: string | null;
}

interface Draft {
  /** The hole as the map has it, or null for one the player added. */
  map: Hole | null;
  id: string;
  number: number | null;
  line: LngLat[];
  green: { value: Of<'green'>['value']; updatedAt: number } | null;
}

export function buildCourse(original: CoursePack, edits: CourseEdit[], cards: Scorecard[]): Course {
  const course: Course = { id: original.id, pack: original, original, teeSpots: {}, cards, edits, orphans: [] };
  if (!edits.length) return course;

  const added = new Set(edits.flatMap((e) => (e.field === 'hole' && isMine(e.target) ? [e.target] : [])));
  /** Things on the map that the player had already drawn. Theirs shows until they have been asked. */
  const doubled = new Set<string>();
  const placed = edits.map((edit): Placed => {
    if (isMine(edit.target)) {
      if (edit.field !== 'shape' && !added.has(edit.target)) {
        course.orphans.push(edit);
        return { edit, id: null };
      }
      const twin = newTwin(original, edit);
      if (twin) {
        doubled.add(twin.id);
        course.orphans.push(edit);
      }
      return { edit, id: edit.target };
    }
    const now = locate(original, edit);
    // The player took it off, and now it has gone from the map as well. Nothing to ask.
    if (!now && edit.value === null && edit.field !== 'number') return { edit, id: null };
    if (!now || mapMoved(now, edit)) course.orphans.push(edit);
    return { edit, id: now?.id ?? null };
  });

  const features = applyShapes(original.features, placed, doubled);
  const drafts = applyHoles(original, placed, doubled);
  course.teeSpots = teeSpots(placed, new Set(drafts.map((d) => d.id)));
  if (placed.some((p) => p.id !== null && p.edit.field !== 'tee')) course.pack = relink(original, drafts, features, placed);
  return course;
}

/** The newest of the changes to one part of one thing. There are only ever two when the map changed an id. */
function latest<F extends Change['field']>(placed: Placed[], id: string, field: F): Of<F> | null {
  let best: CourseEdit | null = null;
  for (const p of placed) if (p.id === id && p.edit.field === field && (!best || p.edit.updatedAt > best.updatedAt)) best = p.edit;
  return best as Of<F> | null;
}

function applyShapes(features: CourseFeature[], placed: Placed[], doubled: Set<string>): CourseFeature[] {
  const ids = new Set(placed.flatMap((p) => (p.id !== null && p.edit.field === 'shape' ? [p.id] : [])));
  if (!ids.size && !doubled.size) return features;
  const mine = (id: string, map: CourseFeature | null): CourseFeature[] => {
    const v = latest(placed, id, 'shape')!.value;
    if (!v) return [];
    const x: CourseFeature = { ...map, id, kind: v.kind, geometry: closed(v.geometry), source: 'user' };
    if (v.name) x.name = v.name;
    return [x];
  };
  // The player's own come first, so that one drawn over the map's version is the one that counts.
  const added = [...ids].filter(isMine).sort().flatMap((id) => mine(id, null));
  return [...added, ...features.flatMap((x) => (doubled.has(x.id) ? [] : ids.has(x.id) ? mine(x.id, x) : [x]))];
}

function applyHoles(original: CoursePack, placed: Placed[], doubled: Set<string>): Draft[] {
  const touched = new Set(placed.map((p) => p.id));
  const added = placed.flatMap((p) => (p.edit.field === 'hole' && p.id !== null && isMine(p.id) ? [p.id] : [])).sort();
  const draft = (id: string, map: Hole | null): Draft[] => {
    if (doubled.has(id)) return [];
    if (map && !touched.has(id)) return [{ map, id, number: map.number, line: map.line, green: null }];
    const whole = latest(placed, id, 'hole');
    if (whole ? !whole.value : !map) return [];
    // A whole hole and one part of it can both have been set. The later one counts, and the part if they came together.
    const pick = <T>(part: { value: T; updatedAt: number } | null, w: T | undefined, m: T): T =>
      part && !(whole && whole.updatedAt > part.updatedAt) ? part.value : w === undefined ? m : w;
    const number = latest(placed, id, 'number');
    const line = latest(placed, id, 'line');
    return [{
      map,
      id,
      number: pick(number, whole?.value?.number, map?.number ?? null),
      line: pick(line, whole?.value?.line, map?.line ?? []),
      green: latest(placed, id, 'green'),
    }];
  };
  return [...original.holes.flatMap((h) => draft(h.id, h)), ...added.flatMap((id) => draft(id, null))];
}

function teeSpots(placed: Placed[], holes: Set<string>): Record<string, TeeSpot[]> {
  const out: Record<string, TeeSpot[]> = {};
  const done = new Set<string>();
  for (const { edit: e, id } of [...placed].sort((a, b) => b.edit.updatedAt - a.edit.updatedAt)) {
    if (e.field !== 'tee' || id === null || !holes.has(id) || done.has(`${id}|${e.key}`)) continue;
    done.add(`${id}|${e.key}`);
    if (e.value) (out[id] ??= []).push(e.value);
  }
  const rank = (t: TeeSpot) => (t.colour ? TEE_COLOURS.indexOf(t.colour) : TEE_COLOURS.length);
  for (const list of Object.values(out)) list.sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? -1 : 1));
  return out;
}

interface Group {
  line: HoleLine;
  drafts: Draft[];
}
/** One line for each hole, except that holes along one map line stay together until the player pulls them apart. */
function group(drafts: Draft[], f: LocalFrame, outlines: NewOutline[] = []): Group[] {
  const out = new Map<string, Group>();
  const ends = outlines.length ? drafts.map((d) => ({ hole: mapLine(d.id), at: f.toXY(d.green?.value.centre ?? d.line.at(-1)!) })) : [];
  for (const d of drafts) {
    const asMapped = !d.green && d.line === d.map?.line;
    const key = asMapped ? mapLine(d.id) : `${d.id} `;
    const g = out.get(key);
    if (g) {
      g.drafts.push(d);
      if (d.number !== null) g.line.numbers.push(d.number);
      continue;
    }
    const line = d.line.map(f.toXY);
    const green = d.green ? playerGreen(d.green, d, line, f, outlines, ends) : null;
    out.set(key, {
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
  return [...out.values()];
}

/** A green outline the player drew or changed. */
interface NewOutline {
  poly: Polygon<XY>;
  updatedAt: number;
  /** The hole line it belonged to on the map. */
  hole: string | null;
}

/**
 * The green as the player set it, moving the end of the line to match. If they redrew the outline after
 * that, the outline is the better witness: edges that no longer touch it are worked out again, and a
 * middle left outside it is dropped.
 */
function playerGreen(e: NonNullable<Draft['green']>, d: Draft, line: XY[], f: LocalFrame, outlines: NewOutline[], ends: { hole: string; at: XY }[]): HoleLine['green'] | null {
  const centre = f.toXY(e.value.centre);
  let front = e.value.front && f.toXY(e.value.front);
  let back = e.value.back && f.toXY(e.value.back);
  const newer = outlines
    .filter((o) => o.updatedAt > e.updatedAt && (o.hole === null || o.hole === mapLine(d.id)))
    .map((o) => ({ ...o, d: distToPolygon(centre, o.poly) }))
    // Not one drawn for the hole next door.
    .filter((o) => o.d <= GREEN_REACH && !ends.some((x) => x.hole !== mapLine(d.id) && distToPolygon(x.at, o.poly) < o.d))
    .sort((a, b) => a.d - b.d)[0];
  if (newer && newer.d > 0) {
    line[line.length - 1] = centroid(newer.poly[0]!);
    return null;
  }
  if (newer) {
    const off = (p: XY) => nearestOnLine(p, newer.poly[0]!).distance > 3;
    if (front && off(front)) front = null;
    if (back && off(back)) back = null;
  }
  // When only the edges were set, the line is left as the map has it.
  const middleKept = d.map && d.line === d.map.line && distanceM(d.map.green.centre, e.value.centre) < 0.5;
  if (!middleKept) line[line.length - 1] = centre;
  return { centre, front, back };
}

/** What the rules make of a pack with no changes, which should be what is in the pack. */
export function linksAsMapped(pack: CoursePack): { links: Map<string, HoleLinks>; ambiguous: Linked['ambiguous'] } {
  const f = localFrame(pack.centre);
  const groups = group(pack.holes.map((h) => ({ map: h, id: h.id, number: h.number, line: h.line, green: null })), f);
  const { links, ambiguous } = linkHoles(groups.map((g) => g.line), pack.features, f);
  return { links: new Map(groups.flatMap((g, i) => g.drafts.map((d) => [d.id, links[i]!]))), ambiguous };
}

const LINKS = ['teeIds', 'fairwayIds', 'bunkerIds', 'waterIds'] as const;

/** Works everything out again by the rules the pack was built with, keeping whatever comes out the same. */
function relink(original: CoursePack, drafts: Draft[], features: CourseFeature[], placed: Placed[]): CoursePack {
  const f = localFrame(original.centre);
  const outlines = features.flatMap((x): NewOutline[] => {
    if (x.source !== 'user' || x.kind !== 'green' || x.geometry.type !== 'Polygon') return [];
    const owner = original.holes.find((h) => h.green.featureId === x.id);
    return [{ poly: x.geometry.coordinates.map((r) => r.map(f.toXY)), updatedAt: latest(placed, x.id, 'shape')!.updatedAt, hole: owner ? mapLine(owner.id) : null }];
  });
  const groups = group(drafts, f, outlines);
  const { links, ambiguous } = linkHoles(groups.map((g) => g.line), features, f);

  // A pack holds rounded numbers and has its holes in another order than the map, so a dead heat can go the
  // other way here than it did when the pack was built. Only a difference the player made should show.
  let plain: ReturnType<typeof linksAsMapped> | undefined;
  const unchanged = () => (plain ??= linksAsMapped(original));
  const keep = (map: Hole | null, link: HoleLinks): HoleLinks => {
    if (!map) return link;
    const out = { ...link };
    for (const k of LINKS) if (sameList(link[k], map[k]) || sameList(link[k], unchanged().links.get(map.id)![k])) out[k] = map[k];
    return out;
  };

  const holes = groups.flatMap((g, i) => g.drafts.map((d) => finish(d, g.line, keep(d.map, links[i]!), f, original))).sort(byNumber);
  for (const h of sameNumber(holes)) h.issues.push('duplicate-number');
  const byId = new Map(original.holes.map((h) => [h.id, h]));
  const kept = holes.map((h) => {
    const map = byId.get(h.id);
    return map && sameHole(map, h) ? map : h;
  });
  const loops = buildLoops(kept, f);
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  return {
    ...original,
    features,
    holes: sameList(kept, original.holes) ? original.holes : kept,
    loops: same(loops, original.loops) ? original.loops : loops,
    ambiguous: same(ambiguous, original.ambiguous) || same(ambiguous, unchanged().ambiguous) ? original.ambiguous : ambiguous,
  };
}

function finish(d: Draft, line: HoleLine, link: HoleLinks, f: LocalFrame, original: CoursePack): Hole {
  const { map } = d;
  const end = f.toLngLat(line.line.at(-1)!);
  const ll = samePoint(end, d.line.at(-1)!) ? d.line : [...d.line.slice(0, -1), d.green && line.green ? d.green.value.centre : end];
  const own = {
    number: d.number,
    par: map?.par ?? { value: null, source: 'none' as const },
    strokeIndex: map?.strokeIndex ?? { value: null, source: 'none' as const },
    byTee: map?.byTee ?? {},
  };
  let green: Green = link.green;
  if (line.green) {
    // Exactly the points the player gave, not the same points after a trip through metres.
    const v = d.green!.value;
    green = { ...green, centre: v.centre, front: line.green.front ? v.front : green.front, back: line.green.back ? v.back : green.back, source: 'user' };
  } else if (map && sameGreen(map.green, green)) green = map.green;
  const courses = new Set(original.holes.map((h) => h.courseName));
  return {
    id: d.id,
    ...own,
    courseName: map ? map.courseName : courses.size === 1 ? [...courses][0]! : null,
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
    ...(!map || d.number !== map.number || ll !== map.line || line.green ? { source: 'user' as const } : {}),
  };
}

/**
 * Every change to one hole: to the hole itself, and to the shapes that belong to it now or did on the map.
 * Dropping them all puts the hole back to how the map had it.
 */
export function editsOn(course: Course, holeId: string): CourseEdit[] {
  const ids = new Set([holeId, mapLine(holeId)]);
  for (const pack of [course.pack, course.original]) {
    const h = pack.holes.find((x) => x.id === holeId);
    if (h) for (const id of [h.green.featureId, ...LINKS.flatMap((k) => h[k])]) if (id) ids.add(id);
  }
  return course.edits.filter((e) => ids.has(e.target));
}

/** The other holes played along the same line, such as the 12th on a nine that is played twice. */
export const twinsOf = (course: Course, holeId: string): string[] =>
  course.pack.holes.filter((h) => h.id !== holeId && mapLine(h.id) === mapLine(holeId) && !isMine(h.id)).map((h) => h.id);

const sameGreen = (a: Green, b: Green): boolean =>
  a.featureId === b.featureId && samePoint(a.centre, b.centre) && samePoint(a.front, b.front) && samePoint(a.back, b.back) && near(a.depthM, b.depthM);
const sameHole = (a: Hole, b: Hole): boolean =>
  a.number === b.number && a.source === b.source && a.line === b.line && a.green === b.green && a.lineLengthM === b.lineLengthM &&
  [...LINKS, 'issues' as const].every((k) => sameList(a[k], b[k]));

/** Average ground height within 3 m, so one odd spot doesn't matter. The pack's own heights are made the same way. */
export function heightNear(t: Terrain, p: LngLat, radius = 3): number | null {
  const [e, n] = toNZTM(p);
  let sum = 0;
  let k = 0;
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const v = dx * dx + dy * dy > radius * radius ? NaN : sampleTerrain(t, 'ground', e + dx, n + dy);
      if (Number.isNaN(v)) continue;
      sum += v;
      k++;
    }
  return k ? Math.round((sum / k) * 10) / 10 : null;
}

/** Fills in the heights of tees and greens the player moved or added. */
export function withHeights(course: Course, terrain: Terrain | null): Course {
  if (!terrain || course.pack === course.original) return course;
  let changed = false;
  const holes = course.pack.holes.map((h) => {
    if (h.teeElevationM !== null && h.greenElevationM !== null) return h;
    const teeElevationM = h.teeElevationM ?? heightNear(terrain, h.line[0]!);
    const greenElevationM = h.greenElevationM ?? heightNear(terrain, h.green.centre);
    if (teeElevationM === h.teeElevationM && greenElevationM === h.greenElevationM) return h;
    changed = true;
    return { ...h, teeElevationM, greenElevationM };
  });
  return changed ? { ...course, pack: { ...course.pack, holes } } : course;
}
