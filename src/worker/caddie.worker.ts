import type { Bag, Club } from '../bag/model.ts';
import { recommend, tuneBag, type Conditions, type Result, type TunedBag } from '../caddie/calculator.ts';
import { flatFlight, type ClubFlight } from '../caddie/calibrate.ts';
import { chooseShot, type CaddieAnswer, type CaddieQuestion } from '../caddie/caddie.ts';
import { planSteps, type HolePlan, type PlanQuestion } from '../caddie/plan.ts';
import { buildScene, type Scene } from '../caddie/scene.ts';
import { adviseShot, type ShotAdvice, type ShotQuestion } from '../caddie/shot.ts';
import { warmUp } from '../caddie/warmup.ts';
import { treeAdvice, type TreeAdvice } from '../caddie/ways.ts';
import type { Course } from '../course/mine.ts';
import type { Terrain } from '../course/terrain.ts';

export type Ask =
  | { kind: 'answer'; bag: Bag; clubs: Club[]; conditions: Conditions }
  | { kind: 'flights'; bag: Bag; clubs: Club[] }
  /** Practise on a made-up hole until the first real one comes, because code that has run is several times faster. */
  | { kind: 'warm'; bag: Bag; clubs: Club[] }
  /** `tries` only makes a question that failed a new one. */
  | { kind: 'shot'; bag: Bag; clubs: Club[]; question: ShotQuestion; tries?: number }
  /** Asked once for a hole, and kept here. The questions after it name the scene by its key. */
  | { kind: 'scene'; course: Course; terrain: Terrain | null; holeId: string }
  | { kind: 'caddie'; bag: Bag; clubs: Club[]; question: CaddieQuestion; tries?: number }
  /** What to do about trees in the way, for the same question. */
  | { kind: 'trees'; bag: Bag; clubs: Club[]; question: CaddieQuestion }
  | { kind: 'plan'; bag: Bag; clubs: Club[]; question: PlanQuestion; tries?: number };
export interface Replies {
  answer: Result;
  flights: ClubFlight[];
  warm: null;
  shot: ShotAdvice;
  /** Null for a hole with too little on the map to make one. */
  scene: Scene | null;
  /** Null when the scene can't support an answer. */
  caddie: CaddieAnswer | null;
  trees: TreeAdvice | null;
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

/** In steps, so that a real question can come in between. There is no more of it once a real hole has. */
let practice: ReturnType<typeof warmUp> | null | undefined;
function practise(): void {
  if (practice?.next().done === false) setTimeout(attempt, 0, 0, practise);
}

/** A plan takes several times as long as an answer. Whatever comes in while one is being made goes first. */
type Later = Generator<undefined, HolePlan | null, undefined>;
function answer(ask: Ask): Replies[Ask['kind']] | Later {
  if (ask.kind === 'scene') {
    practice = null;
    scene = buildScene(ask.course, ask.terrain, ask.holeId);
    return scene;
  }
  const t = tuned(ask.bag, ask.clubs);
  if (ask.kind === 'warm') {
    if (practice === undefined) {
      practice = warmUp(ask.bag, t);
      setTimeout(attempt, 0, 0, practise);
    }
    return null;
  }
  if (ask.kind === 'caddie' || ask.kind === 'plan' || ask.kind === 'trees') {
    if (ask.question.setup.competition || scene?.key !== ask.question.scene) return null;
    return { caddie: chooseShot, plan: planSteps, trees: treeAdvice }[ask.kind](ask.question, scene, ask.bag, t);
  }
  if (ask.kind === 'answer') return recommend(ask.bag, t, ask.conditions);
  if (ask.kind === 'shot') return adviseShot(ask.question, ask.bag, t);
  return t.map((x) => flatFlight(x.t, ask.bag));
}

function carryOn(id: number, plan: Later): void {
  const { done, value } = plan.next();
  if (done) self.postMessage({ id, reply: value });
  else setTimeout(attempt, 0, id, () => carryOn(id, plan));
}
/** One question it can't do mustn't cost the hole it has made, or the questions behind it. */
function attempt(id: number, work: () => void): void {
  try {
    work();
  } catch (why) {
    console.error(why);
    self.postMessage({ id, failed: String(why) });
  }
}
self.onmessage = ({ data: { id, ask } }: MessageEvent<{ id: number; ask: Ask }>) =>
  attempt(id, () => {
    const reply = answer(ask);
    if (ask.kind === 'plan' && reply) carryOn(id, reply as Later);
    else self.postMessage({ id, reply });
  });
