/**
 * How many strokes it usually takes to finish a hole from each place, by distance to the flag. All of it is approximate:
 * round figures worked out for this app from what a scratch player and a 20 handicapper usually score, and drawn out in a
 * straight line between and past them. The player can change them.
 */
import type { Lie } from '../round/types.ts';
import type { StrokesTable } from './caddie.ts';

export type Place = keyof StrokesTable;
export const PLACES: Place[] = ['tee', 'fairway', 'rough', 'sand', 'recovery', 'green'];

/** Metres, a scratch player, a 20 handicapper. */
type Row = [distanceM: number, scratch: number, twenty: number];
const FAIRWAY: Row[] = [
  [5, 2.15, 2.5], [20, 2.4, 2.8], [50, 2.65, 3.15], [100, 2.85, 3.55], [150, 3.05, 4], [200, 3.35, 4.5],
  [250, 3.75, 4.95], [300, 3.95, 5.3], [400, 4.35, 6.05], [500, 4.8, 6.8], [600, 5.35, 7.6],
];
/** What each other place adds to the fairway at the same distance. */
const EXTRA: Record<'rough' | 'sand' | 'recovery', Row[]> = {
  rough: [[5, 0.1, 0.12], [50, 0.15, 0.2], [150, 0.22, 0.27], [600, 0.25, 0.3]],
  sand: [[5, 0.25, 0.6], [30, 0.3, 0.6], [80, 0.45, 0.65], [200, 0.45, 0.6], [600, 0.45, 0.6]],
  recovery: [[5, 0.4, 0.6], [50, 0.6, 0.75], [150, 0.75, 0.85], [600, 0.8, 0.9]],
};
/** A tee is a perfect lie. */
const TEE_SAVES = 0.08;
const GREEN: Row[] = [[0.3, 1, 1.02], [1, 1.05, 1.15], [2, 1.3, 1.5], [3, 1.5, 1.7], [5, 1.72, 1.9], [8, 1.88, 2.04], [12, 1.98, 2.16], [20, 2.13, 2.37], [30, 2.3, 2.6], [45, 2.5, 2.9]];

const for2 = (h: number) => ([d, a, b]: Row): [number, number] => [d, Math.round((a + ((b - a) * h) / 20) * 100) / 100];
const between = (rows: [number, number][], d: number): number => {
  const i = rows.findIndex(([m]) => m >= d);
  if (i <= 0) return (i ? rows.at(-1) : rows[0])![1];
  const [[d0, v0], [d1, v1]] = [rows[i - 1]!, rows[i]!];
  return v0 + ((v1 - v0) * (d - d0)) / (d1 - d0);
};

/** Our own estimate for a handicap. Not knowing it counts as 20, as the spread does. */
export function usualStrokes(handicap: number | null): StrokesTable {
  const row = for2(Math.max(-5, Math.min(54, handicap ?? 20)));
  const fairway = FAIRWAY.map(row);
  const plus = (rows: Row[]) => fairway.map(([d, v]): [number, number] => [d, Math.round((v + between(rows.map(row), d)) * 100) / 100]);
  return {
    tee: fairway.filter(([d]) => d >= 50).map(([d, v]) => [d, Math.round((v - TEE_SAVES) * 100) / 100]),
    fairway,
    rough: plus(EXTRA.rough),
    sand: plus(EXTRA.sand),
    recovery: plus(EXTRA.recovery),
    green: GREEN.map(row),
  };
}

/** A table ready to look things up in: one number for each metre from 0. */
export type Strokes = Record<Place, Float32Array>;
const FURTHEST = 750;
/** Closer is always better, by at least this much a metre. */
const LEAST = 0.0004;

/**
 * Whatever the player types, further away never counts as better, and sand and trees never count as better than grass at the
 * same distance. Otherwise one slip on the settings screen would have the caddie aiming at a bunker.
 */
export function strokesFor(table: StrokesTable): Strokes {
  const out = {} as Strokes;
  for (const p of PLACES) {
    const rows = table[p].filter((r) => r.every(Number.isFinite)).sort((a, b) => a[0] - b[0]);
    const from = rows.length ? rows : usualStrokes(null)[p];
    const [last, before] = [from.at(-1)!, from.at(-2)];
    const slope = before && last[0] > before[0] ? Math.max(LEAST, (last[1] - before[1]) / (last[0] - before[0])) : 0.008;
    const v = new Float32Array(FURTHEST + 2);
    for (let m = 0; m < v.length; m++) {
      const usual = m > last[0] ? last[1] + (m - last[0]) * slope : between(from, m);
      v[m] = m ? Math.max(usual, v[m - 1]! + LEAST) : Math.max(1, usual);
    }
    out[p] = v;
  }
  for (let m = 0; m < FURTHEST + 2; m++) {
    out.green[m] = Math.min(out.green[m]!, out.fairway[m]!);
    out.rough[m] = Math.max(out.rough[m]!, out.fairway[m]!);
    out.sand[m] = Math.max(out.sand[m]!, out.rough[m]!);
    out.recovery[m] = Math.max(out.recovery[m]!, out.rough[m]!);
  }
  return out;
}
export function strokesAt(s: Strokes, place: Place, distanceM: number): number {
  const d = Math.max(0, Math.min(FURTHEST, distanceM));
  const i = Math.floor(d);
  const v = s[place];
  return v[i]! + (v[i + 1]! - v[i]!) * (d - i);
}

/** Where the ball lies now, as the table has it. */
export const PLACE_OF: Record<Lie, Place> = {
  tee: 'tee', fairway: 'fairway', bare: 'fairway', lightRough: 'rough', heavyRough: 'recovery', fairwayBunker: 'sand', greensideBunker: 'sand', trees: 'recovery', green: 'green',
};
