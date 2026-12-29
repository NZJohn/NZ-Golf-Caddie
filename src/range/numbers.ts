/** What a range session says about each club, and what that would mean for the bag. Pure. */
import { airDensity, pressureAt, simulate, type Air } from '../flight/physics.ts';
import { partSwing, speedForCarry, swingFor } from '../flight/clubs.ts';
import { measuredAir } from '../bag/estimate.ts';
import { usesPartSwings, type Bag, type Club } from '../bag/model.ts';
import { tuneClub, type SwingSize } from '../caddie/calibrate.ts';
import { sideOf } from './session.ts';
import type { RangeSession, RangeShot } from './types.ts';

/** Good balls before there is a middle one worth giving, and before there is enough to say how they scatter or to change the bag. */
export const FOR_MIDDLE = 5;
export const FOR_BAG = 8;

export interface ClubNumbers {
  clubId: string;
  clubName: string;
  size: SwingSize;
  /** In the order they were hit, mishits as well. */
  balls: RangeShot[];
  good: number;
  mishits: number;
  /** As typed, from the good ones. */
  shortestM: number | null;
  longestM: number | null;
  /** Null until there are enough. */
  middleM: number | null;
  /** About two in three land within this of the middle, short or long. */
  scatterM: number | null;
  /** How far out the middle could still be, about nineteen times in twenty. */
  unsureM: number | null;
  sides: { left: number; straight: number; right: number };
}

const middle = (sorted: number[]): number => (sorted[(sorted.length - 1) >> 1]! + sorted[sorted.length >> 1]!) / 2;
/** Read between the two nearest. */
function part(sorted: number[], share: number): number {
  const at = share * (sorted.length - 1);
  const [a, b] = [sorted[Math.floor(at)]!, sorted[Math.ceil(at)]!];
  return a + (b - a) * (at % 1);
}
/** What two in three of a handful fall within is less than it would be for hundreds, so it is widened to match. Worked out by trying it: see the tests. */
const widen = (n: number): number => 1 + 1.4 / n;

export function numbersFor(balls: RangeShot[]): ClubNumbers {
  const last = balls.at(-1)!;
  const good = balls.filter((b) => !b.mishit);
  const far = good.map((b) => b.carryM).sort((a, b) => a - b);
  const middleM = far.length >= FOR_MIDDLE ? middle(far) : null;
  const off = middleM === null ? [] : far.map((m) => Math.abs(m - middleM)).sort((a, b) => a - b);
  // Never less than what rounding to whole numbers hides.
  const scatterM = far.length >= FOR_BAG ? Math.max(0.5, part(off, 0.683) * widen(far.length)) : null;
  const count = (side: 'left' | 'straight' | 'right') => good.filter((b) => sideOf(b) === side).length;
  return {
    clubId: last.clubId, clubName: last.clubName, size: last.size, balls, good: good.length, mishits: balls.length - good.length,
    shortestM: far[0] ?? null, longestM: far.at(-1) ?? null, middleM, scatterM,
    // Eight balls all typed in as 110 still aren't known to the metre.
    unsureM: scatterM === null ? null : Math.max(1, (2 * 1.25 * scatterM) / Math.sqrt(far.length)),
    sides: { left: count('left'), straight: count('straight'), right: count('right') },
  };
}
export const sameSwing = (a: { clubId: string; size: SwingSize }, b: { clubId: string; size: SwingSize }): boolean => a.clubId === b.clubId && a.size === b.size;

/** Longest first. Those with too few balls for a middle go by their longest good one. */
export function numbersOf(shots: RangeShot[]): ClubNumbers[] {
  const groups = new Map<string, RangeShot[]>();
  for (const s of shots) {
    const key = `${s.clubId} ${s.size}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const far = (n: ClubNumbers) => n.middleM ?? n.longestM ?? 0;
  return [...groups.values()].map(numbersFor).sort((a, b) => far(b) - far(a));
}

/**
 * The same swing with the player's own ball, on a still day in the air the bag was measured in. That is what My bag holds.
 * Null when no speed fits, which means a wind that can't be right.
 */
export function onCourse(carryM: number, s: Pick<RangeSession, 'ballShare' | 'tempC' | 'altitudeM' | 'wind'>, club: Club, bag: Bag, size: SwingSize = 'full'): number | null {
  const real = carryM / (1 - s.ballShare);
  if (club.kind === 'putter' || (s.tempC === null && s.altitudeM === null && !s.wind)) return real;
  const there: Air = {
    density: airDensity(s.tempC ?? bag.measuredTempC, pressureAt(s.altitudeM ?? bag.measuredAltitudeM)),
    windAlong: (s.wind?.helpKmh ?? 0) / 3.6,
    windAcross: (s.wind?.acrossKmh ?? 0) / 3.6,
  };
  const full = tuneClub(club, bag)[0];
  const swing = size === 'full' || !full ? swingFor(club.kind, club.loft, club.trajectory, club.monitor ?? {}) : partSwing(full.launch);
  const speed = speedForCarry(swing, real, there);
  return speed === null ? null : (simulate(swing(speed), measuredAir(bag)).landing?.carry ?? null);
}

/** What a club's balls mean for the bag. `sure` is false when the bag's own number is only an estimate. */
export interface Offer {
  numbers: ClubNumbers;
  /** Null when it has gone from the bag. */
  club: Club | null;
  bag: { metres: number; sure: boolean } | null;
  /** With the player's own ball. Null with too few balls. */
  toM: number | null;
  unsureM: number | null;
  /**
   * `use`: worth putting in the bag. `same`: the bag already says so, or these balls can't tell the difference.
   * `more`: too few balls. `gone`: nothing to put it in. `odd`: the wind given can't be right.
   */
  say: 'use' | 'same' | 'more' | 'gone' | 'odd';
}

/** A change smaller than this isn't worth making. */
const SMALL_M = 4;
const SMALL_SHARE = 0.03;

export function offerFor(n: ClubNumbers, s: RangeSession, clubs: Club[], bag: Bag | null): Offer {
  const found = clubs.find((c) => c.id === n.clubId) ?? null;
  const club = found && found.kind !== 'putter' && (n.size === 'full' || usesPartSwings(found)) ? found : null;
  const nothing = { numbers: n, club, bag: null, toM: null, unsureM: null };
  if (!club || !bag) return { ...nothing, say: 'gone' };
  const has = n.size === 'full' ? club.carry : club[n.size];
  const now = has && has.metres > 0 ? { metres: has.metres, sure: !has.estimate } : null;
  if (n.middleM === null || n.unsureM === null) return { ...nothing, bag: now, say: 'more' };
  const to = onCourse(n.middleM, s, club, bag, n.size);
  if (to === null) return { ...nothing, bag: now, say: 'odd' };
  const toM = Math.round(to);
  const unsureM = (n.unsureM * to) / n.middleM;
  const near = !!now?.sure && Math.abs(toM - now.metres) <= Math.max(SMALL_M, SMALL_SHARE * now.metres, unsureM);
  return { numbers: n, club, bag: now, toM, unsureM, say: near ? 'same' : 'use' };
}

/** The club with this as its own number. What a player types counts as confirmed, and so does this once they say yes. */
export function withDistance(club: Club, size: SwingSize, metres: number): Club {
  const sure = { metres, estimate: false };
  if (size !== 'full') return { ...club, [size]: sure };
  // A ball speed would set the carry straight back again.
  const monitor = club.monitor?.ballSpeedMph ? { ...club.monitor, ballSpeedMph: null } : club.monitor;
  const total = club.total === null || !club.carry ? club.total : Math.max(metres, club.total + metres - club.carry.metres);
  return { ...club, carry: sure, total, monitor };
}
