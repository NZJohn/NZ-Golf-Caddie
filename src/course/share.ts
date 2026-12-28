/**
 * Courses as GeoJSON files, to give to a mate or to open in other map tools (geojson.io, QGIS, JOSM).
 *
 * Every shape is an ordinary feature with OpenStreetMap's golf tags. What only this app understands is in one extra
 * member of the file, `golfCaddie`: the player's changes, and their scorecards. Reading a file never saves anything.
 * It says what would change, and the player decides.
 */
import type { Feature, FeatureCollection } from 'geojson';
import { distanceM, distToPolygon, localFrame, nearestOnLine, signedRingArea, type LngLat } from '../geo/geo.ts';
import { isChange, isGeometry, isKind, isLine, isObject, isScorecard } from './check.ts';
import { GREEN_REACH, holeNumbers, parts, perTee } from './link.ts';
import { editId, isMine, mapLine, newTarget, TEE_COLOURS, type Change, type Course, type CourseEdit, type Scorecard, type TeeColour } from './mine.ts';
import type { CourseFeature, FeatureKind, Geometry, Hole } from './types.ts';
import { bare, listWords, locate, measure, resized, twinHole, twinShape } from './update.ts';

const APP = 'nz-golf-caddie';
const VERSION = 1;
/** Check a file's size against this before reading it. */
export const MAX_FILE_BYTES = 10_000_000;
const MAX_FEATURES = 20_000;
const MAX_CHANGES = 5000;
const MAX_CARDS = 60;
/** Well short of what a backup takes, so that a shape can still be added to. */
const MAX_POINTS = 4000;
/** How far past the course's edge something can be and still belong to it. */
const REACH_M = 1500;

const HELP =
  'Shapes use OpenStreetMap tags: golf=hole lines run from tee to green, with ref (hole number), par and handicap (stroke index). ' +
  'golfCaddie.changes is what a player added to the map. golfCaddie.scorecards holds one card for each set of tees and for men or women: ' +
  'par, strokeIndex and lengthM (metres) by hole number, with the course rating and slope.';

// ---- Tags ----

const TAGS: Record<FeatureKind, Record<string, string>> = {
  tee: { golf: 'tee' }, green: { golf: 'green' }, fairway: { golf: 'fairway' }, bunker: { golf: 'bunker' }, rough: { golf: 'rough' },
  water: { natural: 'water' }, water_hazard: { golf: 'water_hazard' }, lateral_water_hazard: { golf: 'lateral_water_hazard' },
  stream: { waterway: 'stream' }, pin: { golf: 'pin' }, wood: { natural: 'wood' }, tree_row: { natural: 'tree_row' }, tree: { natural: 'tree' },
  scrub: { natural: 'scrub' }, building: { building: 'yes' }, path: { golf: 'path' }, cart_track: { golf: 'cartpath' },
  driving_range: { golf: 'driving_range' }, clubhouse: { golf: 'clubhouse' }, out_of_bounds: { golf: 'out_of_bounds' }, other: {},
};
/** What the app makes of a shape in someone else's file. Only what matters to golf. */
const KIND_OF = new Map<string, FeatureKind>([
  ...(['tee', 'green', 'fairway', 'bunker', 'rough', 'water_hazard', 'lateral_water_hazard', 'out_of_bounds'] as const).map((k) => [`golf=${k}`, k] as const),
  ['natural=water', 'water'],
  ['waterway=stream', 'stream'],
  ['waterway=drain', 'stream'],
  ['waterway=ditch', 'stream'],
  ['waterway=river', 'stream'],
]);
const PLURAL: Partial<Record<FeatureKind, [string, string]>> = {
  tee: ['tee', 'tees'], green: ['green', 'greens'], fairway: ['fairway', 'fairways'], bunker: ['bunker', 'bunkers'], rough: ['patch of rough', 'patches of rough'],
  water: ['patch of water', 'patches of water'], water_hazard: ['patch of water', 'patches of water'], lateral_water_hazard: ['patch of water', 'patches of water'],
  stream: ['stream', 'streams'], out_of_bounds: ['out of bounds area', 'out of bounds areas'], wood: ['patch of trees', 'patches of trees'], tree: ['tree', 'trees'],
};
const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const countKind = (k: FeatureKind, n: number): string => count(n, ...(PLURAL[k] ?? ['other shape', 'other shapes']));

// ---- Writing a file ----

const r7 = (n: number): number => Math.round(n * 1e7) / 1e7;
/** To the last figure the map itself uses, about a centimetre. */
const round = <T>(v: T): T =>
  (typeof v === 'number' ? r7(v) : Array.isArray(v) ? v.map(round) : isObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v) as T;

/** GeoJSON wants outer edges anticlockwise and holes in them clockwise. */
function wound(g: Geometry): Geometry {
  if (g.type !== 'Polygon') return g;
  return { type: 'Polygon', coordinates: g.coordinates.map((r, i) => (signedRingArea(r) > 0 === (i === 0) ? r : [...r].reverse())) };
}

type Props = Record<string, string | number>;
const feature = (id: string, geometry: Geometry, properties: Props): Feature =>
  ({ type: 'Feature', id, geometry: round(wound(geometry)), properties: { id, ...properties } }) as Feature;

function shapeFeature(x: CourseFeature): Feature {
  const { golf: _, natural: __, waterway: ___, ...rest } = x.tags ?? {};
  return feature(x.id, x.geometry, {
    kind: x.kind,
    ...(x.source === 'user' ? { ...rest, ...TAGS[x.kind] } : { ...TAGS[x.kind], ...x.tags }),
    ...(x.name ? { name: x.name } : {}),
    source: x.source === 'user' ? 'player' : 'OpenStreetMap',
  });
}

function holeFeatures(course: Course, h: Hole): Feature[] {
  const p: Props = { golf: 'hole' };
  if (h.number !== null) p.ref = String(h.number);
  if (h.name) p.name = h.name;
  if (h.courseName) p['golf:course:name'] = h.courseName;
  if (h.par.value !== null) p.par = String(h.par.value);
  if (h.strokeIndex.value !== null) p.handicap = String(h.strokeIndex.value);
  for (const [tee, v] of Object.entries(h.byTee)) {
    if (v.par) p[`par:${tee}`] = String(v.par);
    if (v.strokeIndex) p[`handicap:${tee}`] = String(v.strokeIndex);
    if (v.strokeIndex9) p[`handicap:9:${tee}`] = String(v.strokeIndex9);
  }
  p.length_m = Math.round(h.lineLengthM);
  p.source = h.source === 'user' ? 'player' : 'OpenStreetMap';
  const point = (at: LngLat | null, role: string, more: Props = {}): Feature[] =>
    at ? [feature(`${h.id}/${role.replaceAll(' ', '-')}`, { type: 'Point', coordinates: at }, { role, hole: h.id, ...(h.number === null ? {} : { ref: String(h.number) }), ...more, source: 'player' })] : [];
  return [
    feature(h.id, { type: 'LineString', coordinates: h.line }, p),
    ...(h.green.source === 'user' ? [...point(h.green.centre, 'green middle'), ...point(h.green.front, 'green front'), ...point(h.green.back, 'green back')] : []),
    ...(course.teeSpots[h.id] ?? []).flatMap((t) => point(t.point, `tee ${t.name.toLowerCase()}`, { golf: 'tee', name: t.name, ...(t.colour ? { tee: t.colour } : {}) })),
  ];
}

/** Notices when the shapes were edited in another tool, which leaves the app's own part of the file behind the times. */
function print(features: unknown[]): string {
  let h = 0x811c9dc5;
  const text = JSON.stringify(features.map((x) => (isObject(x) && isObject(x.geometry) ? [x.id, x.geometry.type, x.geometry.coordinates] : null)));
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
}

/** The player's changes that still have something to be a change to. */
const ownChanges = (course: Course): Change[] =>
  course.edits.flatMap((e) => {
    const id = isMine(e.target) ? e.target : locate(course.original, e)?.id;
    return id === undefined ? [] : [{ ...bare(e), target: id } as Change];
  });

/** The file to share. 'mine' leaves the map out, for someone who has the app and only wants what was added. */
export function exportCourse(course: Course, what: 'course' | 'mine' = 'course', now = new Date()): string {
  const { pack } = course;
  const holes = what === 'course' ? pack.holes : pack.holes.filter((h) => h.source === 'user' || course.teeSpots[h.id]);
  const shapes = what === 'course' ? pack.features : pack.features.filter((x) => x.source === 'user');
  const features = [...holes.flatMap((h) => holeFeatures(course, h)), ...shapes.map(shapeFeature)];
  const file: FeatureCollection & Record<string, unknown> = {
    type: 'FeatureCollection',
    name: pack.name,
    attribution: [...new Set([...pack.attribution, ...(course.edits.length ? ['Aerial photos behind the player’s changes: Toitū Te Whenua LINZ, CC BY 4.0'] : [])])],
    golfCaddie: {
      app: APP,
      version: VERSION,
      help: HELP,
      course: pack.id,
      what,
      exportedAt: now.toISOString(),
      mapDate: pack.osmTimestamp,
      print: print(features),
      changes: round(ownChanges(course)),
      scorecards: course.cards,
    },
    features,
  };
  return JSON.stringify(file);
}
export const exportName = (course: Course, what: 'course' | 'mine' = 'course'): string => `${course.id}${what === 'mine' ? '-my-changes' : ''}.geojson`;

// ---- Reading one ----

export interface Shared {
  /** 'other' was made by another tool, or changed in one after the app made it. */
  from: 'course' | 'mine' | 'other';
  /** For `saveEdits` and `saveCard`. None of these replace anything the player did. */
  changes: Change[];
  cards: Scorecard[];
  /** These would replace something the player did on this phone. Save them only if they say so. */
  replacing: { changes: Change[]; cards: Scorecard[]; words: string[] };
  /** What saving would do, a line each. Empty when there is nothing new in the file. */
  words: string[];
  /** What was left out, and why. */
  ignored: string[];
}

const NOT_A_MAP = 'That file isn’t a course the app can read. It needs to be a GeoJSON file.';
const DAMAGED = 'That file is damaged, so nothing was loaded.';
export const TOO_BIG = 'That file is too big to be a golf course.';

/** Reads a file against the course on this phone, or throws a message fit to show the player. */
export function readShared(text: string, course: Course): Shared {
  if (text.length > MAX_FILE_BYTES) throw new Error(TOO_BIG);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(NOT_A_MAP);
  }
  if (isObject(data) && data.type === 'Feature') data = { type: 'FeatureCollection', features: [data] };
  if (!isObject(data) || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error(NOT_A_MAP);
  if (data.features.length > MAX_FEATURES) throw new Error(TOO_BIG);
  const own = Object.hasOwn(data, 'golfCaddie') ? data.golfCaddie : undefined;
  if (own === undefined) return compare(course, 'other', readPlain(data.features, course), []);

  if (!isObject(own) || own.app !== APP || typeof own.version !== 'number' || typeof own.course !== 'string') throw new Error(DAMAGED);
  if (own.version > VERSION) throw new Error('That file is from a newer version of the app. Update the app, then try again.');
  if (own.course !== course.id) throw new Error(`That file is for ${typeof data.name === 'string' && data.name ? clean(data.name) : 'another course'}, not for ${course.original.name}.`);
  const { changes, scorecards } = own;
  if (!Array.isArray(changes) || !Array.isArray(scorecards) || changes.length > MAX_CHANGES || scorecards.length > MAX_CARDS) throw new Error(DAMAGED);
  if (!changes.every(isChange) || !scorecards.every(isScorecard) || !scorecards.every((c) => c.courseId === course.id)) throw new Error(DAMAGED);
  const near = nearCourse(course);
  // Tidying up a name can leave nothing of it. What isn't fit to be saved here would spoil every backup made after.
  const copies = changes.map(copyChange);
  if (!copies.every((c) => isChange(c) && pointsOf(c).length <= MAX_POINTS && pointsOf(c).every(near))) throw new Error(DAMAGED);
  const cards = scorecards.map(copyCard);
  if (own.print !== print(data.features)) {
    const plain = readPlain(data.features, course);
    // Something taken off leaves no shape behind, so only the app's own part of the file knows about it.
    const ids = new Set(data.features.map((x) => (isObject(x) ? x.id : null)));
    const off = copies.filter((c) => c.value === null && (c.field === 'hole' || c.field === 'shape') && !ids.has(c.target));
    const missing = own.what === 'course' && own.mapDate === course.original.osmTimestamp ? course.original.features.filter((x) => !ids.has(x.id) && !off.some((c) => c.target === x.id)).length : 0;
    const notes = missing ? [`${count(missing, 'shape is', 'shapes are')} missing from the file. ${missing === 1 ? 'It stays' : 'They stay'} on this phone.`] : [];
    return compare(course, 'other', { ...plain, changes: [...off, ...plain.changes], ignored: [...notes, ...plain.ignored] }, cards);
  }
  return compare(course, own.what === 'mine' ? 'mine' : 'course', { changes: copies, ignored: [] }, cards);
}

/** Printable, one line, and short enough for a button. */
const clean = (s: string, max = 60): string => [...s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()].slice(0, max).join('');
const at = (p: LngLat): LngLat => [r7(p[0]), r7(p[1])];
const copyGeometry = (g: Geometry): Geometry =>
  g.type === 'Point' ? { type: g.type, coordinates: at(g.coordinates) } : g.type === 'LineString' ? { type: g.type, coordinates: g.coordinates.map(at) } : { type: g.type, coordinates: g.coordinates.map((r) => r.map(at)) };

/** Only the parts that are known, so nothing else in a file gets onto the phone. */
function copyChange(c: Change): Change {
  const { target } = c;
  switch (c.field) {
    case 'hole':
      return { field: c.field, target, value: c.value && { number: c.value.number, line: c.value.line.map(at) } };
    case 'number':
      return { field: c.field, target, value: c.value };
    case 'line':
      return { field: c.field, target, value: c.value.map(at) };
    case 'green':
      return { field: c.field, target, value: { centre: at(c.value.centre), front: c.value.front && at(c.value.front), back: c.value.back && at(c.value.back) } };
    case 'tee': {
      const name = c.value && clean(c.value.name);
      return { field: c.field, target, key: (name ?? clean(c.key)).toLowerCase(), value: c.value && { name: name!, colour: c.value.colour, point: at(c.value.point), accuracyM: c.value.accuracyM } };
    }
    case 'shape':
      return { field: c.field, target, value: c.value && { kind: c.value.kind, geometry: copyGeometry(c.value.geometry), ...(c.value.name ? { name: clean(c.value.name) } : {}) } };
  }
}
const copyCard = (c: Scorecard): Scorecard => ({
  id: c.id,
  courseId: c.courseId,
  loopId: c.loopId,
  tee: clean(c.tee),
  colour: c.colour,
  gender: c.gender,
  holes: c.holes.map((h) => ({ number: h.number, par: h.par, strokeIndex: h.strokeIndex, lengthM: h.lengthM, ...(h.fromMap ? { fromMap: [...h.fromMap] } : {}) })),
  ...(c.unit ? { unit: c.unit } : {}),
  rating: c.rating,
  slope: c.slope,
  updatedAt: c.updatedAt,
});

const corners = (g: Geometry): LngLat[] => (g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' ? g.coordinates : g.coordinates.flat());
function pointsOf(c: Change): LngLat[] {
  switch (c.field) {
    case 'hole':
      return c.value?.line ?? [];
    case 'number':
      return [];
    case 'line':
      return c.value;
    case 'green':
      return [c.value.centre, c.value.front, c.value.back].filter((p) => p !== null);
    case 'tee':
      return c.value ? [c.value.point] : [];
    case 'shape':
      return c.value ? corners(c.value.geometry) : [];
  }
}
function nearCourse(course: Course): (p: LngLat) => boolean {
  const { centre, boundary, holes } = course.original;
  const far = Math.max(0, ...boundary.flatMap((p) => p[0] ?? []).map((p) => distanceM(centre, p)), ...holes.map((h) => distanceM(centre, h.green.centre)));
  return (p) => distanceM(centre, p) <= far + REACH_M;
}

// ---- Someone else's file ----

interface Read {
  changes: Change[];
  ignored: string[];
  /** Ids of what the file has a version of, changed or not. */
  taken?: Set<string>;
}

/** An id this app would know: ours, or the way other tools write OpenStreetMap's. */
function mapId(x: Record<string, unknown>, tags: Record<string, unknown>): string {
  const id = [tags.id, x.id, tags['@id']].find((v): v is string => typeof v === 'string' && v.length < 200) ?? '';
  const m = /^(node|way|relation)\/(\d+)$/.exec(id);
  return m ? `osm:${m[1]![0]}${m[2]}` : id;
}

/** Drops heights, closes nothing, invents nothing. Null when it isn't a shape the app can use. */
function readGeometry(g: unknown): Geometry[] | null {
  if (!isObject(g)) return null;
  const flat = (v: unknown, depth: number): unknown =>
    !Array.isArray(v) || v.length > MAX_POINTS ? null : depth === 0 ? (v.length <= 4 ? [v[0], v[1]] : null) : v.map((x) => flat(x, depth - 1));
  const make = (type: string, coordinates: unknown): Geometry | null => {
    const out = { type, coordinates };
    return isGeometry(out) && corners(out).length <= MAX_POINTS ? copyGeometry(out) : null;
  };
  const many = (type: string, depth: number): Geometry[] | null => {
    if (!Array.isArray(g.coordinates) || g.coordinates.length > 200) return null;
    const all = g.coordinates.map((c) => make(type, flat(c, depth)));
    return all.length && all.every((x) => x !== null) ? all : null;
  };
  switch (g.type) {
    case 'Point':
    case 'LineString':
    case 'Polygon': {
      const one = make(g.type, flat(g.coordinates, { Point: 0, LineString: 1, Polygon: 2 }[g.type]));
      return one && [one];
    }
    case 'MultiPolygon':
      return many('Polygon', 2);
    case 'MultiLineString':
      return many('LineString', 1);
    default:
      return null;
  }
}

/** Where an unreadable shape starts, to work out what is wrong with it. */
function firstPoint(g: unknown): LngLat {
  let v = isObject(g) ? g.coordinates : null;
  while (Array.isArray(v) && Array.isArray(v[0])) v = v[0];
  return Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[0], v[1]] : [0, 0];
}

/** The same line or outline, whichever way round it was drawn and wherever it starts. */
function sameGeometry(a: Geometry, b: Geometry): boolean {
  if (a.type !== b.type) return false;
  const match = (p: LngLat[], q: LngLat[]): boolean => p.length === q.length && p.every((x, i) => Math.abs(x[0] - q[i]![0]) < 1.5e-7 && Math.abs(x[1] - q[i]![1]) < 1.5e-7);
  if (a.type !== 'Polygon') return match(corners(a), corners(b));
  const other = (b as typeof a).coordinates;
  return a.coordinates.length === other.length && a.coordinates.every((r, i) => {
    const open = r.slice(0, -1);
    const q = other[i]!.slice(0, -1);
    const start = q.findIndex((p) => match([open[0]!], [p]));
    if (start < 0) return false;
    const turned = [...q.slice(start), ...q.slice(0, start)];
    return match(open, turned) || match(open, [turned[0]!, ...turned.slice(1).reverse()]);
  });
}

/** Near enough that having both would add nothing. */
const sameLine = (a: LngLat[], length: number, b: LngLat[]): boolean =>
  distanceM(a[0]!, b[0]!) < 5 && distanceM(a.at(-1)!, b.at(-1)!) < 5 && !resized(length, measure({ type: 'LineString', coordinates: b }).size);
function sameShape(a: Geometry, b: Geometry): boolean {
  const [x, y] = [measure(a), measure(b)];
  return a.type === b.type && distanceM(x.at, y.at) < 3 && !resized(x.size, y.size);
}

function readPlain(list: unknown[], course: Course): Read {
  const { pack, original } = course;
  const near = nearCourse(course);
  const changes: Change[] = [];
  const left = new Map<string, number>();
  const leave = (why: string): void => void left.set(why, (left.get(why) ?? 0) + 1);
  const greens = new Map<string, Partial<Record<string, LngLat>>>();
  const known = new Map(pack.features.map((x) => [x.id, x]));
  const onMap = new Map(original.features.map((x) => [x.id, x]));
  const byName = new Set([...known.keys(), ...onMap.keys(), ...[...pack.holes, ...original.holes].flatMap((h) => [h.id, mapLine(h.id)])]);
  /** Holes here and in the file, for the tees and greens marked on them, and what the file calls the ones that are here. */
  const holes: Spotted[] = [...pack.holes];
  const names = new Map<string, string>();
  /** A second one in the same place as something in the file is a thing of its own. */
  const taken = new Set<string>();
  const free = <T extends { id: string }>(x: T | undefined): T | undefined => (x && !taken.has(x.id) ? x : undefined);
  let sizes: { x: CourseFeature; at: LngLat }[] | undefined;
  const isHere = (kind: FeatureKind, g: Geometry): boolean => {
    const { at: p } = measure(g);
    // Latitude first, as a file can hold thousands: a ten-thousandth of a degree is 11 m.
    return (sizes ??= pack.features.map((x) => ({ x, at: measure(x.geometry).at }))).some((y) => y.x.kind === kind && Math.abs(y.at[1] - p[1]) < 1e-4 && sameShape(y.x.geometry, g));
  };
  let golf = 0;
  let flipped = 0;
  let grid = 0;
  let far = 0;
  const f = localFrame(pack.centre);

  const things = list.flatMap((x) => {
    if (!isObject(x) || x.type !== 'Feature') {
      leave('damaged');
      return [];
    }
    const raw = isObject(x.properties) ? x.properties : {};
    // Some tools keep OpenStreetMap's tags one level down.
    const props = { ...raw, ...(isObject(raw.tags) ? raw.tags : {}) } as Record<string, unknown>;
    const id = mapId(x, props);
    return [{ x, props, id, rank: (props.golf === 'hole' ? 0 : 2) + (byName.has(id) ? 0 : 1) }];
  });
  // Holes first, for what is marked on them, and what is known by name before what is only in the same place.
  things.sort((a, b) => a.rank - b.rank);

  for (const { x, props, id } of things) {
    const tag = (k: string): string => (typeof props[k] === 'string' || typeof props[k] === 'number' ? String(props[k]).slice(0, 200) : '');
    const role = tag('role');
    const kind = KIND_OF.get(`golf=${tag('golf')}`) ?? KIND_OF.get(`natural=${tag('natural')}`) ?? KIND_OF.get(`waterway=${tag('waterway')}`) ?? (isKind(props.kind) && (known.has(id) || onMap.has(id)) ? props.kind : null);
    const isHole = tag('golf') === 'hole';
    if (!isHole && !kind && !role) {
      leave(tag('golf') === 'pin' ? 'pin' : 'other');
      continue;
    }
    const shapes = readGeometry(x.geometry);
    if (!shapes) {
      const [a, b] = firstPoint(x.geometry);
      if (near([b, a])) flipped++;
      else if (Math.abs(a) > 180 || Math.abs(b) > 180) grid++;
      else leave('damaged');
      continue;
    }
    const own = shapes.length === 1 ? known.get(id) : undefined;
    // Where the file only has what the map has, there is nothing to load. What this player did about it stands.
    const same = [own, onMap.get(id)].some((y) => shapes.length === 1 && y?.kind === kind && sameGeometry(y.geometry, shapes[0]!));
    if (!same && !shapes.flatMap(corners).every(near)) {
      far++;
      continue;
    }
    golf++;
    if (same) {
      taken.add(id);
      continue;
    }

    if (role || (kind === 'tee' && shapes[0]!.type === 'Point')) {
      const spot = shapes[0]!.type === 'Point' ? shapes[0]!.coordinates : null;
      const part = /^green (middle|front|back)$/.exec(role)?.[1];
      const h = holes.find((y) => y.id === (names.get(tag('hole')) ?? tag('hole'))) ?? holeFor(holes, holeNumbers({ ref: tag('ref') })[0], spot);
      const colour = TEE_COLOURS.find((c) => c === parts(tag('tee'))[0]?.toLowerCase()) ?? null;
      const name = clean(tag('name')) || (colour ? colour[0]!.toUpperCase() + colour.slice(1) : '');
      if (!spot || !h) leave('spot');
      else if (part) greens.set(h.id, { ...greens.get(h.id), [part]: spot });
      else if (name) {
        const now = course.teeSpots[h.id]?.find((t) => t.name.toLowerCase() === name.toLowerCase());
        if (!now || distanceM(now.point, spot) > 0.1) changes.push({ field: 'tee', target: h.id, key: name.toLowerCase(), value: { name, colour: colour as TeeColour | null, point: spot, accuracyM: null } });
      } else leave('spot');
      continue;
    }

    if (isHole) {
      const line = shapes.length === 1 && shapes[0]!.type === 'LineString' ? shapes[0]!.coordinates : null;
      if (!line || !isLine(line) || measure(shapes[0]!).size < 1) {
        leave('damaged');
        continue;
      }
      const numbers = holeNumbers({ ref: tag('ref'), name: tag('name') });
      const called = (all: Hole[], number: number | null): Hole | undefined => {
        const named = id ? all.filter((h) => h.id === id || mapLine(h.id) === id) : [];
        return named.find((y) => y.number === number) ?? (named.length === 1 && numbers.length < 2 ? named[0] : undefined);
      };
      const is = (h: Hole): boolean => [line, [...line].reverse()].some((l) => sameGeometry({ type: 'LineString', coordinates: h.line }, { type: 'LineString', coordinates: l }));
      for (const number of numbers.length ? numbers : [null]) {
        const map = called(original.holes, number);
        const mine = called(pack.holes, number);
        const h = mine ?? (map ? undefined : free(twinHole(pack.holes, { number, line })));
        if (h ?? map) taken.add((h ?? map)!.id);
        if (h) {
          names.set(id, h.id);
          // Someone else's line for the same hole is only worth having when it is really different.
          if (!(mine ? is(h) : sameLine(h.line, h.lineLengthM, line)) && !(map && is(map))) changes.push({ field: 'line', target: h.id, value: line });
          if (number !== null && h.number !== number && map?.number !== number) changes.push({ field: 'number', target: h.id, value: number });
          continue;
        }
        // One that this player took off the map comes back only if they say so.
        if (map && map.number === number && is(map)) continue;
        const target = map?.id ?? (isMine(id) && numbers.length < 2 ? id : newTarget());
        changes.push({ field: 'hole', target, value: { number, line } });
        holes.push({ id: target, number, line });
        names.set(id, target);
      }
      continue;
    }

    const wants = own?.geometry.type ?? (kind === 'stream' ? 'LineString' : kind === 'out_of_bounds' ? shapes[0]!.type : 'Polygon');
    const name = clean(tag('name'));
    shapes.forEach((geometry, i) => {
      if (geometry.type !== wants || (geometry.type === 'Point' && !own) || (geometry.type === 'Polygon' && Math.abs(signedRingArea(geometry.coordinates[0]!.map(f.toXY))) < 1)) {
        leave('damaged');
        return;
      }
      const value = { kind: kind!, geometry, ...(name ? { name } : {}) };
      if (!own && isHere(kind!, geometry)) return;
      const target = own?.id ?? free(twinShape(pack.features, value))?.id ?? (i === 0 && (isMine(id) || (onMap.has(id) && !taken.has(id))) ? id : newTarget());
      taken.add(target);
      changes.push({ field: 'shape', target, value });
    });
  }

  for (const [target, p] of greens) {
    const { green, line } = holes.find((h) => h.id === target)!;
    const value = { centre: p.middle ?? green?.centre ?? line.at(-1)!, front: p.front ?? null, back: p.back ?? null };
    const same = (a: LngLat | null, b: LngLat | null): boolean => (a && b ? distanceM(a, b) < 0.1 : a === b);
    if (!green || green.source !== 'user' || !same(green.centre, value.centre) || (value.front && !same(green.front, value.front)) || (value.back && !same(green.back, value.back))) changes.push({ field: 'green', target, value });
  }

  if (!golf && flipped) throw new Error('That file has latitude and longitude the wrong way round, so nothing was loaded.');
  if (!golf && grid) throw new Error('That file uses map grid numbers. Save it again as longitude and latitude (WGS84), then try again.');
  if (!golf && far) throw new Error(`Nothing in that file is near ${course.original.name}.`);
  if (!golf && !left.has('damaged')) throw new Error('There’s nothing about golf in that file.');
  if (!golf) throw new Error(DAMAGED);
  const n = (k: string): number => left.get(k) ?? 0;
  const ignored: string[] = [];
  if (far + flipped + grid) ignored.push(`${count(far + flipped + grid, 'shape is', 'shapes are')} too far from this course.`);
  if (n('damaged')) ignored.push(`${count(n('damaged'), 'shape', 'shapes')} couldn’t be read.`);
  if (n('spot')) ignored.push(`${count(n('spot'), 'marked spot has', 'marked spots have')} no hole or tee colour.`);
  if (n('pin')) ignored.push('Flags, because they move from day to day.');
  if (n('other')) ignored.push(`${count(n('other'), 'other thing', 'other things')} the app doesn’t use, such as paths, trees and buildings.`);
  if (list.some((x) => isObject(x) && isObject(x.properties) && Object.keys(perTee(textOnly(x.properties))).concat(textOnly(x.properties).par ?? []).length)) {
    ignored.push('Pars and stroke indexes. Enter those as a scorecard.');
  }
  if (changes.length > MAX_CHANGES) throw new Error(TOO_BIG);
  return { changes: [...new Map(changes.map((c) => [editId('', c), c])).values()], ignored, taken };
}
const textOnly = (p: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(p).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])));

type Spotted = Pick<Hole, 'id' | 'number' | 'line'> & { green?: Hole['green'] };
/** The hole with this number, or else the one that starts nearest. */
function holeFor(holes: Spotted[], number: number | undefined, spot: LngLat | null): Spotted | undefined {
  if (!spot) return undefined;
  const near = holes.map((h) => ({ h, d: distanceM(spot, h.line[0]!) })).filter((x) => x.d < 150).sort((a, b) => a.d - b.d);
  return near.find((x) => x.h.number === number)?.h ?? (number === undefined && near[0] && near[0].d < 60 ? near[0].h : undefined);
}

// ---- What would change ----

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(round(a)) === JSON.stringify(round(b));

const cardBody = (x: Scorecard) => [x.tee, x.colour, x.gender, x.loopId, x.holes.map((h) => [h.number, h.par, h.strokeIndex, h.lengthM]), x.rating, x.slope, x.unit ?? 'metres'];

type GreenSpots = Extract<Change, { field: 'green' }>['value'];
/** Whether an outline drawn now would move a green this player has placed. The later of the two counts, see `playerGreen`. */
function movesGreen(g: Geometry, own: GreenSpots): boolean {
  if (g.type !== 'Polygon') return false;
  const f = localFrame(own.centre);
  const poly = g.coordinates.map((r) => r.map(f.toXY));
  const d = distToPolygon([0, 0], poly);
  return d > 0 ? d <= GREEN_REACH : [own.front, own.back].some((p) => p && nearestOnLine(f.toXY(p), poly[0]!).distance > 3);
}

/** Finds what this player has done that a change from a file would take the place of. */
function ownWork(course: Course): (c: Change) => CourseEdit | undefined {
  // Under the ids the map has now, and the latest where there are two.
  const own = [...course.edits]
    .sort((a, b) => a.updatedAt - b.updatedAt)
    .map((e): CourseEdit => (isMine(e.target) ? e : { ...e, target: locate(course.original, e)?.id ?? e.target }));
  const byId = new Map(own.map((e) => [editId(course.id, e), e]));
  const on = new Map<string, CourseEdit[]>();
  for (const e of own) on.set(e.target, [...(on.get(e.target) ?? []), e]);
  const greens = own.filter((e) => e.field === 'green');
  const shapes = own.flatMap((e): CourseFeature[] => (e.field === 'shape' && e.value ? [{ id: e.target, ...e.value }] : []));
  const outlineOf = new Map(course.original.holes.map((h) => [h.id, h.green.featureId]));
  return (c) => {
    const same = byId.get(editId(course.id, c));
    if (same) return same;
    const here = on.get(c.target) ?? [];
    const drawn = here.find((e) => e.field === 'hole' && e.value);
    switch (c.field) {
      case 'hole':
        // Taking off a hole hides whatever this player did to it.
        return c.value ? here.find((e) => e.field !== 'tee') : here[0];
      case 'number':
      case 'line':
        return drawn;
      case 'green':
        // Holes along one line share a green.
        return greens.find((e) => mapLine(e.target) === mapLine(c.target)) ?? drawn ?? on.get(outlineOf.get(c.target) ?? '')?.find((e) => e.value);
      case 'shape': {
        const { value } = c;
        const under = value && isMine(c.target) ? twinShape(shapes, value) : undefined;
        return under ? byId.get(editId(course.id, { field: 'shape', target: under.id })) : value?.kind === 'green' ? greens.find((e) => movesGreen(value.geometry, e.value)) : undefined;
      }
      case 'tee':
        return undefined;
    }
  };
}

function compare(course: Course, from: Shared['from'], read: Read, cards: Scorecard[]): Shared {
  const mine = new Map(course.edits.map((e) => [e.id, e]));
  const own = ownWork(course);
  const holes = new Map(course.pack.holes.map((h) => [h.id, h]));
  const out: Shared = { from, changes: [], cards: [], replacing: { changes: [], cards: [], words: [] }, words: [], ignored: [...read.ignored] };
  const { original } = course;
  const removed = new Set(read.changes.flatMap((c) => (c.value === null && (c.field === 'hole' || c.field === 'shape') ? [c.target] : [])));
  /** Things they drew that are here already: from the map, where their version is a change to it, or drawn by this player too. */
  const here = new Map<string, Hole | CourseFeature>();
  let twice = 0;
  /** What the file changes already. Two things they drew in one place can't both become the map's one. */
  const taken = new Set([...(read.taken ?? []), ...read.changes.map((c) => c.target)]);
  for (const c of read.changes) {
    if (!isMine(c.target) || mine.has(editId(course.id, c)) || !c.value) continue;
    const twin = c.field === 'shape' ? twinShape(course.pack.features, c.value) : c.field === 'hole' ? twinHole(course.pack.holes, c.value) : undefined;
    if (!twin || twin.id === c.target || removed.has(twin.id) || taken.has(twin.id)) continue;
    if (!isMine(twin.id)) taken.add(twin.id);
    here.set(c.target, twin);
    if (isMine(twin.id)) twice++;
  }
  const added = new Set(read.changes.flatMap((c) => (c.field === 'hole' && isMine(c.target) ? [c.target] : [])));
  let gone = 0;
  for (const c0 of read.changes) {
    let c = c0;
    const twin = here.get(c.target);
    if (twin) {
      if (isMine(twin.id)) continue; // two people drew the same thing, and one is enough
      if (c.field === 'hole' && c.value && 'line' in twin) {
        if (sameLine(twin.line, twin.lineLengthM, c.value.line)) continue;
        c = { field: 'line', target: twin.id, value: c.value.line };
      } else if (c.field === 'shape' && c.value && 'geometry' in twin && sameShape(twin.geometry, c.value.geometry)) continue;
      else c = { ...c, target: twin.id } as Change;
    }
    if (!isMine(c.target)) {
      const now = locate(original, { ...c, id: '', courseId: course.id, updatedAt: 0 } as Course['edits'][number]);
      if (!now) {
        gone++;
        continue;
      }
      c = { ...c, target: now.id } as Change;
    } else if (c.field !== 'shape' && !added.has(c.target) && !mine.has(editId(course.id, { field: 'hole', target: c.target }))) {
      gone++;
      continue;
    }
    const was = own(c);
    if (was?.field === c.field ? sameValue(was.value, c.value) : !was && isMine(c.target) && !c.value) continue;
    const h = holes.get(c.target);
    if ((c.field === 'number' && h && h.number === c.value) || (c.field === 'line' && h && sameValue(h.line, c.value))) continue;
    (was ? out.replacing : out).changes.push(c);
  }
  for (const card of cards) {
    const was = course.cards.find((x) => x.id === card.id) ??
      course.cards.find((x) => x.tee.toLowerCase() === card.tee.toLowerCase() && x.gender === card.gender && x.loopId === card.loopId);
    if (!was) out.cards.push(card);
    else if (!sameValue(cardBody(was), cardBody(card))) out.replacing.cards.push({ ...card, id: was.id });
  }
  if (gone) out.ignored.push(`${count(gone, 'change is to something that isn’t', 'changes are to things that aren’t')} on this phone’s map. Updating the course may help.`);
  if (twice) out.ignored.push(`${count(twice, 'thing', 'things')} you had already drawn in the same place.`);
  out.words = describe(course, out.changes, out.cards);
  out.replacing.words = describe(course, out.replacing.changes, out.replacing.cards, 'Replaces');
  return out;
}

/** Changes in words, counted: "Moves the green on holes 3 and 7". */
function describe(course: Course, changes: Change[], cards: Scorecard[], cardVerb = 'Adds'): string[] {
  const words: string[] = [];
  const newNumbers = new Map(changes.flatMap((c) => (c.field === 'hole' && c.value ? [[c.target, c.value.number] as const] : [])));
  const holesOf = (test: (c: Change) => boolean): string => {
    const ids = [...new Set(changes.filter(test).map((c) => c.target))];
    const numbers = ids.map((id) => newNumbers.get(id) ?? [...course.pack.holes, ...course.original.holes].find((h) => h.id === id)?.number ?? null);
    const known = numbers.filter((n) => n !== null).sort((a, b) => a - b);
    if (!ids.length) return '';
    if (known.length < ids.length || ids.length > 6) return count(ids.length, 'hole', 'holes');
    return `${ids.length === 1 ? 'hole' : 'holes'} ${listWords(known.map(String))}`;
  };
  const say = (start: string, test: (c: Change) => boolean): void => {
    const h = holesOf(test);
    if (h) words.push(`${start} ${h}`);
  };
  // Something of the map's that this player took off.
  const here = new Set([...course.pack.holes, ...course.pack.features].map((x) => x.id));
  const isBack = (c: Change): boolean => !isMine(c.target) && !!c.value && !here.has(c.target);
  say('Puts back', (c) => c.field === 'hole' && isBack(c));
  say('Adds', (c) => c.field === 'hole' && !!c.value && isMine(c.target));
  say('Takes off', (c) => c.field === 'hole' && !c.value);
  say('Changes the number of', (c) => c.field === 'number');
  say('Changes the line of', (c) => c.field === 'line' || (c.field === 'hole' && !!c.value && !isMine(c.target) && !isBack(c)));
  say('Sets the green on', (c) => c.field === 'green');
  const tees = changes.filter((c) => c.field === 'tee' && c.value).length;
  if (tees) words.push(`Marks ${count(tees, 'tee', 'tees')}`);
  const shapes = new Map<string, Map<FeatureKind, number>>();
  for (const c of changes) {
    if (c.field !== 'shape') continue;
    const kind = c.value?.kind ?? course.original.features.find((x) => x.id === c.target)?.kind ?? 'other';
    const verb = !c.value ? 'Takes off' : isMine(c.target) ? 'Adds' : isBack(c) ? 'Puts back' : 'Redraws';
    const by = shapes.get(verb) ?? shapes.set(verb, new Map()).get(verb)!;
    by.set(kind, (by.get(kind) ?? 0) + 1);
  }
  for (const verb of ['Puts back', 'Adds', 'Redraws', 'Takes off']) {
    const by = shapes.get(verb);
    if (by) words.push(`${verb} ${listWords([...by].map(([k, n]) => countKind(k, n)))}`);
  }
  if (cards.length) words.push(`${cardVerb} ${count(cards.length, 'scorecard', 'scorecards')}: ${listWords(cards.map((c) => `${c.tee || 'no name'}, ${c.gender}`))}`);
  return words;
}
