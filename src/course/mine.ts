/** What the player adds to a course. Kept apart from the pack, so new map data never wipes it. */
import type { LngLat } from '../geo/geo.ts';
import type { CoursePack, FeatureKind, Geometry } from './types.ts';

export type Gender = 'men' | 'women';
export const TEE_COLOURS = ['black', 'blue', 'white', 'yellow', 'gold', 'silver', 'green', 'red', 'orange', 'purple'] as const;
export type TeeColour = (typeof TEE_COLOURS)[number];

export interface ScorecardHole {
  /** The number printed on the card, which is also the hole's number on the map. */
  number: number;
  par: number | null;
  strokeIndex: number | null;
  lengthM: number | null;
  /** Filled in from the map and not yet checked against the card by the player. */
  fromMap?: ('par' | 'strokeIndex')[];
}

/** One line of a club's card: one set of tees for men or for women, over one loop of holes. */
export interface Scorecard {
  id: string;
  courseId: string;
  /** A loop's id from the pack, or 'all' where the pack has none. */
  loopId: string;
  /** As the club names it, such as "White" or "Forward". */
  tee: string;
  colour: TeeColour | null;
  gender: Gender;
  holes: ScorecardHole[];
  /** What the card is printed in. Lengths are kept in metres, unrounded, so the printed number comes back exactly. */
  unit?: 'metres' | 'yards';
  rating: number | null;
  slope: number | null;
  updatedAt: number;
}

/**
 * One changed thing. `target` is the id of a hole or a feature in the pack, or a new id starting
 * "user:" for something the player drew. A null value means the player removed it.
 */
export type Change =
  | { field: 'hole'; target: string; value: { number: number | null; line: LngLat[] } | null }
  | { field: 'number'; target: string; value: number | null }
  /** Tee to green. */
  | { field: 'line'; target: string; value: LngLat[] }
  | { field: 'green'; target: string; value: { centre: LngLat; front: LngLat | null; back: LngLat | null } }
  /** `key` is the tee's name in lower case, so each hole can have one spot for each set of tees. */
  | { field: 'tee'; target: string; key: string; value: TeeSpot | null }
  | { field: 'shape'; target: string; value: { kind: FeatureKind; geometry: Geometry; name?: string } | null };

export interface TeeSpot {
  name: string;
  colour: TeeColour | null;
  point: LngLat;
  /** Metres either way, when it was marked by standing there. Null when it was placed on the photo. */
  accuracyM: number | null;
}

/** What the map showed when the player made a change, so that newer map data can be compared with it. */
export interface Was {
  /** Date of the map data. */
  map: string;
  /** The hole's number on the map, or for a shape the number of the hole it belongs to. */
  hole: number | null;
  /** The middle of an outline, or the tee end of a hole. Null for something that wasn't on the map. */
  at: LngLat | null;
  /** The green end of a hole. */
  to: LngLat | null;
  /** Square metres of an outline, metres of a line. */
  size: number | null;
}

export type CourseEdit = Change & { id: string; courseId: string; updatedAt: number; was?: Was };

/** The same thing changed twice is one record, on this phone and in every backup. */
export const editId = (courseId: string, c: Pick<Change, 'field' | 'target'> & { key?: string }): string =>
  [courseId, c.field, c.target, c.key].filter((x) => x !== undefined).join('|');

/** Something the player added, as against something on the map that they changed. */
export const isMine = (id: string): boolean => id.startsWith('user:');
export const newTarget = (): string => `user:${crypto.randomUUID()}`;
/** Two holes played along one line on the map have this in common. */
export const mapLine = (id: string): string => id.split('#')[0]!;
/** The separate parts of one shape on the map have this in common. */
export const mapShape = (id: string): string => id.split('/')[0]!;

/** Whether the player has starred a course, and when they last opened it. */
export interface MyCourse {
  id: string;
  favourite: boolean;
  openedAt: number | null;
  /** When the star was put on or taken off. Opening the course isn't counted, or it would beat a star in an older backup. */
  updatedAt: number;
}

/** A downloaded course with the player's changes applied. This is what every screen reads. */
export interface Course {
  id: string;
  /** With the player's changes. Changed values have the source 'user'. */
  pack: CoursePack;
  /** As it came from the map. */
  original: CoursePack;
  teeSpots: Record<string, TeeSpot[]>;
  cards: Scorecard[];
  edits: CourseEdit[];
  /**
   * Changes the map has moved on from: the thing has gone from the map, or the map now draws it differently.
   * The player is asked what to do. See `orphanChoices` in update.ts.
   */
  orphans: CourseEdit[];
  /** Set while a competition is on, when the heights are left out. What survey there is, so the course isn't said to have none. */
  heightsHidden?: { ground: 'lidar-1m' | 'contour-8m' | null; canopy: boolean };
}
