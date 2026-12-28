/** Hitting balls at a range and writing down how far they went, to set the bag's distances from. */
import type { SwingSize } from '../caddie/calibrate.ts';

export interface RangeShot {
  id: string;
  at: number;
  clubId: string;
  clubName: string;
  size: SwingSize;
  /** Where it landed, metres. */
  carryM: number;
  /** Right (+) or left of the line, metres. Null when they didn't say. */
  rightM: number | null;
  /** Caught badly, by the player's own word. Kept, and left out of the averages. */
  mishit: boolean;
}
export interface RangeSession {
  id: string;
  bagId: string;
  startedAt: number;
  /** Null while it is going. */
  finishedAt: number | null;
  /** Range balls fly shorter. A share taken off, which the player can change. */
  ballShare: number;
  tempC: number | null;
  altitudeM: number | null;
  wind: { helpKmh: number; acrossKmh: number } | null;
  note: string;
  shots: RangeShot[];
  updatedAt: number;
}
