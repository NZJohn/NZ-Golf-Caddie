/**
 * What the player's own shots say about each club: how far it really goes, how much it scatters, which way it misses.
 * Pure. Nothing here changes the bag: the player is asked first.
 */
import type { SwingSize } from '../caddie/calibrate.ts';
import type { Lie } from '../round/types.ts';
import type { RangeSession } from '../range/types.ts';
import type { RoundFacts } from './types.ts';
import type { Bag, Club } from '../bag/model.ts';

/** One full story of a club, for one lie or for all of them. Distances are as if on level ground on a still day, in the air the bag was measured in. */
export interface ClubRecord {
  clubId: string;
  size: SwingSize;
  /** Null for every lie together. */
  lie: Lie | null;
  /** Shots that could be used, and those left out as mishits, part swings or too unsure. */
  shots: number;
  leftOut: number;
  /** Middle one of the good shots. Total is where the ball stopped, carry is worked back from it. */
  totalM: number;
  carryM: number;
  /** About two in three finish within this of the middle, long or short, and side to side. */
  depthM: number;
  sideM: number;
  /** Middle of where they finish against the target, right is +. */
  rightM: number;
  /** In words: "Usually short and right". Null when there is no pattern. */
  miss: string | null;
}

/** "Your 7-iron is averaging 127, not 135." */
export interface Suggestion {
  clubId: string;
  size: SwingSize;
  fromM: number;
  toM: number;
  shots: number;
  /** How far out `toM` could still be. */
  unsureM: number;
}

/** The player's own scatter, for the caddie to use in place of the guess from a handicap. Shares of the carry. */
export interface LearnedSpread {
  clubId: string;
  /** Two in three within this, as a share of the carry. */
  depth: number;
  side: number;
  /** Middle of the shots to the right (+) or left of the target, as a share of the carry. */
  right: number;
  shots: number;
}

export interface Learned {
  bagId: string;
  records: ClubRecord[];
  suggestions: Suggestion[];
  spreads: LearnedSpread[];
}

export function learn(bag: Bag, _clubs: Club[], _rounds: RoundFacts[], _range: RangeSession[]): Learned {
  return { bagId: bag.id, records: [], suggestions: [], spreads: [] };
}
