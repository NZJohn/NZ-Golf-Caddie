import { MPH, simulate, STILL_AIR, type Air, type Launch } from './physics.ts';

/**
 * Natural launch and spin for every club, from two published averages.
 *
 * Each row holds the LPGA and PGA Tour figures. Rows or columns marked `estimate` are not
 * published: they are filled in from neighbouring clubs and loft, and the app labels them.
 */
export interface TourShot {
  ballSpeedMph: number;
  launchDeg: number;
  spinRpm: number;
  estimate?: true;
}
export interface TourRow {
  loft: number;
  lpga: TourShot;
  pga: TourShot;
}
const shot = (ballSpeedMph: number, launchDeg: number, spinRpm: number): TourShot => ({ ballSpeedMph, launchDeg, spinRpm });
const guess = (ballSpeedMph: number, launchDeg: number, spinRpm: number): TourShot => ({
  ballSpeedMph,
  launchDeg,
  spinRpm,
  estimate: true,
});

export const WOODS: TourRow[] = [
  { loft: 10.5, lpga: shot(140, 13.2, 2611), pga: shot(167, 10.9, 2686) },
  { loft: 15, lpga: shot(132, 11.2, 2704), pga: shot(158, 9.2, 3655) },
  { loft: 18, lpga: shot(128, 12.1, 4501), pga: shot(152, 9.4, 4350) },
  { loft: 21, lpga: shot(123, 12.7, 4693), pga: guess(147, 10.4, 4550) },
];
export const IRONS: TourRow[] = [
  { loft: 21, lpga: guess(120, 13.6, 4700), pga: shot(142, 10.4, 4630) },
  { loft: 24, lpga: shot(116, 14.3, 4801), pga: shot(137, 11.0, 4836) },
  { loft: 27, lpga: shot(112, 14.8, 5081), pga: shot(132, 12.1, 5361) },
  { loft: 30.5, lpga: shot(109, 17.1, 5943), pga: shot(127, 14.1, 6231) },
  { loft: 34, lpga: shot(104, 19.0, 6699), pga: shot(120, 16.3, 7097) },
  { loft: 38, lpga: shot(100, 20.8, 7494), pga: shot(115, 18.1, 7998) },
  { loft: 42, lpga: shot(93, 23.9, 7589), pga: shot(109, 20.4, 8647) },
  { loft: 46, lpga: shot(86, 25.7, 8403), pga: shot(102, 24.2, 9304) },
  { loft: 50, lpga: guess(80, 27.3, 8700), pga: guess(95, 26.0, 9600) },
  { loft: 55, lpga: guess(73, 29.2, 8900), pga: guess(87, 28.0, 9900) },
  { loft: 60, lpga: guess(66, 31.2, 9000), pga: guess(79, 30.2, 10000) },
];
/** Published hybrid figures, taken as a 20° club. The LPGA column has none. */
export const HYBRID: TourRow = { loft: 20, lpga: guess(121, 13.2, 4720), pga: shot(146, 10.2, 4437) };

export type ClubKind = 'driver' | 'wood' | 'hybrid' | 'iron' | 'wedge';

export interface NaturalShot {
  lpga: TourShot;
  pga: TourShot;
  /** True when any figure used is not a published average for exactly this club. */
  estimate: boolean;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const mixShot = (a: TourShot, b: TourShot, t: number): TourShot => ({
  ballSpeedMph: mix(a.ballSpeedMph, b.ballSpeedMph, t),
  launchDeg: mix(a.launchDeg, b.launchDeg, t),
  spinRpm: mix(a.spinRpm, b.spinRpm, t),
});

function rowAt(rows: TourRow[], loft: number): NaturalShot {
  const exact = rows.find((r) => Math.abs(r.loft - loft) < 0.01);
  if (exact) return { lpga: exact.lpga, pga: exact.pga, estimate: !!(exact.lpga.estimate || exact.pga.estimate) };
  let i = 0;
  while (i < rows.length - 2 && loft > rows[i + 1]!.loft) i++;
  const a = rows[i]!;
  const b = rows[i + 1]!;
  // A little past either end is fine. Far past it, stay put rather than invent a club.
  const t = Math.max(-0.6, Math.min(1.8, (loft - a.loft) / (b.loft - a.loft)));
  return { lpga: mixShot(a.lpga, b.lpga, t), pga: mixShot(a.pga, b.pga, t), estimate: true };
}

export function naturalShot(kind: ClubKind, loft: number): NaturalShot {
  if (kind === 'driver') return { ...rowAt(WOODS, 10.5), estimate: Math.abs(loft - 10.5) > 1.6 };
  if (kind === 'wood') return rowAt(WOODS, Math.max(13, loft));
  if (kind === 'hybrid') {
    // Follow the irons as loft changes, keeping the hybrid's own offset from an iron of the same loft.
    const here = rowAt(IRONS, loft);
    const base = rowAt(IRONS, HYBRID.loft);
    const shift = (now: TourShot, ref: TourShot, hyb: TourShot): TourShot => ({
      ballSpeedMph: now.ballSpeedMph + hyb.ballSpeedMph - ref.ballSpeedMph,
      launchDeg: now.launchDeg + hyb.launchDeg - ref.launchDeg,
      spinRpm: now.spinRpm + hyb.spinRpm - ref.spinRpm,
    });
    return { lpga: shift(here.lpga, base.lpga, HYBRID.lpga), pga: shift(here.pga, base.pga, HYBRID.pga), estimate: true };
  }
  return rowAt(IRONS, loft);
}

export type Trajectory = 'low' | 'normal' | 'high';
/** Estimates: how a deliberate low or high ball flight changes launch and spin. */
const TRAJECTORY: Record<Trajectory, { launch: number; spin: number }> = {
  low: { launch: 0.84, spin: 0.93 },
  normal: { launch: 1, spin: 1 },
  high: { launch: 1.16, spin: 1.07 },
};

/** How a club launches at any ball speed. */
export type Swing = (ballSpeedMph: number) => Launch;

export interface LaunchMonitor {
  ballSpeedMph?: number | null;
  launchDeg?: number | null;
  spinRpm?: number | null;
}

/**
 * Launch and spin follow the line between the LPGA and PGA columns for this club, carried on
 * past both ends as ball speed changes. This is the rule that reproduces the brief's
 * plays-like table. See DECISIONS.md.
 */
export function swingFor(
  kind: ClubKind,
  loft: number,
  trajectory: Trajectory = 'normal',
  monitor: LaunchMonitor = {},
): Swing {
  const n = naturalShot(kind, loft);
  const shape = TRAJECTORY[trajectory];
  const span = n.pga.ballSpeedMph - n.lpga.ballSpeedMph;
  const maxSpin = 12000;
  const minSpin = Math.min(2000, n.lpga.spinRpm * 0.7);
  return (v) => {
    const t = Math.max(-2.5, Math.min(2.5, (v - n.lpga.ballSpeedMph) / span));
    const launch = mix(n.lpga.launchDeg, n.pga.launchDeg, t) * shape.launch;
    const spin = mix(n.lpga.spinRpm, n.pga.spinRpm, t) * shape.spin;
    return {
      ballSpeedMph: v,
      launchDeg: monitor.launchDeg ?? Math.max(5, Math.min(48, launch)),
      spinRpm: monitor.spinRpm ?? Math.max(minSpin, Math.min(maxSpin, spin)),
    };
  };
}

/** Part swings keep the club's own launch, with spin falling in step with speed. Estimate. */
export function partSwing(full: Launch): Swing {
  return (v) => ({
    ...full,
    ballSpeedMph: v,
    spinRpm: Math.max(2500, full.spinRpm * Math.min(1.2, v / full.ballSpeedMph)),
  });
}

const MIN_SPEED = 12;
const MAX_SPEED = 230;

/** Ball speed that gets exactly `target` metres, or null when none does. `far` is how far a speed gets, or −1 for nowhere. */
export function speedToReach(target: number, far: (ballSpeedMph: number) => number): number | null {
  let [lo, hi] = [MIN_SPEED, MAX_SPEED];
  let [short, long] = [far(lo) - target, far(hi) - target];
  if (long < 0) return null;
  if (short > 0) return short < 0.5 ? lo : null;
  let last = 0;
  for (let i = 0; i < 40; i++) {
    // Down the straight line between the two, which is quick because distance grows evenly with speed. Halving
    // the gap instead now and then gets past the jump at a height it can only just reach.
    const mid = i % 4 === 3 || short <= -target ? (lo + hi) / 2 : hi - (long * (hi - lo)) / (long - short);
    const off = far(mid) - target;
    if (Math.abs(off) < 0.004) return mid;
    if (hi - lo < 0.002) break;
    const side = off > 0 ? 1 : -1;
    if (side > 0) [hi, long] = [mid, off];
    else [lo, short] = [mid, off];
    // The end that hasn't moved twice running counts for half, or it would hold the line back.
    if (side === last) side > 0 ? (short /= 2) : (long /= 2);
    last = side;
  }
  // Just above and below a carry limit (a high target) the answer can jump. Refuse to fudge it.
  return Math.abs(far(hi) - target) < 0.5 ? hi : null;
}

/**
 * Ball speed that carries exactly `target` metres, or null when no speed can. The target may
 * be above or below the ball.
 */
export const speedForCarry = (swing: Swing, target: number, air: Air = STILL_AIR, targetHeight = 0): number | null =>
  speedToReach(target, (v) => simulate(swing(v), air, { targetHeight, targetDistance: target }).landing?.carry ?? -1);

export const speedMs = (mph: number): number => mph * MPH;
