import { naturalShot, swingFor, type ClubKind } from '../flight/clubs.ts';
import { airDensity, pressureAt, simulate, STILL_AIR, type Air } from '../flight/physics.ts';
import { usesPartSwings, type Bag, type Club } from './model.ts';

/** Still air on the day the distances were measured. */
export const measuredAir = (bag: Pick<Bag, 'measuredTempC' | 'measuredAltitudeM'>): Air => ({
  density: airDensity(bag.measuredTempC, pressureAt(bag.measuredAltitudeM)),
  windAlong: 0,
  windAcross: 0,
});

/** A typed ball speed is a measurement of the shot itself, so it sets the carry. Null without one. */
export function carryFromSpeed(c: Club, air: Air): Club['carry'] {
  if (c.kind === 'putter' || !c.monitor?.ballSpeedMph) return null;
  const landing = simulate(swingFor(c.kind, c.loft, c.trajectory, c.monitor)(c.monitor.ballSpeedMph), air).landing;
  return landing && { metres: Math.round(landing.carry * 10) / 10, estimate: false };
}

/** Share of a full carry. Estimates, used until the player enters their own. */
export const THREE_QUARTER = 0.86;
export const HALF = 0.68;

const refs = new Map<string, { lpga: number; pga: number }>();
function reference(kind: ClubKind, loft: number): { lpga: number; pga: number } {
  const key = `${kind}:${loft}`;
  let r = refs.get(key);
  if (!r) {
    const n = naturalShot(kind, loft);
    r = { lpga: simulate(n.lpga).landing!.carry, pga: simulate(n.pga).landing!.carry };
    refs.set(key, r);
  }
  return r;
}

export interface KnownClub {
  kind: ClubKind;
  loft: number;
  carry: number;
}

/**
 * Fill in a bag from the clubs a player knows. Each known carry is turned into a level: below
 * the LPGA average as a share of it, above it as progress towards the PGA Tour average. The
 * level is then read off between known clubs by loft and held beyond the longest and shortest.
 */
export function estimateCarry(kind: ClubKind, loft: number, known: KnownClub[]): number | null {
  if (!known.length) return null;
  const levels = known
    .map((k) => {
      const r = reference(k.kind, k.loft);
      return { loft: k.loft, level: k.carry < r.lpga ? k.carry / r.lpga - 1 : (k.carry - r.lpga) / (r.pga - r.lpga) };
    })
    .sort((a, b) => a.loft - b.loft);
  let level = levels[0]!.level;
  for (let i = 0; i < levels.length; i++) {
    const a = levels[i]!;
    const b = levels[i + 1];
    if (loft < a.loft) break;
    level = a.level;
    if (b && loft < b.loft) {
      level = a.level + ((b.level - a.level) * (loft - a.loft)) / (b.loft - a.loft);
      break;
    }
  }
  const r = reference(kind, loft);
  return Math.round(level < 0 ? r.lpga * (1 + level) : r.lpga + level * (r.pga - r.lpga));
}

export interface Spread {
  /** Typical miss long or short, metres. About two shots in three finish inside it. */
  depth: number;
  /** The same, left or right. */
  side: number;
  /** How many of the player's own shots are in it. Missing when it is only a guess from the handicap. */
  shots?: number;
}

/**
 * Estimated from handicap until real shots replace it. No handicap is treated as 20. It is meant for shots on a course, so that
 * an 18 handicapper hits an ordinary green from 150 m about one time in three.
 */
export function estimateSpread(kind: ClubKind, carry: number, handicap: number | null): Spread {
  const h = Math.max(-5, Math.min(54, handicap ?? 20));
  const wild = kind === 'driver' ? 1.15 : 1;
  return { depth: (carry * (3.8 + 0.21 * h)) / 100, side: (carry * wild * (3.8 + 0.24 * h)) / 100 };
}

/**
 * Recalculate every distance still marked as an estimate from the ones the player has
 * confirmed. Confirmed numbers are never touched. With nothing confirmed, nothing changes.
 */
export function refreshEstimates(list: Club[], air: Air = STILL_AIR): Club[] {
  const clubs = list.map((c) => {
    const carry = carryFromSpeed(c, air);
    return carry && (carry.metres !== c.carry?.metres || c.carry.estimate) ? { ...c, carry } : c;
  });
  const known: KnownClub[] = clubs.flatMap((c) =>
    c.kind !== 'putter' && c.carry && !c.carry.estimate ? [{ kind: c.kind, loft: c.loft, carry: c.carry.metres }] : [],
  );
  return clubs.map((c) => {
    if (c.kind === 'putter') return c;
    let carry = c.carry;
    if (!carry || carry.estimate) {
      const metres = estimateCarry(c.kind, c.loft, known);
      if (metres !== null) carry = { metres, estimate: true };
    }
    const part = (d: Club['half'], share: number): Club['half'] =>
      d?.estimate && carry ? { metres: Math.round(carry.metres * share), estimate: true } : d;
    const next = { ...c, carry, threeQuarter: part(c.threeQuarter, THREE_QUARTER), half: part(c.half, HALF) };
    return JSON.stringify(next) === JSON.stringify(c) ? c : next;
  });
}

/** Part swings a new club starts with: wedges have both, everything else none until asked for. */
export function startingPartSwings(c: Club): Club {
  if (c.kind !== 'wedge' || !usesPartSwings(c)) return c;
  const start = { metres: 0, estimate: true };
  return { ...c, threeQuarter: start, half: start };
}
