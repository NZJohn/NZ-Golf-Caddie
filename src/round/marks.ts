/** A first guess at a hole's score, from the shots that were marked on it. Pure. */
import { tally } from './holes.ts';
import type { HoleScore, RoundState } from './types.ts';

export interface FromMarks {
  score: HoleScore;
  /** Shots marked before the ball was on the green. */
  shots: number;
  /** No putts were marked, so two were put in. */
  puttsGuessed: boolean;
}
/** Null when nothing was marked there, or when nobody has said yet which of two balls counts. */
export function fromMarks(state: RoundState, key: string): FromMarks | null {
  const { strokes, putts, penalties, undecided } = tally(state, key);
  const shots = strokes - putts - penalties;
  if (undecided || shots + putts === 0) return null;
  const puttsGuessed = putts === 0;
  const all = puttsGuessed ? 2 : putts;
  return { score: { strokes: shots + all + penalties, putts: all, penalties, pickedUp: false }, shots, puttsGuessed };
}
