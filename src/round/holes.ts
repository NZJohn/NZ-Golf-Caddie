/** The holes of a round, in the order they are played, and what was hit on each. Pure. */
import type { Course } from '../course/mine.ts';
import { cardShapes, mapHole, type CardShape } from '../course/scorecard.ts';
import type { Hole } from '../course/types.ts';
import { distanceM, type LngLat } from '../geo/geo.ts';
import type { RoundHole, RoundState, Shot } from './types.ts';

// ---- Which holes ----

/** What a hole is called everywhere in a round. The second time round a nine is another hole with the same map id. */
export const keyOf = (holeId: string, lap: 1 | 2 = 1): string => (lap === 2 ? `${holeId}@2` : holeId);

/** A hole on the card that isn't on the map. It can be scored, and that's all. */
const UNMAPPED = 'card:';
export const isMapped = (h: Pick<RoundHole, 'holeId'>): boolean => !h.holeId.startsWith(UNMAPPED);
/** The hole on the map. Null when it isn't mapped, or the map has lost it since. */
export const mapHoleOf = (course: Pick<Course, 'pack'>, h: Pick<RoundHole, 'holeId'>): Hole | null => course.pack.holes.find((x) => x.id === h.holeId) ?? null;

/** A run of holes to choose from when starting a round. */
export interface HoleSet {
  id: string;
  /** "18 holes", "Front nine", "9 holes", "18 holes, going round twice". */
  name: string;
  /** Which cards fit: those for the same loop. */
  loopId: string;
  holes: RoundHole[];
  /** Numbers on the card that aren't on the map, for a warning. */
  unmapped: number[];
}

function setOf(course: Course, shape: CardShape, part: 'front' | 'back' | null): HoleSet {
  const { loopId, numbers } = shape;
  const card = { loopId, holes: numbers.map((number) => ({ number, par: null, strokeIndex: null, lengthM: null })) };
  const mapped = course.pack.loops.find((l) => l.id === loopId)?.holeIds.length ?? course.pack.holes.length;
  const twice = numbers.length === 18 && mapped > 0 && mapped <= 9;
  // Some nines number the second time round 1 to 9 again. Their cards say so by having nine lines.
  const cards = course.cards.filter((c) => c.loopId === loopId);
  const again = twice && cards.length > 0 && !cards.some((c) => c.holes.length === 18);
  const all = numbers.map((number, i): RoundHole => {
    const lap = twice && i >= 9 ? 2 : 1;
    const holeId = mapHole(course, card, number)?.id ?? `${UNMAPPED}${lap === 2 ? number - 9 : number}`;
    return { key: keyOf(holeId, lap), holeId, lap, number: again && lap === 2 ? number - 9 : number };
  });
  const holes = part === 'front' ? all.slice(0, 9) : part === 'back' ? all.slice(9) : all;
  const name = part === 'front' ? 'Front nine' : part === 'back' ? 'Back nine' : shape.name;
  return { id: part ? `${shape.id}/${part}` : shape.id, name, loopId, holes, unmapped: holes.filter((h) => !isMapped(h)).map((h) => h.number) };
}
/** Everything that can be played, likeliest first. Holes missing from the map are in it, because they can still be scored. */
export function holeSets(course: Course): HoleSet[] {
  const sets = cardShapes(course).flatMap((s) => {
    const whole = setOf(course, s, null);
    // Going round twice, each half is the nine, which is there already.
    return whole.holes.length === 18 && whole.holes.every((h) => h.lap === 1) ? [whole, setOf(course, s, 'front'), setOf(course, s, 'back')] : [whole];
  });
  const same = (a: HoleSet, b: HoleSet) => a.holes.length === b.holes.length && a.holes.every((h, i) => h.key === b.holes[i]!.key);
  return sets.filter((s, i) => sets.findIndex((x) => same(x, s)) === i);
}
/** The same holes from another first tee, for a shotgun start. */
export function startingAt(holes: RoundHole[], key: string): RoundHole[] {
  const i = Math.max(0, holes.findIndex((h) => h.key === key));
  return [...holes.slice(i), ...holes.slice(0, i)];
}

// ---- Where we are ----

export const roundHole = (s: RoundState, key: string = s.hole): RoundHole | null => s.round.holes.find((h) => h.key === key) ?? null;

/** Whoever is holding the phone. */
export const myId = (s: RoundState): string | undefined => (s.round.players.find((p) => p.me) ?? s.round.players[0])?.id;
/** Nothing more to do there: the person holding the phone has a score, or it was skipped. */
export const isDone = (s: RoundState, key: string): boolean => {
  const me = myId(s);
  return s.skipped.includes(key) || (me !== undefined && s.scores[me]?.[key] !== undefined);
};

/** The next hole still to play, in playing order. Null after the last one, even if an earlier one was missed: see `holesLeft`. */
export function nextHole(s: RoundState, from: string = s.hole): RoundHole | null {
  const i = s.round.holes.findIndex((h) => h.key === from);
  return s.round.holes.slice(i + 1).find((h) => !isDone(s, h.key)) ?? null;
}
/** The one before it in playing order, played or not. */
export function previousHole(s: RoundState, from: string = s.hole): RoundHole | null {
  const i = s.round.holes.findIndex((h) => h.key === from);
  return i > 0 ? s.round.holes[i - 1]! : null;
}
/** Still to play, the one being played included. */
export const holesLeft = (s: RoundState): RoundHole[] => s.round.holes.filter((h) => !isDone(s, h.key));

// ---- Shots on a hole ----

/** Every shot marked there, in order, lost balls and provisionals too. */
export const shotsOn = (s: RoundState, key: string = s.hole): Shot[] => s.shots.filter((x) => x.hole === key);

export interface Tally {
  /** Shots that count, putts and penalties all together. 0 when nothing was marked. */
  strokes: number;
  putts: number;
  penalties: number;
  /** A provisional is down and nobody has said yet whether the first ball was found. It isn't counted until they do. */
  undecided: boolean;
}
/**
 * What the marks add up to, to fill in the score. A lost ball's stroke counts, and so does its penalty. A provisional
 * that wasn't needed doesn't.
 */
export function tally(s: RoundState, key: string = s.hole): Tally {
  const on = shotsOn(s, key);
  const counted = on.filter((x) => !x.provisional);
  const penalties = s.penalties.filter((p) => p.hole === key).reduce((sum, p) => sum + p.strokes, 0);
  return {
    strokes: counted.length + penalties,
    putts: counted.filter((x) => x.lie === 'green').length,
    penalties,
    undecided: on.some((x) => x.provisional && !x.dead),
  };
}

/** Where a shot finished: where it was marked, or else where the same ball was hit next. Null when nobody knows. */
export function finishOf(s: RoundState, shot: Shot): LngLat | null {
  if (shot.end) return shot.end;
  if (shot.dead && !shot.provisional) return null;
  // After a drop, the next one isn't hit from where this one finished.
  if (s.penalties.some((p) => p.after === shot.id && p.why !== 'other')) return null;
  const same = s.shots.filter((x) => x.hole === shot.hole && x.provisional === shot.provisional);
  return same[same.findIndex((x) => x.id === shot.id) + 1]?.from ?? null;
}
/** Metres in a straight line. Null when it isn't known where it finished. */
export function shotLength(s: RoundState, shot: Shot): number | null {
  const end = finishOf(s, shot);
  return end && distanceM(shot.from, end);
}
