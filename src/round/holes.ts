/** The holes of a round, in the order they are played. Pure. */
import type { RoundHole, RoundState } from './types.ts';

/** What a hole is called everywhere in a round. The second time round a nine is another hole with the same map id. */
export const keyOf = (holeId: string, lap: 1 | 2 = 1): string => (lap === 2 ? `${holeId}@2` : holeId);

export const roundHole = (s: RoundState, key: string = s.hole): RoundHole | null => s.round.holes.find((h) => h.key === key) ?? null;

const myId = (s: RoundState): string | undefined => (s.round.players.find((p) => p.me) ?? s.round.players[0])?.id;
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
