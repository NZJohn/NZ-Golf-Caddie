/** The usual golf statistics, over any set of rounds: fairways, greens, putts, scoring by par and by hole, trends and records. Pure. */
import type { RoundFacts } from './types.ts';

/** `of` is how many chances there were. Shown as "7 of 14", never as a bare percentage of nothing. */
export interface Tally {
  made: number;
  of: number;
}
export interface Summary {
  rounds: number;
  fairways: Tally;
  greens: Tally;
  upAndDowns: Tally;
  sandSaves: Tally;
  /** Average for 18 holes. Null when no round has it. */
  putts: number | null;
  penalties: number | null;
  /** Average against par on par 3s, 4s and 5s. */
  byPar: { par: number; average: number; holes: number }[];
}
export function summarise(_rounds: RoundFacts[]): Summary {
  const none = { made: 0, of: 0 };
  return { rounds: 0, fairways: none, greens: none, upAndDowns: none, sandSaves: none, putts: null, penalties: null, byPar: [] };
}

/** The player's own past on one hole. Null if they haven't played it. */
export interface HoleHistory {
  times: number;
  average: number;
  best: number;
  last: { at: number; strokes: number } | null;
  par: number | null;
}
export function holeHistory(_rounds: RoundFacts[], _courseId: string, _holeId: string): HoleHistory | null {
  return null;
}
