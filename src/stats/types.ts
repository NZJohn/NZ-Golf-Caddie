/**
 * What finished rounds say about the player's own game. Everything here is worked out from the round's events, so it can
 * always be made again and is in no backup. Practice rounds never count. Only the shots of whoever holds the phone are known.
 */
import type { SwingSize } from '../caddie/calibrate.ts';
import type { Gender } from '../course/mine.ts';
import type { Format, Lie } from '../round/types.ts';

/** Goes up when the same events would give different facts, so old ones are made again. */
export const FACTS_VERSION = 1;

/** The four parts of the game. A short shot is one from within 50 m that isn't a putt. */
export const PARTS = ['driving', 'approach', 'short', 'putting'] as const;
export type Part = (typeof PARTS)[number];

/** Where a shot finished. */
export type After = Lie | 'holed' | 'water' | 'outOfBounds' | 'lost';

export interface ShotFact {
  /** `Shot.id`. */
  id: string;
  at: number;
  /** As it was called that day. The club may have gone from the bag since. */
  clubId: string | null;
  clubName: string | null;
  size: SwingSize | null;
  lie: Lie | null;
  after: After | null;
  /** Metres to the flag, or to the middle of the green if nobody moved the flag, before and after. Null when no green is mapped. 0 once holed. */
  leftM: number | null;
  nextM: number | null;
  /** Straight from where it was hit to where the ball was found. Null when that isn't known, as with a lost ball. */
  lengthM: number | null;
  /** How far out that length could be, from the position at both ends. Null when neither end came from the GPS. */
  unsureM: number | null;
  /** The target the player had, and how the shot finished against it: past (+) or short, and right (+) or left. */
  target: { distanceM: number; longM: number; rightM: number } | null;
  /** From the ball to where it finished, up is +. Null without heights. */
  climbM: number | null;
  /** Along the shot, helping is +, and across it, from the left is +. Null when there was no forecast. */
  wind: { helpKmh: number; acrossKmh: number; source: 'forecast' | 'player' } | null;
  tempC: number | null;
  altitudeM: number | null;
  part: Part;
  /** What the caddie said, so the two can be compared. Null when it said nothing. */
  advised: { clubId: string; size: SwingSize } | null;
  /** Penalty strokes that came with this shot. */
  penalties: number;
}

export interface HoleFact {
  /** `RoundHole.key`, and the hole on the map. */
  key: string;
  holeId: string;
  number: number;
  /** From the card they played off, or from the map. */
  par: number | null;
  strokeIndex: number | null;
  lengthM: number | null;
  /** Null when there is no score or they picked up. */
  strokes: number | null;
  pickedUp: boolean;
  putts: number | null;
  penalties: number;
  /** Strokes received here. */
  gets: number;
  /** On the green with two putts left for par. Null when it can't be told. */
  gir: boolean | null;
  /** The tee shot on a par 4 or 5. Null for a par 3, or when no fairway is mapped and the player hasn't said. */
  fairway: 'hit' | 'left' | 'right' | 'missed' | null;
  /** Missed the green and still took no more than two from close by. Null when there was no such chance, or it can't be told. */
  upAndDown: boolean | null;
  /** The same from a greenside bunker. */
  sandSave: boolean | null;
  /** Every stroke on the card was marked, so the shots tell the whole story. */
  whole: boolean;
  shots: ShotFact[];
}

export interface RoundFacts {
  /** The round's id. */
  id: string;
  version: number;
  /** `Round.updatedAt` and the course as they were when this was made. Different now means it is made again. */
  madeFrom: string;
  courseId: string;
  courseName: string;
  startedAt: number;
  competition: boolean;
  format: Format;
  /** The tees: a record on the whites isn't a record on the reds. */
  tees: { cardId: string | null; name: string | null; gender: Gender; rating: number | null; slope: number | null };
  handicapIndex: number | null;
  courseHandicap: number | null;
  bagId: string | null;
  /** Which holes were on the card that day: "18", "front", "back", "nine twice", or their numbers. */
  layout: string;
  holes: HoleFact[];
  /** Null unless every hole has a score. */
  strokes: number | null;
  par: number | null;
  putts: number | null;
  /** What couldn't be worked out and why, in plain words, such as "The course isn't on this phone, so distances are missing." */
  missing: string[];
}
