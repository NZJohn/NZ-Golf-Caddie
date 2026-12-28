/** A made-up hole for the tests: 80 m either side of the ball and 340 m on, playing due north from [0, 0]. */
import { ON, type Scene, type Surface } from '../src/caddie/scene.ts';
import { localFrame, type LngLat } from '../src/geo/geo.ts';

export const BALL: LngLat = [169.14, -44.69];
const f = localFrame(BALL);
/** Metres on, and to the right. */
export const spot = (on: number, right = 0): LngLat => f.toLngLat([right, on]);

interface Made {
  /** Metres above the ball. Null for no laser. */
  ground?: ((right: number, on: number) => number) | null;
  /** Metres above the ground. */
  trees?: (right: number, on: number) => number;
  surface?: (right: number, on: number) => Surface;
  known?: Partial<Scene['known']>;
}
export function made({ ground = () => 0, trees = () => 0, surface = () => 'rough', known }: Made = {}): Scene {
  const [west, south, columns, rows] = [-80, -80, 160, 420];
  const n = columns * rows;
  const each = <T,>(get: (right: number, on: number) => T): T[] => Array.from({ length: n }, (_, i) => get(west + (i % columns) + 0.5, south + Math.floor(i / columns) + 0.5));
  return {
    key: 'made', origin: BALL, west, south, stepM: 1, columns, rows,
    surface: new Uint8Array(each((x, y) => ON[surface(x, y)])),
    ground: ground && new Float32Array(each((x, y) => 300 + ground(x, y))),
    canopy: ground && new Float32Array(each(trees)),
    line: [[0, 0], [0, 330]],
    green: [0, 330],
    known: { fairways: true, bunkers: true, water: true, outOfBounds: false, trees: ground ? 'laser' : 'map', greenOutline: true, treesFrom: ground ? '2021' : null, ...known },
  };
}
/** Trees of one height in a box. */
export const block = (height: number, on: [number, number], right: [number, number] = [-80, 80]) => (x: number, y: number): number =>
  y >= on[0] && y <= on[1] && x >= right[0] && x <= right[1] ? height : 0;
