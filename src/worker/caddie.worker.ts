import type { Bag, Club } from '../bag/model.ts';
import { recommend, tuneBag, type Conditions, type Result, type TunedBag } from '../caddie/calculator.ts';
import { flatFlight, type ClubFlight } from '../caddie/calibrate.ts';

export type Ask =
  | { kind: 'answer'; bag: Bag; clubs: Club[]; conditions: Conditions }
  | { kind: 'flights'; bag: Bag; clubs: Club[] };
export interface Replies {
  answer: Result;
  flights: ClubFlight[];
}

let lastKey = '';
let lastTuned: TunedBag = [];
function tuned(bag: Bag, clubs: Club[]): TunedBag {
  const key = JSON.stringify([bag, clubs]);
  if (key !== lastKey) {
    lastTuned = tuneBag(bag, clubs);
    lastKey = key;
  }
  return lastTuned;
}

self.onmessage = (e: MessageEvent<{ id: number; ask: Ask }>) => {
  const { id, ask } = e.data;
  const t = tuned(ask.bag, ask.clubs);
  const reply: Replies[Ask['kind']] =
    ask.kind === 'answer' ? recommend(ask.bag, t, ask.conditions) : t.map((x) => flatFlight(x.t, ask.bag));
  self.postMessage({ id, reply });
};
