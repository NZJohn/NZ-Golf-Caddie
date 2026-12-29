/** The one thing worth saying first on "Your game". Pure. */
import type { Units } from '../ui/units.ts';
import { whereLost } from './lost.ts';
import { sayWhereLost, type Said } from './lostWords.ts';
import { sayChange, sayCount, sayOver } from './statWords.ts';
import { changeIn, count, eachRound, HOLES_FOR_AVERAGE, summarise } from './summary.ts';
import type { RoundFacts } from './types.ts';

/**
 * `lost` is true when it is about where shots go, which has a page of its own. `target` is the handicap that is held against, and
 * `looked` the rounds to go by for that: none, until there has been a moment to look through hundreds of them.
 */
export function sayFirst(rounds: RoundFacts[], target: number, units: Units, looked = rounds): Said & { lost: boolean } {
  const w = whereLost(looked, target, units);
  if (w?.worst.length) return { ...sayWhereLost(w), lost: true };
  const [only] = rounds;
  if (only && rounds.length === 1) {
    const it = only.strokes === null ? 'It' : `${only.strokes} at ${only.courseName}. It`;
    return { title: 'One round so far', text: `${it} takes about five rounds before the numbers here say much about your game.`, lost: false };
  }
  const { overPar } = summarise(rounds);
  if (overPar === null) {
    const c = count('score', rounds);
    const { big, small } = sayCount('score', c);
    if (c.of) return { title: `${big} ${small}`, text: `It takes ${HOLES_FOR_AVERAGE} holes with a score before there is an average to give.`, lost: false };
    const scored = rounds.some((r) => r.holes.some((h) => h.strokes !== null));
    return { title: `${rounds.length} rounds`, text: scored ? 'The cards you played from have no par, so your scores can’t be compared with it. You can add par on the course’s own page.' : 'None of them has a score on a hole, so there is nothing to add up.', lost: false };
  }
  const points = eachRound('score', rounds);
  return { title: `${sayOver(overPar)} on average`, text: `For 18 holes. ${sayChange('score', changeIn('score', points), points.length)}`, lost: false };
}
