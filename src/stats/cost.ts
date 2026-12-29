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
  /** The same added up for each part of the game, because it is asked for again and again. */
  cost: Record<Part, number>;
  shots: Record<Part, number>;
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
/** Lengths a first putt is tried at, a fifth longer each time. */
const LENGTHS = Array.from({ length: 29 }, (_, i) => 0.25 * 1.2 ** i);
/**
 * Strokes from a first putt that measures `m`. Neither the ball nor the flag is known to better than a few metres, and that
 * makes short putts measure long: one from 2 m looks like 6. Taken as measured, every chip would look poor and every putt
 * good. So it is what a putt takes on average over the lengths it could really be, when they are usually about `usual`.
 */
export function firstPutt(s: Strokes, measured: number, wide: number, about: number): number {
  // To the nearest half a metre, or a metre for long ones, so that a phone with hundreds of rounds works each out once.
  const m = measured < 8 ? Math.max(0.5, Math.round(measured * 2) / 2) : Math.round(measured);
  const [out, usual] = [Math.max(0.5, Math.round(wide * 2) / 2), Math.max(0.5, Math.round(about * 2) / 2)];
  const key = (m * 200 + out) * 200 + usual;
  let had = memo.get(s);
  if (!had) memo.set(s, (had = new Map()));
  const got = had.get(key);
  if (got !== undefined) return got;
  let [sum, weight] = [0, 0];
  for (const d of LENGTHS) {
    // Further off than this it can't be, and the sum is long.
    if (Math.abs(d - m) > 5 * out) continue;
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
  /** What each lay on. There are as many as there are shots that count. */
  places: Place[];
  putts: number;
  putt: Putt | null;
}
function wholeOf(hole: HoleFact): Whole | null {
  const { shots, strokes } = hole;
  if (strokes === null || !shots.length || !(hole.whole || hole.toGreen)) return null;
  // As far as the first putt, which stands for all of them.
  const places: Place[] = [];
  let [putts, putting] = [strokes, false];
  for (let i = 0; i < shots.length && !putting; i++) {
    const x = shots[i]!;
    const place = placeOf(shots, i);
    if (place === null || x.leftM === null) return null;
    places.push(place);
    putting = x.part === 'putting';
    if (!putting) putts -= 1 + x.penalties;
  }
  if (putts < 0 || putting !== putts > 0 || (putting && hole.putts !== null && hole.putts !== putts)) return null;
  if (!putting) return { hole, places, putts, putt: null };
  const before = shots[places.length - 2];
  const ball = before?.unsureM != null ? before.unsureM / Math.SQRT2 : BALL_OUT;
  const usual = Math.min(9, 0.75 * Math.sqrt(before?.leftM ?? 60));
  return { hole, places, putts, putt: { m: shots[places.length - 1]!.leftM!, out: Math.hypot(ball, FLAG_OUT[hole.flag ?? 'guess']), usual, chip: before?.part === 'short' } };
}
/** As many of the player's own as this count for as much as our estimate does. */
const TRUST = 20;
/**
 * How much longer the player's first putts are than our estimate, from all of them together. One is too rough to go by, but a
 * poor chipper's are longer than most, and without this it would be the putting that took the blame. Never shorter: that would
 * only mean that phones or flags are better placed than we take them to be, and would blame the putting for it.
 */
function longer(holes: { whole: Whole }[], chip: boolean): number {
  let [n, own, ours] = [0, 0, 0];
  for (const { whole: { putt } } of holes) {
    if (putt?.chip !== chip) continue;
    n++;
    // Squares, because that is where a phone being out can be taken off. Twice the square of the usual length is about what lengths spread like ours come to.
    own += Math.min(putt.m, 30) ** 2 - 2 * putt.out ** 2;
    ours += 2 * putt.usual ** 2;
  }
  const share = Math.sqrt(Math.max(1, Math.min(5, ours > 0 ? own / ours : 1)));
  return (share * n + TRUST) / (n + TRUST);
}

/** From further than this most people can't get there. */
const LONG_M = 200;
export type Kind = 'drive' | 'approach' | 'long' | 'trouble' | 'short' | 'putts';
const kindOf = (shot: ShotFact, place: Place): Kind =>
  shot.part === 'driving' ? 'drive' : shot.part === 'short' ? 'short' : shot.part === 'putting' ? 'putts' : place === 'recovery' ? 'trouble' : (shot.leftM ?? 0) >= LONG_M ? 'long' : 'approach';
/**
 * The table and the scatter are two estimates of ours and don't quite agree. This is what a shot of each kind cost by the table
 * when the practice engine played 400 rounds over 53 of our courses, for a scratch player and a 20 handicapper, and 50 each for a 40
 * and a 54. Past 20 it doesn't go on in a straight line, and a beginner would be told that every part was weak. It is taken off, so that someone who is no better at one part than at another comes out level, and isn't sent to practise our own mistake.
 * `scripts/lost-check.ts` works it out again. Do that after changing the table, the scatter or the practice engine.
 */
const OFF = [0, 20, 40, 54] as const;
const OURS: Record<Kind, [scratch: number, twenty: number, forty: number, fiftyFour: number]> = {
  drive: [0.08, 0.1, 0.225, 0.36], approach: [0.085, 0, -0.035, -0.03], long: [0.1, 0.15, 0.25, 0.31], trouble: [0.265, 0.17, 0.09, -0.005], short: [0.11, -0.045, -0.155, -0.205], putts: [-0.01, -0.035, -0.07, -0.1],
};
/** Strokes to finish from each place, for one handicap, and what is taken off for each kind of shot. */
export interface Against {
  strokes: Strokes;
  ours: Record<Kind, number>;
}

function judge({ hole, places, putts, putt }: Whole, { strokes: s, ours }: Against, long: number): Hit[] {
  const hits: Hit[] = [];
  let [left, after] = [0, 0];
  // Backwards, because what a shot leaves is where the next one is from.
  for (let i = places.length - 1; i >= 0; i--) {
    const shot = hole.shots[i]!;
    const putting = !!putt && i === places.length - 1;
    const worth = putting ? firstPutt(s, putt.m, putt.out, putt.usual * long) : strokesAt(s, places[i]!, shot.leftM!);
    const took = putting ? putts : 1 + shot.penalties;
    const kind = putting ? 'putts' : kindOf(shot, places[i]!);
    left += took;
    hits.push({ shot, part: putting ? 'putting' : shot.part, kind, lost: took + after - worth - ours[kind], toGo: left });
    after = worth;
  }
  return hits.reverse();
}

const known = new Map<number, Against>();
/** What someone off this handicap takes, by our own estimate, ready to look things up in. */
export function playerOff(handicap: number): Against {
  const h = Math.max(-5, Math.min(54, handicap));
  if (!known.has(h)) {
    const i = h <= OFF[1] ? 0 : h <= OFF[2] ? 1 : 2;
    const share = (h - OFF[i]!) / (OFF[i + 1]! - OFF[i]!);
    const ours = Object.fromEntries(Object.entries(OURS).map(([k, v]) => [k, v[i]! + (v[i + 1]! - v[i]!) * share])) as Against['ours'];
    known.set(h, { strokes: strokesFor(usualStrokes(h)), ours });
  }
  return known.get(h)!;
}
/** An Ambrose is the team's best ball each time, so it says nothing about one player. */
export const own = (rounds: RoundFacts[]): RoundFacts[] => rounds.filter((r) => r.format !== 'ambrose');
export function toldOf(rounds: RoundFacts[], against: Against): Told[] {
  const all: { r: RoundFacts; whole: Whole }[] = [];
  for (const r of rounds) for (const h of r.holes) {
    const whole = wholeOf(h);
    if (whole) all.push({ r, whole });
  }
  const [chips, others] = [longer(all, true), longer(all, false)];
  return all.map(({ r, whole }): Told => {
    const hits = judge(whole, against, whole.putt?.chip ? chips : others);
    const [cost, shots] = [{ driving: 0, approach: 0, short: 0, putting: 0 }, { driving: 0, approach: 0, short: 0, putting: 0 }];
    for (const h of hits) {
      cost[h.part] += h.lost;
      shots[h.part]++;
    }
    return { round: r.id, course: r.courseId, hole: whole.hole, hits, cost, shots };
  });
}

export interface Cost {
  /** For 18 holes. */
  lost: number;
  /** How far out that is likely to be by luck: a standard error. */
  se: number;
  shots: number;
}
/**
 * What something costs for 18 holes, from what it cost on each. Holes in one round share a day and a course, so where rounds
 * differ by more than their holes would make them, the wider of the two answers counts.
 */
export function costOf(told: Told[], cost: (t: Told, i: number) => number, shots: number): Cost {
  const n = told.length;
  const each = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += each[i] = cost(told[i]!, i);
  if (n < 2) return { lost: 18 * sum, se: Infinity, shots };
  const mean = sum / n;
  let [holes, rounds, r, round] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const v = each[i]! - mean;
    holes += v * v;
    round += v;
    // The holes of a round follow each other.
    if (told[i + 1]?.round === told[i]!.round) continue;
    rounds += round * round;
    round = 0;
    r++;
  }
  const byHole = holes / (n - 1) / n;
  const byRound = r > 5 ? (rounds * r) / (r - 1) / (n * n) : 0;
  return { lost: 18 * mean, se: 18 * Math.sqrt(Math.max(byHole, byRound)), shots };
}
export const partCost = (told: Told[], part: Part): Cost => costOf(told, (t) => t.cost[part], told.reduce((n, t) => n + t.shots[part], 0));
