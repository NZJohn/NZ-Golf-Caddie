/** Strict checks on records that come from a file. They say yes only to what this app itself would have saved. */
import type { LngLat, Polygon } from '../geo/geo.ts';
import { editId, TEE_COLOURS, type Change, type CourseEdit, type MyCourse, type Scorecard, type TeeSpot } from './mine.ts';
import type { FeatureKind, Geometry } from './types.ts';

type Loose = Record<string, unknown>;
export const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isNumber = (v: unknown, min = -Infinity, max = Infinity): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
export const isWhole = (v: unknown, min: number, max: number): v is number => isNumber(v, min, max) && Number.isInteger(v);
export const isText = (v: unknown, max: number, min = 1): v is string => typeof v === 'string' && v.length >= min && v.length <= max;
export const orNull = (v: unknown, ok: (v: unknown) => boolean): boolean => v === null || ok(v);
export const list = (v: unknown, min: number, max: number, ok: (v: unknown) => boolean): boolean =>
  Array.isArray(v) && v.length >= min && v.length <= max && v.every(ok);

/** Wide limits: turning away something this app did save would make a whole backup unreadable. */
export const MAX_NAME = 200;
export const MAX_ID = 200;
/** The most detailed outline in the South Island packs has about 1,200 points. */
export const MAX_POINTS = 5000;

export const KINDS: Record<FeatureKind, true> = {
  tee: true, green: true, fairway: true, bunker: true, rough: true, water: true, water_hazard: true,
  lateral_water_hazard: true, stream: true, pin: true, wood: true, tree_row: true, tree: true, scrub: true,
  building: true, path: true, cart_track: true, driving_range: true, clubhouse: true, out_of_bounds: true, other: true,
};
export const isKind = (v: unknown): v is FeatureKind => typeof v === 'string' && Object.hasOwn(KINDS, v);

export const isLngLat = (v: unknown): v is LngLat =>
  Array.isArray(v) && v.length === 2 && isNumber(v[0], -180, 180) && isNumber(v[1], -90, 90);
export const isLine = (v: unknown): v is LngLat[] => list(v, 2, MAX_POINTS, isLngLat);
const isPolygon = (v: unknown): v is Polygon<LngLat> => list(v, 1, 100, (r) => list(r, 3, MAX_POINTS, isLngLat));
export const isGeometry = (v: unknown): v is Geometry =>
  isObject(v) &&
  ((v.type === 'Point' && isLngLat(v.coordinates)) ||
    (v.type === 'LineString' && isLine(v.coordinates)) ||
    (v.type === 'Polygon' && isPolygon(v.coordinates)));

const isHoleNumber = (v: unknown): boolean => orNull(v, (n) => isWhole(n, 1, 99));
const isColour = (v: unknown): boolean => orNull(v, (c) => (TEE_COLOURS as readonly unknown[]).includes(c));
const isTeeSpot = (v: unknown): v is TeeSpot =>
  isObject(v) && isText(v.name, MAX_NAME) && isColour(v.colour) && isLngLat(v.point) && orNull(v.accuracyM, (a) => isNumber(a, 0, 100_000));

export function isChange(v: unknown): v is Change {
  if (!isObject(v) || !isText(v.target, MAX_ID)) return false;
  const x = v.value;
  switch (v.field) {
    case 'hole':
      return x === null || (isObject(x) && isHoleNumber(x.number) && isLine(x.line));
    case 'number':
      return isHoleNumber(x);
    case 'line':
      return isLine(x);
    case 'green':
      return isObject(x) && isLngLat(x.centre) && orNull(x.front, isLngLat) && orNull(x.back, isLngLat);
    case 'tee':
      return isText(v.key, MAX_NAME) && (x === null || isTeeSpot(x));
    case 'shape':
      return x === null || (isObject(x) && isKind(x.kind) && isGeometry(x.geometry) && (x.name === undefined || isText(x.name, MAX_NAME, 0)));
    default:
      return false;
  }
}

const isWas = (v: unknown): boolean =>
  isObject(v) && isText(v.map, 40, 0) && isHoleNumber(v.hole) && orNull(v.at, isLngLat) && orNull(v.to, isLngLat) && orNull(v.size, (n) => isNumber(n, 0));

export const isCourseEdit = (v: unknown): v is CourseEdit => {
  if (!isChange(v)) return false;
  const e = v as Change & Loose;
  return (
    isText(e.courseId, MAX_ID) &&
    isNumber(e.updatedAt) &&
    (e.was === undefined || isWas(e.was)) &&
    // The id is worked out from the rest, so one that doesn't match would hide or double a change.
    e.id === editId(e.courseId, v)
  );
};

export const isScorecard = (v: unknown): v is Scorecard =>
  isObject(v) &&
  isText(v.id, MAX_ID) &&
  isText(v.courseId, MAX_ID) &&
  isText(v.loopId, MAX_ID) &&
  isText(v.tee, MAX_NAME, 0) &&
  isColour(v.colour) &&
  (v.gender === 'men' || v.gender === 'women') &&
  list(v.holes, 0, 99, (h) =>
    isObject(h) && isWhole(h.number, 1, 99) && orNull(h.par, (n) => isWhole(n, 1, 9)) &&
    orNull(h.strokeIndex, (n) => isWhole(n, 1, 99)) && orNull(h.lengthM, (n) => isNumber(n, 0, 2000)) &&
    (h.fromMap === undefined || list(h.fromMap, 0, 2, (f) => f === 'par' || f === 'strokeIndex'))) &&
  (v.unit === undefined || v.unit === 'metres' || v.unit === 'yards') &&
  orNull(v.rating, (n) => isNumber(n, 0, 999)) &&
  orNull(v.slope, (n) => isNumber(n, 0, 999)) &&
  isNumber(v.updatedAt);

export const isMyCourse = (v: unknown): v is MyCourse =>
  isObject(v) && isText(v.id, MAX_ID) && typeof v.favourite === 'boolean' && orNull(v.openedAt, isNumber) && isNumber(v.updatedAt);
