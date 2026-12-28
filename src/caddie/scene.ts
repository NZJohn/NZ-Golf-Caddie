/**
 * What is on the ground around one hole, laid out as a grid the caddie can look things up in thousands of times a second.
 * Made once for a hole and sent to the background worker once. Every simulated shot is judged against it.
 */
import type { Course } from '../course/mine.ts';
import type { Terrain } from '../course/terrain.ts';
import type { LngLat } from '../geo/geo.ts';

/** Where a ball can finish. The order is the number kept in the grid. */
export const SURFACES = ['rough', 'fairway', 'green', 'tee', 'bunker', 'water', 'trees', 'out', 'path', 'building'] as const;
export type Surface = (typeof SURFACES)[number];

export interface Scene {
  /** Changes when the hole, the course or the player's changes to it do. */
  key: string;
  /** The grid's south-west corner is at `west`, `south` metres from here. Rows run north, columns east, true north up. */
  origin: LngLat;
  west: number;
  south: number;
  stepM: number;
  columns: number;
  rows: number;
  surface: Uint8Array;
  /** Metres above sea level. Null without laser heights. */
  ground: Float32Array | null;
  /** Height of trees and buildings above the ground, from the laser. Null without it. */
  canopy: Float32Array | null;
  /** What the map or the survey can and can't say here. Nothing may be claimed about what isn't known. */
  known: {
    fairways: boolean;
    bunkers: boolean;
    water: boolean;
    outOfBounds: boolean;
    trees: 'laser' | 'map' | 'none';
    greenOutline: boolean;
    /** Year of the survey the trees come from. They have grown or been felled since. */
    treesFrom: string | null;
  };
}

/** The grid around a hole: its line, tees and green with room on every side for a bad shot. Null for a hole with no line. */
export function buildScene(_course: Course, _terrain: Terrain | null, _holeId: string): Scene | null {
  return null;
}
