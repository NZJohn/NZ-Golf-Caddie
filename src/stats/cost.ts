/**
 * What each shot cost, by the caddie's own strokes table. Pure, and approximate like the table.
 *
 * A shot costs the stroke itself and what it takes to finish from where it stopped, less what it takes from where it was
 * hit. Added up over a hole that is the score against the usual one, so nothing is counted twice.
 */
import { PLACE_OF, strokesAt, strokesFor, usualStrokes, type Place, type Strokes } from '../caddie/strokes.ts';
import { LIES, type Lie } from '../round/types.ts';
import type { HoleFact, Part, RoundFacts, ShotFact } from './types.ts';

/** A shot and what it cost. All the putts on a hole are one of these, because only the first one's length is worth anything. */
export interface Hit {
  shot: ShotFact;
  part: Part;
  kind: Kind;
  lost: number;
  /** Strokes it took to finish from here, this one and any penalty with it. */
  toGo: number;
}
/** A hole whose every shot is known. */
export interface Told {
  round: string;
  course: string;
  hole: HoleFact;
  hits: Hit[];
}

const isLie = (a: unknown): a is Lie => LIES.includes(a as Lie);
/** As the player or the map had it, or where the shot before was found. */
function placeOf(shots: ShotFact[], i: number): Place | null {
  const lie = shots[i]!.lie ?? (i ? shots[i - 1]!.after : 'tee');
  return isLie(lie) ? PLACE_OF[lie] : null;
}

/** How far out each could be, one way, in metres. Estimates: a flag is usually within a few steps of the middle of its green, and a phone's accuracy is a ring. */
const FLAG_OUT = { placed: 2, part: 3.5, guess: 4.5 } as const;
const BALL_OUT = 2.7;
/** First putts are spread round the usual length by this, as a share of it, with the long ones further out (a log-normal). An estimate. */
const SPREAD = 0.7;
const memo = new WeakMap<Strokes, Map<number, number>>();
/**
 * Strokes from a first putt that measures `m`. Neither the ball nor the flag is known to better than a few metres, and that
 * makes short putts measure long: one from 2 m looks like 6. Taken as measured, every chip would look poor and every putt
 * good. So it is what a putt takes on average over the lengths it could really be, when they are usually about `usual`.
 */
export function firstPutt(s: Strokes, measured: number, wide: number, about: number): number {
  // To the nearest half a metre, so that a phone with hundreds of rounds works each out once.
  const [m, out, usual] = [measured, wide, about].map((v) => Math.max(0.5, Math.round(v * 2) / 2)) as [number, number, number];
  const key = (m * 200 + out) * 200 + usual;
  let had = memo.get(s);
  if (!had) memo.set(s, (had = new Map()));
  const got = had.get(key);
  if (got !== undefined) return got;
  let [sum, weight] = [0, 0];
  for (let d = 0.25; d < 45; d *= 1.2) {
    const w = Math.exp(-(Math.log(d / usual) ** 2) / (2 * SPREAD ** 2)) * ringed(m, d, out);
    sum += w * strokesAt(s, 'green', d);
    weight += w;
  }
  const v = weight > 0 ? sum / weight : strokesAt(s, 'green', m);
  had.set(key, v);
  return v;
}
/** How likely a distance of `d` is to measure `m` when it is out by `out` each way (Rice). */
function ringed(m: number, d: number, out: number): number {
  const x = (m * d) / (out * out);
  // Bessel I0, less its growth, so that nothing overflows.
  const t = x / 3.75;
  const i0 = x < 3.75 ? (1 + 3.5156229 * t ** 2 + 3.0899424 * t ** 4 + 1.2067492 * t ** 6 + 0.2659732 * t ** 8 + 0.0360768 * t ** 10 + 0.0045813 * t ** 12) * Math.exp(-x) : (0.39894228 + 0.01328592 / t + 0.00225319 / t ** 2 - 0.00157565 / t ** 3 + 0.00916281 / t ** 4) / Math.sqrt(x);
  return i0 * Math.exp(-((m - d) ** 2) / (2 * out * out));
}

/** A first putt: what it measures, how far out that is, and about how long putts are after a shot from as far as the last one. */
interface Putt {
  m: number;
  out: number;
  usual: number;
  /** Whether the shot before was a short one. */
  chip: boolean;
}
/** The strokes that count on a hole, the first putt standing for all of them. Null when a stroke, a place or a distance isn't known: a guess would put what it cost on the wrong part of the game. */
interface Whole {
  hole: HoleFact;
  shots: ShotFact[];
  places: Place[];
  putts: number;
  putt: Putt | null;
}
function wholeOf(hole: HoleFact): Whole | null {
  const { shots, strokes } = hole;
  if (strokes === null || !shots.length || !(hole.whole || hole.toGreen)) return null;
  const first = shots.findIndex((x) => x.part === 'putting');
  const swings = first < 0 ? shots : shots.slice(0, first);
  const putts = strokes - swings.reduce((n, x) => n + 1 + x.penalties, 0);
  if (putts < 0 || (first < 0) !== (putts === 0) || (first >= 0 && hole.putts !== null && hole.putts !== putts)) return null;
  const list = first < 0 ? swings : [...swings, shots[first]!];
  const places: Place[] = [];
  for (const [i, x] of list.entries()) {
    const place = placeOf(shots, i);
    if (place === null || x.leftM === null) return null;
    places.push(place);
  }
  if (first < 0) return { hole, shots: list, places, putts, putt: null };
  const before = list[first - 1];
  const from = before?.leftM ?? 60;
  const ball = before?.unsureM != null ? before.unsureM / Math.SQRT2 : BALL_OUT;
  return { hole, shots: list, places, putts, putt: { m: shots[first]!.leftM!, out: Math.hypot(ball, FLAG_OUT[hole.flag ?? 'guess']), usual: Math.min(9, 0.75 * Math.sqrt(from)), chip: before?.part === 'short' } };
}
/** As many of the player's own as this count for as much as our estimate does. */
const TRUST = 20;
/**
 * How much longer the player's first putts are than our estimate, from all of them together. One is too rough to go by, but a
 * poor chipper's are longer than most, and without this it would be the putting that took the blame. Never shorter: that would
 * only mean that phones or flags are better placed than we take them to be, and would blame the putting for it.
 */
function longer(putts: Putt[]): number {
  // Squares, because that is where a phone being out can be taken off. Twice the square of the usual length is about what lengths spread like ours come to.
  const [own, ours] = putts.reduce(([a, b], p) => [a + Math.min(p.m, 30) ** 2 - 2 * p.out ** 2, b + 2 * p.usual ** 2], [0, 0]);
  const share = Math.sqrt(Math.max(1, Math.min(5, ours > 0 ? own / ours : 1)));
  return (share * putts.length + TRUST) / (putts.length + TRUST);
}

/** From further than this most people can't get there. */
const LONG_M = 200;
export type Kind = 'drive' | 'approach' | 'long' | 'trouble' | 'short' | 'putts';
const kindOf = (shot: ShotFact, place: Place): Kind =>
  shot.part === 'driving' ? 'drive' : shot.part === 'short' ? 'short' : shot.part === 'putting' ? 'putts' : place === 'recovery' ? 'trouble' : (shot.leftM ?? 0) >= LONG_M ? 'long' : 'approach';
/**
 * The table and the scatter are two estimates of ours and don't quite agree. This is what a shot of each kind cost by the table
 * when the practice engine played 400 rounds over 53 of our courses, for a scratch player and a 20 handicapper. It is taken off,
 * so that someone who is no better at one part than at another comes out level, and isn't sent to practise our own mistake.
 * `scripts/lost-check.ts` works it out again. Do that after changing the table, the scatter or the practice engine.
 */
const OURS: Record<Kind, [scratch: number, twenty: number]> = {
  drive: [0.08, 0.1], approach: [0.085, 0], long: [0.1, 0.15], trouble: [0.265, 0.17], short: [0.11, -0.045], putts: [-0.01, -0.035],
};
/** Strokes to finish from each place, for one handicap, and what is taken off for each kind of shot. */
export interface Against {
  strokes: Strokes;
  ours: Record<Kind, number>;
}

function judge({ hole, shots, places, putts, putt }: Whole, { strokes: s, ours }: Against, long: number): Hit[] {
  const worth = shots.map((x, i) => (putt && i === shots.length - 1 ? firstPutt(s, putt.m, putt.out, putt.usual * long) : strokesAt(s, places[i]!, x.leftM!)));
  let left = hole.strokes!;
  return shots.map((shot, i): Hit => {
    const putting = !!putt && i === shots.length - 1;
    const took = putting ? putts : 1 + shot.penalties;
    const kind = putting ? 'putts' : kindOf(shot, places[i]!);
    const hit: Hit = { shot, part: putting ? 'putting' : shot.part, kind, lost: took + (worth[i + 1] ?? 0) - worth[i]! - ours[kind], toGo: left };
    left -= took;
    return hit;
  });
}

const known = new Map<number, Against>();
/** What someone off this handicap takes, by our own estimate, ready to look things up in. */
export function playerOff(handicap: number): Against {
  const h = Math.max(-5, Math.min(54, handicap));
  if (!known.has(h)) {
    const ours = Object.fromEntries(Object.entries(OURS).map(([k, [a, b]]) => [k, a + ((b - a) * h) / 20])) as Against['ours'];
    known.set(h, { strokes: strokesFor(usualStrokes(h)), ours });
  }
  return known.get(h)!;
}
/** An Ambrose is the team's best ball each time, so it says nothing about one player. */
export const own = (rounds: RoundFacts[]): RoundFacts[] => rounds.filter((r) => r.format !== 'ambrose');
export function toldOf(rounds: RoundFacts[], against: Against): Told[] {
  const all = rounds.flatMap((r) => r.holes.flatMap((h) => {
    const whole = wholeOf(h);
    return whole ? [{ round: r.id, course: r.courseId, whole }] : [];
  }));
  const [chips, others] = [true, false].map((chip) => longer(all.flatMap(({ whole: { putt } }) => (putt?.chip === chip ? [putt] : []))));
  return all.map(({ round, course, whole }) => ({ round, course, hole: whole.hole, hits: judge(whole, against, whole.putt?.chip ? chips! : others!) }));
}

export interface Cost {
  /** For 18 holes. */
  lost: number;
  /** How far out that is likely to be by luck: a standard error. */
  se: number;
  shots: number;
}
/**
 * What some of the shots cost for 18 holes. Holes in one round share a day and a course, so where rounds differ by more
 * than their holes would make them, the wider of the two answers counts.
 */
export function costOf(told: Told[], is: (h: Hit) => boolean): Cost {
  const n = told.length;
  let shots = 0;
  const each = told.map((t) => t.hits.reduce((a, h) => (is(h) ? (shots++, a + h.lost) : a), 0));
  if (n < 2) return { lost: 18 * (each[0] ?? 0), se: Infinity, shots };
  const mean = each.reduce((a, v) => a + v, 0) / n;
  const byHole = each.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1) / n;
  const rounds = new Map<string, number>();
  told.forEach((t, i) => rounds.set(t.round, (rounds.get(t.round) ?? 0) + each[i]! - mean));
  const r = rounds.size;
  const byRound = r > 5 ? ([...rounds.values()].reduce((a, v) => a + v * v, 0) * r) / (r - 1) / (n * n) : 0;
  return { lost: 18 * mean, se: 18 * Math.sqrt(Math.max(byHole, byRound)), shots };
}
