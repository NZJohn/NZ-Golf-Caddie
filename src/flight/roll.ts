import type { ClubKind } from './clubs.ts';
import type { Ground } from './physics.ts';

export type Firmness = 'soft' | 'normal' | 'firm';
/** Estimates. */
export const FIRMNESS: Record<Firmness, number> = { soft: 0.45, normal: 1, firm: 1.6 };

const DEG = Math.PI / 180;

/** Estimated bounce and roll on level fairway of normal firmness, as a share of carry. */
export function defaultRoll(kind: ClubKind, loft: number, carry: number): number {
  const table: [number, number][] =
    kind === 'driver' || kind === 'wood'
      ? [[10.5, 0.09], [15, 0.075], [18, 0.055], [24, 0.045]]
      : [[18, 0.055], [24, 0.05], [30, 0.04], [38, 0.028], [46, 0.018], [55, 0.012], [62, 0.008]];
  const l = Math.max(table[0]![0], Math.min(table.at(-1)![0], loft));
  let i = 0;
  while (i < table.length - 2 && l > table[i + 1]![0]) i++;
  const [l0, r0] = table[i]!;
  const [l1, r1] = table[i + 1]!;
  return carry * (r0 + ((r1 - r0) * (l - l0)) / (l1 - l0));
}

export interface RollInput {
  /** Roll on flat, normal ground for this club: the player's own total minus carry, or the default. */
  base: number;
  /** Landing angle this club has on flat ground in still air. */
  baseLandingDeg: number;
  landingDeg: number;
  firmness: Firmness;
  /** Slope of the ground where it lands, along the line of travel. Uphill is positive, 0.1 is 10%. */
  slope: number;
}

/**
 * A ball coming in flatter than usual runs on; a steeper one stops. Ground that falls away
 * makes any landing flatter, so slope is folded into the landing angle.
 */
export function roll({ base, baseLandingDeg, landingDeg, firmness, slope }: RollInput): number {
  const meets = Math.max(8, landingDeg + Math.atan(slope) / DEG);
  const usual = Math.max(8, baseLandingDeg);
  const factor = Math.pow(Math.tan(usual * DEG) / Math.tan(Math.min(80, meets) * DEG), 1.2);
  return Math.max(0, base) * FIRMNESS[firmness] * Math.min(3, factor);
}

/** Estimates. A slope this steep down keeps a ball rolling on fairway, and the same up halves its run. */
const HOLDS = 0.3;
/** However steep the way down, grass takes at least this share of what it does on the level. */
const LEAST = 0.35;

/** And long grass or sand stops it in this share of the distance. */
const GRIPS = 0.25;

/** How far a ball that would run `run` metres on the level goes over real ground, from where it lands. `grips` is where it isn't mown, and `stops` where it ends whatever is left. */
export function runOut(ground: Ground, x: number, y: number, run: number, grips?: (x: number) => boolean, stops?: (x: number) => boolean): number {
  let left = run;
  let gone = 0;
  let here = left > 0 ? ground(x, y) : 0;
  while (left > 0 && !stops?.(x + gone)) {
    const next = ground(x + gone + 1, y);
    const cost = Math.max(LEAST, 1 + (next - here) / HOLDS) / (grips?.(x + gone) ? GRIPS : 1);
    if (left < cost) return gone + left / cost;
    left -= cost;
    here = next;
    gone++;
  }
  return gone;
}
