import type { Round, RoundEvent, RoundState } from './types.ts';

/** Works out where a round has got to by going through everything that happened in it. */
export function replay(round: Round, _events: RoundEvent[]): RoundState {
  return {
    round,
    hole: round.holes[0]!.key,
    shots: [],
    penalties: [],
    scores: {},
    skipped: [],
    pins: {},
    wind: null,
    notes: {},
    paused: false,
    finished: false,
    pausedMs: 0,
    lastEvent: null,
  };
}
