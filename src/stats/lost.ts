/** Where the player loses shots, and how the caddie's club compares with their own. Pure. Uses the caddie's own strokes table, so everything is approximate. */
import type { StrokesTable } from '../caddie/caddie.ts';
import type { Part, RoundFacts } from './types.ts';

export interface PartLoss {
  part: Part;
  /** Strokes lost (+) or gained (−) for 18 holes, against the target handicap. */
  lost: number;
  /** The same against the player's own average over earlier rounds. Null with too few. */
  againstSelf: number | null;
  shots: number;
}
export interface Practise {
  title: string;
  /** Why, with the player's own numbers in it. */
  why: string;
  /** What to do about it, in a line. */
  how: string;
}
export interface WhereLost {
  parts: PartLoss[];
  practise: Practise[];
  /** Holes that had every shot marked, out of those played. Few of them means a rough answer. */
  holesUsed: number;
  holesPlayed: number;
}
export function whereLost(_rounds: RoundFacts[], _table: StrokesTable | null, _target: number | null): WhereLost | null {
  return null;
}

/** Shots where the player hit the caddie's club against those where they chose another, by strokes lost on average. */
export interface CaddieCheck {
  followed: { shots: number; lost: number };
  own: { shots: number; lost: number };
}
export function caddieCheck(_rounds: RoundFacts[], _table: StrokesTable | null): CaddieCheck | null {
  return null;
}
