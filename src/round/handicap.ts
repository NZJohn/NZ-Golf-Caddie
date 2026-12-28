/**
 * Strokes from a handicap index, and which holes they fall on. Unofficial, and shown that way. A plus handicap is
 * negative all through: +2 is -2.
 */
import type { Scorecard } from '../course/mine.ts';

/**
 * To the nearest whole stroke, and a half goes up. So 12.5 is 13, and plus 1.5 is plus 1. Computers add tenths up a hair
 * out: 12.2 + 72.3 - 72 comes to 12.499999999999996, which is a half all the same.
 */
export const roundHandicap = (n: number): number => Math.round(Math.round(n * 1e6) / 1e6) || 0;
/** "12", or "+2" for a player who gives strokes back. */
export const sayHandicap = (n: number): string => (n < 0 ? `+${Math.round(-n * 10) / 10}` : String(Math.round(n * 10) / 10));

export type HandicapNeeds = 'index' | 'rating' | 'slope' | 'par' | 'holes';
export interface CourseHandicap {
  /** Over 18 holes, or over the nine with half the index. Null when something is missing. */
  eighteen: number | null;
  nine: number | null;
  missing: HandicapNeeds[];
}
/** A rating under this is for nine holes, whatever the card has on it. The lowest for 18 is about 55. */
const NINE_RATING = 45;
/** Half an index, to a tenth as the rules have it. */
export const halfIndex = (index: number): number => Math.round(index * 5) / 10;

/** Index x (slope / 113) + (rating - par), as the Rules of Handicapping have it. Not rounded. */
export function courseHandicap(index: number | null, card: Pick<Scorecard, 'rating' | 'slope' | 'holes'> | null): CourseHandicap {
  const n = card?.holes.length;
  const missing: HandicapNeeds[] = [];
  if (index === null) missing.push('index');
  if (!card || card.rating === null) missing.push('rating');
  if (!card || card.slope === null) missing.push('slope');
  if (!card || card.holes.some((h) => h.par === null)) missing.push('par');
  if (card && n !== 9 && n !== 18) missing.push('holes');
  if (missing.length || !card) return { eighteen: null, nine: null, missing };
  const half = card.rating! < NINE_RATING ? card.rating! : card.rating! / 2;
  const par = card.holes.reduce((a, h) => a + h.par!, 0) / (n === 18 ? 2 : 1);
  const slope = card.slope! / 113;
  return {
    eighteen: index! * slope + 2 * (half - par),
    nine: halfIndex(index!) * slope + half - par,
    missing,
  };
}

/** Handicaps are for nine holes or for 18. */
export const span = (holes: number): 9 | 18 => (holes <= 9 ? 9 : 18);

/** Strokes on the hole that is `rank` hardest of `n`, counting from 0. A plus handicap gives them back on the easiest. */
export function strokesAt(handicap: number, rank: number, n: number): number {
  if (handicap >= 0) return Math.floor(handicap / n) + (rank < handicap % n ? 1 : 0);
  return -(Math.floor(-handicap / n) + (n - 1 - rank < -handicap % n ? 1 : 0)) || 0;
}

export interface Ranked {
  key: string;
  strokeIndex: number | null;
  lap: 1 | 2;
  number: number;
}
/**
 * Whole strokes over a round, shared out by stroke index. Null for a hole where a missing stroke index leaves it open:
 * nothing is guessed, but someone with 18 gets one everywhere, whatever the index.
 *
 * With 18 different ones the stroke index is the order. Otherwise the holes are put in order by it, so nine holes of an
 * 18-hole card count as 1 to 9, and a nine played twice with one index for both gets its strokes the first time round first.
 *
 * Holes that aren't in the round, because the map doesn't have them, still have their place in the order.
 */
export function shareOut(handicap: number, holes: Ranked[]): Map<string, number | null> {
  const n = span(holes.length);
  const known = holes.filter((h) => h.strokeIndex !== null).sort((a, b) => a.strokeIndex! - b.strokeIndex! || a.lap - b.lap || a.number - b.number);
  const values = new Set(known.map((h) => h.strokeIndex!));
  const printed = n === 18 && values.size === known.length && [...values].every((v) => v >= 1 && v <= 18);
  const gone = n - known.length;
  const out = new Map<string, number | null>();
  for (const h of holes) {
    const at = known.indexOf(h);
    const [first, last] = at < 0 ? [0, n - 1] : printed ? [h.strokeIndex! - 1, h.strokeIndex! - 1] : [at, at + gone];
    const a = strokesAt(handicap, first, n);
    out.set(h.key, a === strokesAt(handicap, last, n) ? a : null);
  }
  return out;
}
