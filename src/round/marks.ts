/** What a hole's marked shots come to, for its score. Pure. */
import type { Course } from '../course/mine.ts';
import { distanceM, localFrame, nearestOnLine, type LngLat } from '../geo/geo.ts';
import { mapHoleOf, shotsOn, tally } from './holes.ts';
import type { HoleScore, RoundHole, RoundState, Shot } from './types.ts';

export interface FromMarks {
  /** Marked shots that weren't putts. */
  shots: number;
  /** Marked putts. */
  putts: number;
  penalties: number;
  /** The ball may have been putted since the last mark, so only the player knows how many more there were. */
  asks: boolean;
}
/** Whether a place on the green is nearer its edge than the position could be out. */
export function onEdge(course: Course, h: RoundHole, at: LngLat, accuracyM: number): boolean {
  const g = course.pack.features.find((f) => f.id === mapHoleOf(course, h)?.green.featureId)?.geometry;
  if (g?.type !== 'Polygon') return true;
  const f = localFrame(at);
  return g.coordinates.some((ring) => nearestOnLine([0, 0], ring.map(f.toXY)).distance < accuracyM);
}

/** From this near, walking to the hole to pick the ball out is no further than the GPS is out. */
const SHORT_PUTT_M = 3;
/** Walked this far from where they putted. */
const WALKED_M = 4;
/** A position further out than this can't tell whether they have walked across a green. */
const ROUGH_M = 8;
/**
 * Whether the ball may have been hit again since its last mark. A mark is made before the shot, so with nothing moved since,
 * that shot is the one that went in. `now` is where the ball or the player is, or null when it isn't known to have moved.
 */
export function movedSince(last: Pick<Shot, 'from' | 'accuracyM'>, flag: LngLat | null, now: { at: LngLat; accuracyM: number | null } | null): boolean {
  if (!now) return false;
  const went = distanceM(last.from, now.at);
  if (now.accuracyM === null) return went > 0.5; // put on the map by hand, so it was meant
  if (flag && distanceM(last.from, flag) <= SHORT_PUTT_M) return false;
  return went > WALKED_M || Math.max(now.accuracyM, last.accuracyM ?? 0) > ROUGH_M;
}

/**
 * Null when nothing was marked there, or when nobody has said yet which of two balls counts. `moved` is `movedSince`, and
 * `wentIn` is the player saying that the last shot they marked went in.
 */
export function fromMarks(state: RoundState, key: string, { moved = true, wentIn = false } = {}): FromMarks | null {
  const { strokes, putts: green, penalties, undecided } = tally(state, key);
  if (undecided || strokes - penalties === 0) return null;
  const last = shotsOn(state, key).findLast((x) => !x.provisional);
  const asks = !wentIn && (moved || !!last?.dead || last?.lie !== 'green');
  // One mark on the very edge is a chip that the GPS put on the green more often than the only putt someone stopped to mark.
  const chip = asks && green === 1 && shotsOn(state, key).some((x) => x.edge && x.lie === 'green' && !x.provisional);
  const putts = chip ? 0 : green;
  return { shots: strokes - putts - penalties, putts, penalties, asks };
}
/** The score, with this many putts after the last one marked. */
export const withPutts = (m: FromMarks, more: number): HoleScore => ({ strokes: m.shots + m.putts + more + m.penalties, putts: m.putts + more, penalties: m.penalties, pickedUp: false });

const some = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
/** "7 shots to the green and 2 putts: 9." What was counted, so that a wrong one is seen. */
export function countWords({ strokes, putts, penalties }: HoleScore): string {
  if (strokes === null) return '';
  if (putts === null) return `${strokes} in all.`;
  const shots = strokes - putts - penalties;
  const parts = [`${some(shots, 'shot')}${putts ? ' to the green' : ''}`, ...(penalties ? [some(penalties, 'penalty stroke')] : []), putts ? some(putts, 'putt') : 'no putts'];
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}: ${strokes}.`;
}
