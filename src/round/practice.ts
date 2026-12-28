/** Where a practice round has got to, worked out from the same events as a real one. Pure. */
import type { Course } from '../course/mine.ts';
import type { Hole } from '../course/types.ts';
import { distanceM, distToPolygon, localFrame, type LngLat } from '../geo/geo.ts';
import { myId, shotsOn, tally } from './holes.ts';
import { finish, putts, type Finish, type PracticeSetup } from './simulate.ts';
import type { HoleScore, PenaltyKind, Round, RoundState, Shot } from './types.ts';

export interface PracticeBall {
  at: LngLat;
  /** The shot that put it there. Null on the tee. */
  last: { shot: Shot; finish: Finish } | null;
  /** In water or out of bounds, and the penalty hasn't been taken yet. */
  penalty: { why: Extract<PenaltyKind, 'water' | 'outOfBounds'>; drop: LngLat } | null;
  onGreen: boolean;
  /** There is a score for the hole, so the ball is in it. */
  holed: boolean;
}

/** Where a player tees off: the spot placed for their set of tees, or else where the hole's line starts. */
export function teeAt(course: Course, round: Round, hole: Hole): LngLat {
  const me = round.players.find((p) => p.me) ?? round.players[0];
  const tee = round.cards.find((c) => c.id === me?.cardId)?.tee.toLowerCase();
  return course.teeSpots[hole.id]?.find((s) => s.name.toLowerCase() === tee)?.point ?? hole.line[0] ?? hole.green.centre;
}

/** With no outline mapped, this near the middle is taken to be on the green. */
const GREEN_M = 12;
/** A ball on the fringe is putted too. */
const FRINGE_M = 1;
export function onGreen(course: Course, hole: Hole, at: LngLat): boolean {
  const g = course.pack.features.find((f) => f.id === hole.green.featureId)?.geometry;
  if (g?.type !== 'Polygon') return distanceM(at, hole.green.centre) <= GREEN_M;
  const f = localFrame(at);
  return distToPolygon([0, 0], g.coordinates.map((r) => r.map(f.toXY))) <= FRINGE_M;
}

/** The ball on the hole being played. `flag` is where it goes when it's holed. */
export function practiceBall(state: RoundState, hole: Hole, flag: LngLat, setup: PracticeSetup): PracticeBall {
  const me = myId(state);
  const holed = me !== undefined && state.scores[me]?.[state.hole] !== undefined;
  const at = (p: LngLat, last: PracticeBall['last'], penalty: PracticeBall['penalty'] = null): PracticeBall => ({
    at: holed ? flag : p,
    last,
    penalty: holed ? null : penalty,
    onGreen: !holed && !penalty && !!last && onGreen(setup.course, hole, p),
    holed,
  });
  const shot = shotsOn(state).at(-1);
  if (!shot) return at(teeAt(setup.course, state.round, hole), null);
  if (shot.end) return at(shot.end, null);
  const end = finish(shot, setup);
  const { trouble, drop } = end;
  const taken = state.penalties.findLast((p) => p.after === shot.id);
  if (taken) return at(taken.at ?? drop ?? shot.from, { shot, finish: end });
  if (trouble) return at(end.at, { shot, finish: end }, { why: trouble === 'water' ? 'water' : 'outOfBounds', drop: drop! });
  return at(shot.dead ? shot.from : end.at, { shot, finish: end });
}

/** What the hole comes to once the ball is putted out from where it lies. */
export function puttOut(state: RoundState, ball: PracticeBall, flag: LngLat, handicap: number | null): HoleScore {
  const n = putts(distanceM(ball.at, flag), handicap, ball.last?.shot.id ?? state.round.id + state.hole);
  const marked = tally(state);
  return { strokes: marked.strokes + n, putts: marked.putts + n, penalties: marked.penalties, pickedUp: false };
}
