import type { Units } from '../ui/units.ts';
import type { Lie } from '../round/types.ts';
import type { Answer, Conditions, PlaysLike } from './calculator.ts';
import type { SwingSize } from './calibrate.ts';
import type { HazardsAhead } from './hazards.ts';
import { windWords } from './wind.ts';

export const SWING_WORDS: Record<SwingSize, string> = { full: 'Full swing', threeQuarter: '¾ swing', half: 'Half swing' };

/** Drift is where the wind takes the ball, so aim goes the other way. */
export function aimWords(drift: number, u: Units): string {
  if (u.show(Math.abs(drift)) < 1) return 'Aim straight at it';
  return `Aim ${u.say(Math.abs(drift))} ${drift > 0 ? 'left' : 'right'}`;
}

export function finishWords(past: number, u: Units): string {
  const n = u.show(Math.abs(past));
  return n < 1 ? 'right on it' : `${n} ${u.short} ${past > 0 ? 'past' : 'short'}`;
}

/** "Uphill 6 m and into the wind." Only mentions what changes the number. */
export function reasonWords(a: Answer, c: Conditions, u: Units): string {
  const parts: string[] = [];
  if (u.show(Math.abs(c.height)) >= 1) parts.push(`${c.height > 0 ? 'uphill' : 'downhill'} ${u.say(Math.abs(c.height))}`);
  if (c.windKmh >= 1) parts.push(windWords(c.windKmh, c.windFromDeg));
  const air = a.playsLike?.air ?? 0;
  if (air >= 1.5) parts.push('heavy, cold air');
  if (air <= -1.5) parts.push('warm or thin air');
  if (!parts.length) return 'Level, with no wind.';
  const last = parts.pop()!;
  const text = parts.length ? `${parts.join(', ')} and ${last}` : last;
  return `${text[0]!.toUpperCase()}${text.slice(1)}.`;
}

/** The parts of a plays-like distance as whole numbers that still add up to the whole-number total. */
export function wholeParts(distance: number, p: PlaysLike, u: Units): { lie: number; height: number; wind: number; air: number; total: number } {
  const [from, lie, height, wind, total] = [distance, distance + p.lie, distance + p.lie + p.elevation, p.total - p.air, p.total].map(u.show) as [number, number, number, number, number];
  return { lie: lie - from, height: height - lie, wind: wind - height, air: total - wind, total };
}
export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

const LIE_REASONS: Partial<Record<Lie, string>> = {
  lightRough: 'from light rough',
  heavyRough: 'from heavy rough',
  fairwayBunker: 'out of sand',
  greensideBunker: 'out of sand',
  bare: 'off bare ground',
  trees: 'under trees',
};
interface ShotWhy {
  climbM: number | null;
  windKmh: number;
  windFromDeg: number;
  lie: Lie;
}
/** "Uphill 6 m, into the wind and from heavy rough." Only what changes the number. */
export function shotReason(a: Pick<Answer, 'playsLike'>, s: ShotWhy, u: Units): string {
  const parts: string[] = [];
  const up = s.climbM ?? 0;
  if (u.show(Math.abs(up)) >= 1) parts.push(`${up > 0 ? 'uphill' : 'downhill'} ${u.say(Math.abs(up))}`);
  if (s.windKmh >= 1) parts.push(windWords(s.windKmh, s.windFromDeg));
  const lie = LIE_REASONS[s.lie];
  if (lie) parts.push(lie);
  const air = a.playsLike?.air ?? 0;
  if (Math.abs(air) >= 1.5) parts.push(air > 0 ? 'in heavy, cold air' : 'in warm or thin air');
  // Nothing is said about what isn't known: that has a line of its own.
  if (!parts.length) return s.climbM === null ? '' : 'Level.';
  const last = parts.pop()!;
  const text = parts.length ? `${parts.join(', ')} and ${last}` : last;
  return `${text[0]!.toUpperCase()}${text.slice(1)}.`;
}

const SIDE_WORDS = { left: 'left', right: 'right', across: 'across' } as const;
/** Each bunker and water ahead as a label and a distance, and what can't be said. Never "no bunkers": the map may have missed some. */
export function hazardWords(a: HazardsAhead, u: Units): { rows: [label: string, distance: string][]; none: string | null } {
  const rows = a.list.map((h): [string, string] => {
    const [from, to] = [u.show(h.reachM), u.show(h.carryM)];
    const what = h.kind === 'water' ? 'Water' : h.count > 1 ? `${h.count} bunkers` : 'Bunker';
    return [`${what} ${SIDE_WORDS[h.side]}`, to - from < 2 ? `${to} ${u.short}` : `${from} to ${to} ${u.short}`];
  });
  const has = (kind: 'bunker' | 'water') => a.list.some((h) => h.kind === kind);
  if (!a.bunkersMapped && !a.waterMapped) return { rows, none: 'Bunkers and water aren’t mapped here.' };
  const none = [
    a.bunkersMapped ? !has('bunker') && 'No bunkers on the map near this line.' : 'Bunkers aren’t mapped here.',
    a.waterMapped ? !has('water') && 'No water on the map near this line.' : 'Water isn’t mapped here.',
  ].filter(Boolean);
  return { rows, none: none.join(' ') || null };
}
