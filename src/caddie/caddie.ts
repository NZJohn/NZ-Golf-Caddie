/**
 * The smart caddie: every club and swing, aimed several ways, hit a few hundred times each with the player's own scatter,
 * and judged by how many strokes it is likely to take from wherever the ball finishes.
 *
 * In a competition none of this runs. `adviseShot` returns the distance alone before any of it is asked.
 */
import type { Bag } from '../bag/model.ts';
import type { LngLat } from '../geo/geo.ts';
import type { Option } from './calculator.ts';
import type { Scene, Surface } from './scene.ts';
import type { ShotQuestion } from './shot.ts';
import type { TunedBag } from './calculator.ts';

export const STRATEGIES = ['safe', 'normal', 'aggressive'] as const;
export type Strategy = (typeof STRATEGIES)[number];

/** Average strokes to finish the hole from each place, by distance to the flag. Approximate, and the player can change it. */
export type StrokesTable = Record<'tee' | 'fairway' | 'rough' | 'sand' | 'recovery' | 'green', [distanceM: number, strokes: number][]>;

export interface CaddieQuestion extends ShotQuestion {
  /** `Scene.key`. The worker already has the scene. */
  scene: string;
  flag: LngLat;
  strategy: Strategy;
  /** Null uses the built-in one. */
  strokes: StrokesTable | null;
  /** The distance the player likes to leave for a lay-up, metres. Null lets the app choose. */
  favouriteM: number | null;
  /** The player chose the target, so the club is for getting there. Otherwise it is only the app's first idea of where to go. */
  picked?: boolean;
}

/** Shares add up to 1. */
export type Chances = Record<Surface, number>;

export interface TreeCheck {
  /** 'over' and 'through' are for the middle of the shot. 'risky' clears, but not by enough for a slightly thin one. */
  verdict: 'clear' | 'risky' | 'blocked';
  /** The tallest thing in the way. */
  at: { alongM: number; heightM: number; ballM: number } | null;
}

export interface Choice {
  option: Option;
  /** Degrees to the right (+) or left (−) of the line to the target. */
  aimDeg: number;
  aim: LngLat;
  /** Middle of where these shots finish, and the ellipse about two in three finish inside. */
  lands: { at: LngLat; alongM: number; acrossM: number; bearing: number };
  chances: Chances;
  /** Strokes to finish the hole from here, this shot included. */
  strokes: number;
  trees: TreeCheck;
  /** Leaves the ball short on purpose. */
  layUp: boolean;
  /** One plain sentence about the main risk, such as "Front bunker in play". Null if there is none to speak of. */
  risk: string | null;
}

export interface CaddieAnswer {
  best: Choice;
  /** The next best with a different club, for comparing. */
  others: Choice[];
  /** How clear-cut it is. Low when the next choice is nearly as good, the position is poor, or much is unknown. */
  confidence: 'high' | 'medium' | 'low';
  why: string;
  /** What isn't known and might matter: "Bunkers not mapped". */
  missing: string[];
}

/** Runs in the worker. Null when the scene can't support an answer, and then the plain advice stands. */
export function chooseShot(_q: CaddieQuestion, _scene: Scene, _bag: Bag, _tuned: TunedBag): CaddieAnswer | null {
  return null;
}
