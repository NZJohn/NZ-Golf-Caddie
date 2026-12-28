/**
 * Club advice for a shot on a real course: the calculator's flight, over the course's own ground.
 *
 * In a competition this returns the distance and nothing else, so no screen can show what the Rules don't allow
 * (Rule 4.3a: no height changes, no suggested club or line). Keep that here and not in the screens.
 */
import type { Course } from '../course/mine.ts';
import type { Terrain } from '../course/terrain.ts';
import type { Firmness } from '../flight/roll.ts';
import { distanceM, type LngLat } from '../geo/geo.ts';
import type { Lie, Wind } from '../round/types.ts';
import type { Answer, Problem } from './calculator.ts';

export interface ShotSetup {
  from: LngLat;
  target: LngLat;
  lie: Lie;
  wind: Wind | null;
  tempC: number | null;
  pressureHpa: number | null;
  firmness: Firmness;
  windGrowsWithHeight: boolean;
  /** Typed from a laser, and used instead of the measured distance. */
  laserM: number | null;
  competition: boolean;
}

/** Everything the background worker needs, small enough to send with every question. */
export interface ShotQuestion {
  setup: ShotSetup;
  distanceM: number;
  /** Ground under and around the line, metres above the ball. Null where heights aren't good enough. */
  ground: { stepM: number; halfWidthM: number; lengthM: number; heights: Float32Array } | null;
}

export type ShotAdvice =
  /** All there is in a competition, and all there can be without clubs. */
  | { kind: 'distance'; distanceM: number }
  | { kind: 'problem'; distanceM: number; problem: Problem; climbM: number | null }
  | {
      kind: 'advice';
      distanceM: number;
      /** Null when heights aren't good enough, which the screen has to say. */
      climbM: number | null;
      answer: Answer;
      /** What had to be guessed, in words fit to show: "No wind forecast", "Rough heights". */
      missing: string[];
    };

export function shotQuestion(_course: Course, _terrain: Terrain | null, setup: ShotSetup): ShotQuestion {
  return { setup, distanceM: setup.laserM ?? distanceM(setup.from, setup.target), ground: null };
}
