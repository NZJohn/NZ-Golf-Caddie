/** What a round took out of the battery, from the levels it kept on the way. Pure. Nothing is worked out that wasn't measured. */
import type { BatteryLevel } from './types.ts';

export interface BatteryUse {
  /** Percentage points. */
  used: number;
  ms: number;
  /** Spent on a power bank or in the cart's charger, and left out of both. */
  chargedMs: number;
  /** The player typed at least one of the levels. */
  typed: boolean;
}
/** Null without two levels, or when it was on charge all the way between them. */
export function batteryUse(levels: BatteryLevel[] = []): BatteryUse | null {
  const all = [...levels].sort((a, b) => a.at - b.at);
  const sum: BatteryUse = { used: 0, ms: 0, chargedMs: 0, typed: all.some((l) => l.by === 'player') };
  all.slice(1).forEach((b, i) => {
    const a = all[i]!;
    // Fuller than before, so it was on charge for some of it, and nobody can say what it used meanwhile.
    if (a.charging || b.percent > a.percent) sum.chargedMs += b.at - a.at;
    else [sum.used, sum.ms] = [sum.used + a.percent - b.percent, sum.ms + b.at - a.at];
  });
  return sum.ms > 0 ? sum : null;
}
