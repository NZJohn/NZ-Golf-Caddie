import type { Bag, Club } from '../bag/model.ts';
import { recommend, tuneBag, type Conditions, type Result, type TunedBag } from '../caddie/calculator.ts';
import { flatFlight, type ClubFlight } from '../caddie/calibrate.ts';
import { adviseShot, type ShotAdvice, type ShotQuestion } from '../caddie/shot.ts';

export type Ask =
  | { kind: 'answer'; bag: Bag; clubs: Club[]; conditions: Conditions }
  | { kind: 'flights'; bag: Bag; clubs: Club[] }
  /** `tries` only makes a question that failed a new one. */
  | { kind: 'shot'; bag: Bag; clubs: Club[]; question: ShotQuestion; tries?: number };
export interface Replies {
  answer: Result;
  flights: ClubFlight[];
  shot: ShotAdvice;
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

function answer(ask: Ask): Replies[Ask['kind']] {
  const t = tuned(ask.bag, ask.clubs);
  if (ask.kind === 'answer') return recommend(ask.bag, t, ask.conditions);
  if (ask.kind === 'shot') return adviseShot(ask.question, ask.bag, t);
  return t.map((x) => flatFlight(x.t, ask.bag));
}

self.onmessage = (e: MessageEvent<{ id: number; ask: Ask }>) => {
  const { id, ask } = e.data;
  self.postMessage({ id, reply: answer(ask) });
};
