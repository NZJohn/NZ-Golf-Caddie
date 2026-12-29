/** Hitting balls at a range and writing down how far they went, to set the bag's distances from. */
import type { SwingSize } from '../caddie/calibrate.ts';

/** Never changed once it is saved. Putting one right takes it out and adds another with the same `at`, so two phones always agree. */
export interface RangeShot {
  id: string;
  at: number;
  clubId: string;
  clubName: string;
  size: SwingSize;
  /** Where it landed, metres, as the player saw it: with a range ball, in that day's air. See `onCourse`. 0 for a mishit they gave no distance for. */
  carryM: number;
  /** Right (+) or left of the line, metres. Null when they didn't say. */
  rightM: number | null;
  /** All they said was which side. There are no metres then, so `rightM` is null. */
  side?: Side;
  /** Caught badly, by the player's own word. Kept, and left out of the averages. */
  mishit: boolean;
}
export type Side = 'left' | 'straight' | 'right';
export interface RangeSession {
  id: string;
  bagId: string;
  startedAt: number;
  /** Null while it is going. */
  finishedAt: number | null;
  /** Range balls fly shorter. A share taken off, which the player can change. */
  ballShare: number;
  /** Null when they didn't say. The air is then taken to be like the bag's own. */
  tempC: number | null;
  altitudeM: number | null;
  /** Helping is +, and from the left is +. */
  wind: { helpKmh: number; acrossKmh: number } | null;
  note: string;
  /** In the order they were hit. */
  shots: RangeShot[];
  updatedAt: number;
  /** When anything but the shots last changed, so that a ball hit later on one phone doesn't undo a note written on another. */
  detailsAt?: number;
  /** Ids of the shots taken out. Without them, an older copy would bring those back. */
  removed?: string[];
}
