/** One round in a few words, for a list. Pure. */
import { matchOf, scoreRound } from './scoring.ts';
import type { RoundState } from './types.ts';

export interface Headline {
  /** "84", "34 pts", "3 and 2". Null when nothing was scored. */
  big: string | null;
  /** "12 over", "after 9 holes". */
  small: string | null;
}
const overPar = (n: number): string => (n === 0 ? 'level par' : `${Math.abs(n)} ${n > 0 ? 'over' : 'under'}`);
const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`;

/** How the person holding the phone got on. */
export function headline(state: RoundState): Headline {
  const { round } = state;
  const me = round.players.find((p) => p.me) ?? round.players[0]!;
  const score = scoreRound(state);
  const mine = score.players.find((p) => p.player.id === me.id) ?? score.players[0]!;
  const { total } = mine;
  if (!total.played) return { big: null, small: null };
  const after = total.played < total.holes ? `after ${count(total.played, 'hole')}` : null;

  const match = matchOf(state);
  // Until a hole has been decided there are only strokes to show.
  if (match && Object.keys(match.holes).length) {
    const { up, leader, left, won } = match;
    if (!leader) return { big: 'All square', small: left ? `${left} to play` : null };
    const ahead = leader.id === me.id;
    return { big: won?.left ? `${won.by} and ${won.left}` : `${up} ${ahead ? 'up' : 'down'}`, small: won || !left ? (ahead ? 'Won' : 'Lost') : `${left} to play` };
  }
  if (score.skins) return { big: count(score.skins.won[me.id] ?? 0, 'skin'), small: after };
  if (round.format === 'stableford' && total.points !== null) return { big: `${total.points} pts`, small: after };
  const picked = total.pickedUp ? `${total.pickedUp} picked up` : null;
  // Someone who picked up has no total, so what is there can't be read as one.
  return { big: total.gross === null ? null : String(total.gross), small: [after ?? (picked ? null : total.toPar === null ? null : overPar(total.toPar)), picked].filter(Boolean).join(', ') || null };
}

