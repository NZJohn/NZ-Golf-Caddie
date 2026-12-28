/** A first guess at a hole's score, from the shots that were marked on it. Pure. */
import type { Course } from '../course/mine.ts';
import { localFrame, nearestOnLine, type LngLat } from '../geo/geo.ts';
import { mapHoleOf, shotsOn, tally } from './holes.ts';
import type { HoleScore, RoundHole, RoundState } from './types.ts';

export interface FromMarks {
  score: HoleScore;
  /** Shots marked before the ball was on the green. */
  shots: number;
  /** No putts were marked, so two were put in. */
  puttsGuessed: boolean;
}
/** Whether a place on the green is nearer its edge than the position could be out. */
export function onEdge(course: Course, h: RoundHole, at: LngLat, accuracyM: number): boolean {
  const g = course.pack.features.find((f) => f.id === mapHoleOf(course, h)?.green.featureId)?.geometry;
  if (g?.type !== 'Polygon') return true;
  const f = localFrame(at);
  return g.coordinates.some((ring) => nearestOnLine([0, 0], ring.map(f.toXY)).distance < accuracyM);
}
/** Null when nothing was marked there, or when nobody has said yet which of two balls counts. */
export function fromMarks(state: RoundState, key: string): FromMarks | null {
  const { strokes, putts: green, penalties, undecided } = tally(state, key);
  // One mark on the very edge is a chip that the GPS put on the green more often than the only putt someone stopped to mark.
  const chip = green === 1 && shotsOn(state, key).some((x) => x.edge && x.lie === 'green' && !x.provisional);
  const putts = chip ? 0 : green;
  const shots = strokes - putts - penalties;
  if (undecided || shots + putts === 0) return null;
  const puttsGuessed = putts === 0;
  const all = puttsGuessed ? 2 : putts;
  return { score: { strokes: shots + all + penalties, putts: all, penalties, pickedUp: false }, shots, puttsGuessed };
}
