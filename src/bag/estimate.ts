import { naturalShot, type ClubKind } from '../flight/clubs.ts';
import { simulate } from '../flight/physics.ts';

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
}

/** Estimated from handicap until real shots replace it. No handicap is treated as 20. */
export function estimateSpread(kind: ClubKind, carry: number, handicap: number | null): Spread {
  const h = Math.max(-5, Math.min(54, handicap ?? 20));
  const wild = kind === 'driver' ? 1.15 : 1;
  return { depth: (carry * (3.2 + 0.16 * h)) / 100, side: (carry * wild * (3 + 0.17 * h)) / 100 };
}
