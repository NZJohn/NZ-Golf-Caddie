/** The sentences about scores. Pure. */
import { sayHandicap } from './handicap.ts';
import { handicapHere, playerHole, scoreHole } from './scoring.ts';
import type { Round, RoundHole, RoundState } from './types.ts';

/** "Hole 7", or "Hole 7, second time" when the card has the same numbers both times round. */
export const holeLabel = (round: Round, hole: RoundHole): string =>
  `Hole ${hole.number}${hole.lap === 2 && round.holes.some((h) => h !== hole && h.number === hole.number) ? ', second time' : ''}`;

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "+3", "level", "2 under" said short. */
export const sayToPar = (n: number): string => (n === 0 ? 'level' : n > 0 ? `+${n}` : `−${-n}`);
const NAMES: Record<number, string> = { [-3]: 'albatross', [-2]: 'eagle', [-1]: 'birdie', 0: 'par', 1: 'bogey', 2: 'double bogey', 3: 'triple bogey' };
export const sayAgainstPar = (gross: number, par: number): string => (gross === 1 ? 'hole in one' : (NAMES[gross - par] ?? `${gross - par} over`));

/** What a hole is for someone, and how it went: "Par 4, gets 1. Bogey, 2 points". */
export function sayResult(state: RoundState, playerId: string, hole: RoundHole): string {
  const r = scoreHole(state, playerId, hole);
  const gets = r.strokes === null ? 'strokes not known' : r.strokes > 0 ? `gets ${r.strokes}` : r.strokes < 0 ? `gives ${-r.strokes}` : '';
  const card = [playerHole(state, playerId, hole).par === null ? 'No par' : `Par ${r.par}`, gets].filter(Boolean).join(', ');
  if (!r.score) return card;
  const how = r.pickedUp ? 'picked up' : r.par === null ? '' : sayAgainstPar(r.gross!, r.par);
  const points = state.round.format === 'stableford' && r.points !== null ? plural(r.points, 'point') : '';
  return [card, [how, points].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
}
/** "Handicap 12", "plus 2", or that there isn't one. */
export function sayStrokes(round: Round, playerId: string): string {
  const h = handicapHere(round, playerId);
  return h === null ? 'No handicap' : `${sayHandicap(h)} ${Math.abs(h) === 1 ? 'stroke' : 'strokes'}`;
}
