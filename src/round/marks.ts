/** A first guess at a hole's score, from the shots that were marked on it. Pure. */
import type { HoleScore, RoundState } from './types.ts';

export interface FromMarks {
  score: HoleScore;
  /** Shots marked before the ball was on the green. */
  shots: number;
  /** No putts were marked, so two were put in. */
  puttsGuessed: boolean;
}
/** Null when nothing was marked there. */
export function fromMarks(state: RoundState, key: string): FromMarks | null {
  const kept = state.shots.filter((s) => s.hole === key && !s.dead && !s.provisional);
  if (!kept.length) return null;
  const penalties = state.penalties.reduce((a, p) => a + (p.hole === key ? p.strokes : 0), 0);
  const marked = kept.filter((s) => s.lie === 'green').length;
  const shots = kept.length - marked;
  const putts = marked || 2;
  return { score: { strokes: shots + putts + penalties, putts, penalties, pickedUp: false }, shots, puttsGuessed: !marked };
}
