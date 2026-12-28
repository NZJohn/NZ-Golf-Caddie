import type { RoundHole, RoundState } from './types.ts';

/** What the card says about a hole for one player: men and women can have different pars. */
export interface PlayerHole {
  par: number | null;
  strokeIndex: number | null;
  lengthM: number | null;
}
export function playerHole(_state: RoundState, _playerId: string, _hole: RoundHole): PlayerHole {
  return { par: null, strokeIndex: null, lengthM: null };
}
/** Strokes a player gets on a hole. 0 when handicaps don't count or something needed isn't known. */
export const strokesOn = (_state: RoundState, _playerId: string, _hole: RoundHole): number => 0;
