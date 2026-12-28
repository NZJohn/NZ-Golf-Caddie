/** A plan for the whole hole, tee to green: a club and a place to put it for each shot. */
import type { LngLat } from '../geo/geo.ts';
import type { Bag } from '../bag/model.ts';
import type { CaddieQuestion } from './caddie.ts';
import type { TunedBag } from './calculator.ts';
import type { SwingSize } from './calibrate.ts';
import type { Scene } from './scene.ts';

export interface PlannedShot {
  from: LngLat;
  to: LngLat;
  clubId: string;
  clubName: string;
  size: SwingSize;
  distanceM: number;
  /** Such as "Short of the water" or "Leaves 95 m, your favourite". */
  note: string | null;
}
export interface HolePlan {
  shots: PlannedShot[];
  /** Average strokes to finish, putts included. */
  strokes: number;
  /** Such as "Driver brings the left bunker into play". */
  warnings: string[];
}
export const planHole = (_q: CaddieQuestion, _scene: Scene, _bag: Bag, _tuned: TunedBag): HolePlan | null => null;
