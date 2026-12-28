import type { Bag, Club } from '../bag/model.ts';
import { recommend, tuneBag, type Conditions, type Result, type TunedBag } from '../caddie/calculator.ts';
import { flatFlight, type ClubFlight } from '../caddie/calibrate.ts';
import { chooseShot, type CaddieAnswer, type CaddieQuestion } from '../caddie/caddie.ts';
import { planHole, type HolePlan } from '../caddie/plan.ts';
import type { Scene } from '../caddie/scene.ts';
import { adviseShot, type ShotAdvice, type ShotQuestion } from '../caddie/shot.ts';

export type Ask =
  | { kind: 'answer'; bag: Bag; clubs: Club[]; conditions: Conditions }
  | { kind: 'flights'; bag: Bag; clubs: Club[] }
  /** `tries` only makes a question that failed a new one. */
  | { kind: 'shot'; bag: Bag; clubs: Club[]; question: ShotQuestion; tries?: number }
  /** Sent once for a hole. The questions after it name the scene by its key. */
  | { kind: 'scene'; bag: Bag; clubs: Club[]; scene: Scene }
  | { kind: 'caddie'; bag: Bag; clubs: Club[]; question: CaddieQuestion; tries?: number }
  | { kind: 'plan'; bag: Bag; clubs: Club[]; question: CaddieQuestion; tries?: number };
export interface Replies {
  answer: Result;
  flights: ClubFlight[];
  shot: ShotAdvice;
  scene: null;
  /** Null when the scene isn't here any more, and it has to be sent again, or can't support an answer. */
  caddie: CaddieAnswer | null;
  plan: HolePlan | null;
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

let scene: Scene | null = null;

function answer(ask: Ask): Replies[Ask['kind']] {
  if (ask.kind === 'scene') {
    scene = ask.scene;
    return null;
  }
  const t = tuned(ask.bag, ask.clubs);
  if (ask.kind === 'caddie' || ask.kind === 'plan') {
    if (ask.question.setup.competition || scene?.key !== ask.question.scene) return null;
    return (ask.kind === 'caddie' ? chooseShot : planHole)(ask.question, scene, ask.bag, t);
  }
  if (ask.kind === 'answer') return recommend(ask.bag, t, ask.conditions);
  if (ask.kind === 'shot') return adviseShot(ask.question, ask.bag, t);
  return t.map((x) => flatFlight(x.t, ask.bag));
}

self.onmessage = (e: MessageEvent<{ id: number; ask: Ask }>) => {
  const { id, ask } = e.data;
  self.postMessage({ id, reply: answer(ask) });
};
