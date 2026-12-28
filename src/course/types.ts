import type { LngLat, Polygon } from '../geo/geo.ts';

/**
 * Where a value came from. The app must show 'estimate' values as estimates and
 * must never fill a missing value silently, so missing is `value: null`.
 */
export type Source = 'osm' | 'lidar' | 'user' | 'derived' | 'estimate' | 'none';
export interface Sourced<T> {
  value: T | null;
  source: Source;
}

export type FeatureKind =
  | 'tee'
  | 'green'
  | 'fairway'
  | 'bunker'
  | 'rough'
  | 'water'
  | 'water_hazard'
  | 'lateral_water_hazard'
  | 'stream'
  | 'pin'
  | 'wood'
  | 'tree_row'
  | 'tree'
  | 'scrub'
  | 'building'
  | 'path'
  | 'cart_track'
  | 'driving_range'
  | 'clubhouse'
  | 'out_of_bounds'
  | 'other';

export type Geometry =
  | { type: 'Point'; coordinates: LngLat }
  | { type: 'LineString'; coordinates: LngLat[] }
  | { type: 'Polygon'; coordinates: Polygon<LngLat> };

export interface CourseFeature {
  /** Stable across rebuilds, e.g. "osm:w123456" (relation parts get "/1", "/2"…). */
  id: string;
  kind: FeatureKind;
  geometry: Geometry;
  name?: string;
  /** Tag values worth keeping for display, untouched. */
  tags?: Record<string, string>;
  /** Drawn or changed by the player. */
  source?: 'user';
}

export interface Green {
  featureId: string | null;
  centre: LngLat;
  /** Edges on the approach line. Null when the green has no mapped outline. */
  front: LngLat | null;
  back: LngLat | null;
  depthM: number | null;
  /** The player has said where the middle is. */
  source?: 'user';
}

export type HoleIssue =
  | 'no-number'
  | 'duplicate-number'
  | 'no-par'
  | 'no-stroke-index'
  | 'no-green-outline'
  | 'no-tee-outline'
  | 'line-drawn-backwards'
  | 'ambiguous-green'
  | 'length-implausible';

export interface Hole {
  /** One mapped line played as two holes gives two Hole records, e.g. "osm:w123#3" and "osm:w123#12". */
  id: string;
  number: number | null;
  /** Which course this belongs to at a multi-course club, when tagged. */
  courseName: string | null;
  name: string | null;
  par: Sourced<number>;
  strokeIndex: Sourced<number>;
  /**
   * Per-tee values exactly as tagged, keyed "red" or "women:red". `strokeIndex9` is the index
   * for a 9-hole round. Units of `dist` are unverified.
   */
  byTee: Record<string, { par?: number; strokeIndex?: number; strokeIndex9?: number; dist?: number }>;
  /** Tee to green. */
  line: LngLat[];
  /** Length of `line`. This is a map measurement, not a scorecard length. */
  lineLengthM: number;
  green: Green;
  teeIds: string[];
  fairwayIds: string[];
  bunkerIds: string[];
  waterIds: string[];
  /** Ground height, metres NZVD2016, from the terrain grid. */
  teeElevationM: number | null;
  greenElevationM: number | null;
  issues: HoleIssue[];
  /** Added by the player, or its number, line or green changed by them. */
  source?: 'user';
}

/** An ordered run of holes someone can play, e.g. "Front nine". */
export interface Loop {
  id: string;
  name: string;
  holeIds: string[];
}

export interface AmbiguousAssignment {
  featureId: string;
  kind: FeatureKind;
  assignedTo: string;
  alternatives: string[];
  note: string;
}

export interface TerrainMeta {
  file: string;
  /** EPSG:2193 coordinates of the top-left corner of the grid. */
  originE: number;
  originN: number;
  resolutionM: number;
  width: number;
  height: number;
  ground: { source: 'lidar-1m' | 'contour-8m'; coverage: number; surveys: string[]; baseM: number; unitM: number };
  canopy: { source: 'lidar-dsm-minus-dem'; coverage: number; surveys: string[]; unitM: number } | null;
  bytes: number;
}

export interface CoursePack {
  schema: 1;
  id: string;
  name: string;
  builtAt: string;
  osmTimestamp: string;
  osmIds: string[];
  centre: LngLat;
  boundary: Polygon<LngLat>[];
  website: string | null;
  holes: Hole[];
  loops: Loop[];
  features: CourseFeature[];
  ambiguous: AmbiguousAssignment[];
  terrain: TerrainMeta | null;
  attribution: string[];
}
