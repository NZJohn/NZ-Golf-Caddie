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
  /**
   * Metres to the flag, or to the middle of the green if nobody moved the flag, before and after. Null when no green is mapped. 0 once holed.
   * After a penalty, `nextM` is from where the next one was played. It is null for the last shot marked when putts that nobody marked came after.
   */
  leftM: number | null;
  nextM: number | null;
  /** Straight from where it was hit to where the ball was found. Null when that isn't known, as with a lost ball. */
  lengthM: number | null;
  /** About two times in three the length is no further out than this, from the position at both ends. Null when neither end came from the GPS. */
  unsureM: number | null;
  /**
   * Only for one that finished on the green when nobody marked where, as when the putts aren't marked. How far off the near and far
   * edges are, the sides of the green against the line to the target, left being −, and the climb to the middle.
   */
  green?: { frontM: number; backM: number; leftM: number; rightM: number; climbM: number | null } | null;
  /** The target the player had, and how the shot finished against it: past (+) or short, and right (+) or left. */
  target: { distanceM: number; longM: number; rightM: number } | null;
  /** From the ball to where it finished, up is +. Null without heights. */
  climbM: number | null;
  /** How the ground climbs (+) or falls along the shot where it came down, percent. Null without heights. */
  landPct?: number | null;
  /** Something tall stands within a few metres of where it stopped, so it may have been what stopped it. Null without a survey. */
  byTrees?: boolean | null;
  /** The slope underfoot, as the caddie reads it: see `Stance` in ../caddie/stance.ts. Null when it isn't known, as in sand. */
  stance?: { upPct: number; rightPct: number } | null;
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
  /**
   * The tee shot on a par 4 or 5. 'missed' is short, long or a lost ball. Null for a par 3, for a hole with no fairway on the map, which is
   * most courses, or when nobody marked where the ball was found.
   */
  fairway: 'hit' | 'left' | 'right' | 'missed' | null;
  /** Missed the green and still took no more than two from close by. Null when there was no such chance, or it can't be told. */
  upAndDown: boolean | null;
  /** The same from a greenside bunker. */
  sandSave: boolean | null;
  /** Every stroke on the card was marked, so the shots tell the whole story. */
  whole: boolean;
  /** Every stroke before the putts was marked, so the shots tell the story as far as the green. Most people don't stop to mark putts. True when `whole` is. */
  toGreen?: boolean;
  /**
   * Strokes on the card that nobody marked, leaving out putts. Over 0, one of the lengths here is really two shots. Under 0, there are
   * more marks than strokes. Null when it can't be told.
   */
  unmarked?: number | null;
  /** How well the flag is known: put on the map, said to be at the front, middle or back, or taken to be in the middle. */
  flag?: 'placed' | 'part' | 'guess';
  /** Balls that count, in the order they were hit. A provisional that wasn't needed isn't here. */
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
  /** An Ambrose score is the team's, so it says nothing about one player. */
  format: Format;
  /** The tees: a record on the whites isn't a record on the reds. */
  tees: { cardId: string | null; name: string | null; gender: Gender; rating: number | null; slope: number | null };
  handicapIndex: number | null;
  courseHandicap: number | null;
  bagId: string | null;
  /** Which holes were on the card that day: "18", "front", "back", "nine" (a course of nine, once round), "nine twice", or their numbers as "1,2,3". */
  layout: string;
  /** In the order they were played, unplayed ones too. */
  holes: HoleFact[];
  /** Null unless every hole has a score. */
  strokes: number | null;
  par: number | null;
  putts: number | null;
  /** What couldn't be worked out and why, in plain words, such as "The course isn't on this phone, so distances are missing." */
  missing: string[];
}
