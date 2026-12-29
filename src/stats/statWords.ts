/** The words for the statistics. Pure. */
import { HOW, ROUNDS_TO_COMPARE, valueOf, type Change, type Count, type HoleHistory, type Measure } from './summary.ts';
import type { RoundFacts } from './types.ts';

export const NAMES: Record<Measure, { title: string; row: string; what: string; needs: string }> = {
  score: { title: 'Score', row: 'Score', what: 'Against par, on the holes you scored.', needs: 'a par on the card' },
  par3: { title: 'Par 3s', row: 'Par 3s', what: 'Average score on par 3s.', needs: 'a par 3 with a score' },
  par4: { title: 'Par 4s', row: 'Par 4s', what: 'Average score on par 4s.', needs: 'a par 4 with a score' },
  par5: { title: 'Par 5s', row: 'Par 5s', what: 'Average score on par 5s.', needs: 'a par 5 with a score' },
  fairways: { title: 'Fairways hit', row: 'Fairways hit', what: 'Tee shots on par 4s and 5s that finished on the fairway.', needs: 'tee shots marked on holes with a fairway on the map' },
  greens: { title: 'Greens hit', row: 'Greens hit', what: 'On the green with two putts left for par. Golfers call it a green in regulation.', needs: 'putts and a par on each hole' },
  putts: { title: 'Putts', row: 'Putts', what: 'From the putts on your score sheets.', needs: 'putts on the score sheet' },
  threePutts: { title: 'Three putts', row: 'Three putts or more', what: 'Holes that took three putts or more.', needs: 'putts on the score sheet' },
  upAndDowns: { title: 'Up and downs', row: 'Up and downs', what: 'Missed the green, then took no more than two to finish from close by.', needs: 'your shots and putts round the green' },
  sandSaves: { title: 'Sand saves', row: 'Sand saves', what: 'In a bunker beside the green, then took no more than two to finish.', needs: 'shots marked from a bunker beside a green' },
  penalties: { title: 'Penalty strokes', row: 'Penalty strokes', what: 'Penalty strokes on your score sheets.', needs: 'a score' },
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const fixed = (n: number): string => n.toFixed(1).replace(/\.0$/, '');
export const sayOver = (n: number): string => {
  const v = fixed(Math.abs(n));
  return v === '0' ? 'level par' : `${v} ${n > 0 ? 'over' : 'under'} par`;
};
/** Enough of them for a percentage to mean something. */
const PERCENT_FROM = 20;
export const percent = (c: Pick<Count, 'sum' | 'of'>): string | null => (c.of < PERCENT_FROM ? null : `${Math.round((c.sum / c.of) * 100)}%`);

/** A number in the player's words: "62 of 131" and "47%", or "31.4" and "a round". */
export function sayCount(measure: Measure, c: Pick<Count, 'sum' | 'of'>): { big: string; small: string | null } {
  const { per } = HOW[measure];
  if (!c.of) return { big: '–', small: null };
  if (per === 'share') return { big: `${c.sum} of ${c.of}`, small: percent(c) };
  const v = valueOf(measure, c);
  if (per === 'hole') return { big: (Number(measure.slice(3)) + v!).toFixed(1), small: plural(c.of, 'hole') };
  if (measure === 'score') return v === null ? { big: sayOver(c.sum), small: `on ${plural(c.of, 'hole')}` } : { big: sayOver(v), small: 'on average' };
  return v === null ? { big: String(c.sum), small: `on ${plural(c.of, 'hole')}` } : { big: fixed(v), small: 'a round' };
}
/** The same in one go, for a sentence. */
export const sayFigure = (measure: Measure, c: Pick<Count, 'sum' | 'of'>): string => {
  const { big, small } = sayCount(measure, c);
  return HOW[measure].per === 'share' ? (small ? `${big} (${small})` : big) : HOW[measure].per === 'round' && small ? `${big} ${small}` : big;
};

/** One round as it was. A dot in the drawing stands for 18 holes, so for nine it is said what the dot stands for as well. */
export function sayRound(measure: Measure, c: Pick<Count, 'sum' | 'of'>): { was: string; drawn: string | null } {
  if (HOW[measure].per !== 'round') return { was: sayFigure(measure, c), drawn: null };
  const was = measure === 'score' ? sayOver(c.sum) : String(c.sum);
  if (c.of === 18) return { was, drawn: null };
  const v = valueOf(measure, c);
  return { was: `${was} on ${plural(c.of, 'hole')}`, drawn: v === null ? null : `${fixed(v).replace('-', '−')} for 18` };
}

/** Whether it is changing, and how far to believe it. */
export function sayChange(measure: Measure, change: Change | null, rounds: number): string {
  if (!change) {
    const more = ROUNDS_TO_COMPARE - rounds;
    return more > 0 ? `${plural(more, 'more round')} and this can say whether it’s changing.` : '';
  }
  // Once is enough to say it is an average.
  const [now, before] = [sayFigure(measure, change.now), sayFigure(measure, change.before).replace(' on average', '')];
  const last = `your last ${change.last} rounds`;
  if (change.verdict === 'better') return `Getting better: ${now} in ${last}, and ${before} before that.`;
  if (change.verdict === 'worse') return `Not going as well: ${now} in ${last}, and ${before} before that.`;
  return `In ${last} ${now}, and before that ${before}. That’s within your usual ups and downs.`;
}

/** Rounds that say nothing about a number, and why. Null when they all do. */
export function sayLeftOut(measure: Measure, c: Count, rounds: number): string | null {
  const out = rounds - c.rounds;
  if (out <= 0) return null;
  if (c.rounds === 0) return `${rounds === 1 ? 'Your round doesn’t have this' : `None of your ${rounds} rounds has this`}. It needs ${NAMES[measure].needs}.`;
  return `${plural(out, 'round')} of ${rounds} ${out === 1 ? 'isn’t' : 'aren’t'} in this. It needs ${NAMES[measure].needs}.`;
}
export const AVERAGES = 'Your score is an average for 18 holes.';

const LAYOUTS: Record<string, string> = { '18': '18 holes', nine: 'Nine holes', front: 'Front nine', back: 'Back nine', 'nine twice': 'Nine holes twice' };
export function sayLayout(layout: string): string {
  if (LAYOUTS[layout]) return LAYOUTS[layout];
  const n = layout.split(',').map(Number);
  if (n.length === 1) return `Hole ${n[0]}`;
  return n.every((x, i) => x === n[0]! + i) ? `Holes ${n[0]} to ${n.at(-1)}` : `${n.length} holes`;
}
/** "White tees, men". Women's and men's cards for the same tees have their own par and rating. */
export const sayTees = ({ name, gender }: Pick<RoundFacts['tees'], 'name' | 'gender'>): string => (name ? `${name} tees, ${gender}` : 'No scorecard');

/** The same in few words, for a card on the map. Null when there is no score to give. */
export const sayHistoryShort = (h: HoleHistory): string | null => (h.average === null ? null : h.times === 1 ? `You had a ${h.best} here` : `You average ${h.average.toFixed(1)} here, best ${h.best}`);
/** "Played 6 times. Average 5.3, best 4." */
export function sayHistory(h: HoleHistory): string {
  const up = h.pickedUp ? ` Picked up ${h.pickedUp === 1 ? 'once' : h.pickedUp === 2 ? 'twice' : `${h.pickedUp} times`}.` : '';
  if (!h.times || h.average === null) return `No score here yet.${up}`;
  if (h.times === 1) return `Played once: ${h.best}.${up}`;
  return `Played ${h.times === 2 ? 'twice' : `${h.times} times`}. Average ${h.average.toFixed(1)}, best ${h.best}.${up}`;
}
