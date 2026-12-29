/**
 * The slope under the player's feet and what it does to the shot. Pure.
 *
 * Standing with a slope tips the whole swing with it, so an uphill lie sends the ball out higher and a side slope sends it
 * towards the low side, whichever hand the player is. How much of that a golfer really gets is an estimate.
 */
import { TOO_SMALL_PCT } from '../course/slope.ts';
import { sampleTerrain, type Terrain } from '../course/terrain.ts';
import type { Launch } from '../flight/physics.ts';
import { localFrame, type LngLat } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import type { Lie } from '../round/types.ts';
import type { TunedSwing } from './calibrate.ts';
import type { Scene } from './scene.ts';

const DEG = Math.PI / 180;

export interface Stance {
  /** Percent the ground climbs (+) or falls (−) towards the target under the ball. 0 when it is too little to trust. */
  upPct: number;
  /** Percent it is higher on the right (+) or on the left (−), looking at the target. */
  rightPct: number;
}
export const LEVEL: Stance = { upPct: 0, rightPct: 0 };

/** Well over what counts on a green: the grass is longer, the ball isn't quite where the GPS says, and nobody feels less than this. */
export const STANCE_PCT = 2.5 * TOO_SMALL_PCT;
/** The bell curve the ground is averaged with, about as wide as a stance. */
const SMOOTH_M = 1.5;
/** A slope has to be this many times bigger than how much it changes over the few metres the ball could be in. */
const STEADY = 1.5;
/** Steeper than this and it is a wall, a ditch or the lip of something, and nobody is standing on it. */
const WALL_PCT = 60;

/** As much of a scene as this needs. */
type Heights = Pick<Scene, 'origin' | 'ground' | 'west' | 'south' | 'stepM' | 'columns' | 'rows'>;
/**
 * How the ground lies where the ball is, for a shot on this bearing. Null when it isn't known: no laser heights, or sand, where
 * the survey saw another day's rakings. Tees are built flat, and one beside a bank would only read the bank.
 */
export function stanceAt(scene: Heights, from: LngLat, bearing: number, { lie = 'fairway', accuracyM = null }: { lie?: Lie; accuracyM?: number | null } = {}): Stance | null {
  if (lie === 'tee' || lie === 'green') return LEVEL;
  if (!scene.ground || lie === 'fairwayBunker' || lie === 'greensideBunker') return null;
  const [x, y] = localFrame(scene.origin).toXY(from);
  const [ux, uy] = [Math.sin(bearing * DEG), Math.cos(bearing * DEG)];
  const middle = plate(scene, x, y);
  if (!middle) return null;
  // The ball could be anywhere within a few metres. A slope that isn't there a step away is not one to swing for.
  const out = Math.max(1.5, Math.min(6, accuracyM ?? 3));
  const about = [middle];
  for (let a = 0; a < 360; a += 45) {
    const p = plate(scene, x + out * Math.sin(a * DEG), y + out * Math.cos(a * DEG));
    if (p) about.push(p);
  }
  const part = (e: number, n: number): number => {
    const all = about.map((p) => 100 * (p[0] * e + p[1] * n));
    const mean = all.reduce((s, v) => s + v, 0) / all.length;
    const wobble = Math.sqrt(all.reduce((s, v) => s + (v - mean) ** 2, 0) / all.length);
    return Math.abs(mean) < STANCE_PCT || Math.abs(mean) < STEADY * wobble || Math.abs(mean) > WALL_PCT ? 0 : mean;
  };
  return { upPct: part(ux, uy), rightPct: part(uy, -ux) };
}
/** Far enough round the ball for `stanceAt`, metres. */
const PATCH_M = 11;
/** The same for a shot looked at afterwards, straight from the heights, when nobody has made the scene of its hole. */
export function stanceFrom(terrain: Terrain | null, from: LngLat, bearing: number, about: { lie: Lie; accuracyM: number | null }): Stance | null {
  if (about.lie === 'tee' || about.lie === 'green') return LEVEL;
  if (terrain?.meta.ground.source !== 'lidar-1m') return null;
  const f = localFrame(from);
  // Over a few metres the two sets of coordinates differ by a turn and nothing else.
  const [e, n] = toNZTM(from);
  const [east, north] = [toNZTM(f.toLngLat([100, 0])), toNZTM(f.toLngLat([0, 100]))];
  const across = 2 * PATCH_M;
  const ground = new Float32Array(across * across);
  for (let r = 0; r < across; r++)
    for (let c = 0; c < across; c++) {
      const [x, y] = [(c + 0.5 - PATCH_M) / 100, (r + 0.5 - PATCH_M) / 100];
      ground[r * across + c] = sampleTerrain(terrain, 'ground', e + x * (east[0] - e) + y * (north[0] - e), n + x * (east[1] - n) + y * (north[1] - n));
    }
  return stanceAt({ origin: from, ground, west: -PATCH_M, south: -PATCH_M, stepM: 1, columns: across, rows: across }, from, bearing, about);
}
/** Rise in metres for each metre east and north, from a flat plate laid on the heights around a spot. */
function plate({ ground, west, south, stepM, columns, rows }: Heights, x: number, y: number): [east: number, north: number] | null {
  const reach = 2.5 * SMOOTH_M;
  const [c0, c1] = [Math.max(0, Math.ceil((x - reach - west) / stepM - 0.5)), Math.min(columns - 1, Math.floor((x + reach - west) / stepM - 0.5))];
  const [r0, r1] = [Math.max(0, Math.ceil((y - reach - south) / stepM - 0.5)), Math.min(rows - 1, Math.floor((y + reach - south) / stepM - 0.5))];
  let s = 0, sx = 0, sy = 0, sz = 0, sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0, base = NaN;
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      const h = ground![r * columns + c]!;
      if (Number.isNaN(h)) continue;
      if (Number.isNaN(base)) base = h;
      const [dx, dy, z] = [west + (c + 0.5) * stepM - x, south + (r + 0.5) * stepM - y, h - base];
      const w = Math.exp(-(dx * dx + dy * dy) / (2 * SMOOTH_M * SMOOTH_M));
      s += w;
      sx += w * dx;
      sy += w * dy;
      sz += w * z;
      sxx += w * dx * dx;
      sxy += w * dx * dy;
      syy += w * dy * dy;
      sxz += w * dx * z;
      syz += w * dy * z;
    }
  if (s * stepM * stepM < SMOOTH_M * SMOOTH_M * Math.PI) return null; // half of what there should be
  const [cxx, cxy, cyy, cxz, cyz] = [sxx - (sx * sx) / s, sxy - (sx * sy) / s, syy - (sy * sy) / s, sxz - (sx * sz) / s, syz - (sy * sz) / s];
  const det = cxx * cyy - cxy * cxy;
  return det > 0.05 * s * s ? [(cxz * cyy - cyz * cxy) / det, (cyz * cxx - cxz * cxy) / det] : null;
}

/** Estimates. How much of the slope gets into the swing: a golfer leans into it and doesn't tip all the way with it. */
const TIPS = 0.8;
/** Speed lost to keeping their balance, for each degree. */
const BALANCE = 0.004;
/** And how much wider and longer the shots scatter. */
const WILDER = 0.03;
const degrees = (pct: number): number => Math.atan(pct / 100) / DEG;
const steepness = (s: Stance): number => degrees(Math.hypot(s.upPct, s.rightPct));

/** How many times wider and longer shots scatter from here. 1 on level ground. */
export const slopeSpread = (s: Stance): number => 1 + WILDER * steepness(s);

/**
 * The same swing from a slope: tipped up or down with it, and over towards the low side. The ball then starts and curves that
 * way (`startDeg` and `axisDeg`), on top of any shape the player already has.
 */
export function onSlope(l: Launch, s: Stance): Launch {
  if (!s.upPct && !s.rightPct) return l;
  const side = -degrees(s.rightPct) * TIPS;
  return {
    ...l,
    ballSpeedMph: l.ballSpeedMph * Math.max(0.85, 1 - BALANCE * steepness(s)),
    launchDeg: Math.max(2, Math.min(60, l.launchDeg + degrees(s.upPct) * TIPS)),
    axisDeg: (l.axisDeg ?? 0) + side,
    startDeg: (l.startDeg ?? 0) + Math.atan(Math.tan(l.launchDeg * DEG) * Math.sin(side * DEG)) / DEG,
  };
}
/** A tuned swing from a slope. Its usual carry stays the usual one. */
export const fromSlope = (t: TunedSwing, s: Stance): TunedSwing =>
  !s.upPct && !s.rightPct ? t : { ...t, launch: onSlope(t.launch, s), swing: (v) => onSlope(t.swing(v), s) };

const STEEP: [pct: number, word: string][] = [[6, 'Slight '], [12, ''], [20, 'Steep '], [Infinity, 'Very steep ']];
const named = (pct: number, what: string): string => {
  const word = STEEP.find(([to]) => Math.abs(pct) < to)![1];
  return `${word}${word ? what : what[0]!.toUpperCase() + what.slice(1)}, about ${Math.round(Math.abs(pct))}%`;
};
/** What a golfer would say about the lie, and what to expect. Empty on level ground. "Uphill lie, about 8%. It comes out higher and stops sooner." */
export function stanceWords(s: Stance, leftHanded = false): string[] {
  const out: string[] = [];
  if (s.upPct) out.push(`${named(s.upPct, s.upPct > 0 ? 'uphill lie' : 'downhill lie')}. ${s.upPct > 0 ? 'The ball comes out higher and stops sooner' : 'The ball comes out lower and runs on'}.`);
  if (s.rightPct) {
    const low = s.rightPct > 0 ? 'left' : 'right';
    const high = (s.rightPct > 0) === leftHanded ? 'below' : 'above';
    out.push(`${named(s.rightPct, 'side slope')}. The ball is ${high} your feet${leftHanded ? '' : ' if you’re right-handed'}, and tends to go ${low}.`);
  }
  return out;
}
/** One short reason for the line under the club: "from an uphill lie". Null when there is nothing to say. */
export function stanceReason(s: Stance): string | null {
  const [up, side] = [Math.abs(s.upPct), Math.abs(s.rightPct)];
  if (!up && !side) return null;
  return up >= side ? `off ${s.upPct > 0 ? 'an uphill' : 'a downhill'} lie` : 'off a side slope';
}
