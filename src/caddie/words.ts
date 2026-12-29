import type { Units } from '../ui/units.ts';
import type { Lie } from '../round/types.ts';
import type { Answer, Conditions, PlaysLike } from './calculator.ts';
import type { SwingSize } from './calibrate.ts';
import type { CaddieAnswer, Chances, Strategy } from './caddie.ts';
import type { HazardsAhead } from './hazards.ts';
import type { Scene, Surface } from './scene.ts';
import type { ShotSetup } from './shot.ts';
import { windWords } from './wind.ts';

export const SWING_WORDS: Record<SwingSize, string> = { full: 'Full swing', threeQuarter: '¾ swing', half: 'Half swing' };

/** With fewer of the player's own shots than this, a scatter is still mostly the guess from the handicap. */
export const OWN_SCATTER = 10;
export const scatterNote = (shots = 0): string =>
  `Roughly two shots in three finish inside the scatter. It comes from ${shots >= OWN_SCATTER ? `${shots} of your shots` : shots ? `your handicap and ${shots} of your shots` : 'your handicap for now'}.`;

/** Drift is where the wind takes the ball, so aim goes the other way. */
export function aimWords(drift: number, u: Units): string {
  if (u.show(Math.abs(drift)) < 1) return 'Aim straight at it';
  return `Aim ${u.say(Math.abs(drift))} ${drift > 0 ? 'left' : 'right'}`;
}

export function finishWords(past: number, u: Units): string {
  const n = u.show(Math.abs(past));
  return n < 1 ? 'right on it' : `${n}\u00a0${u.short} ${past > 0 ? 'past' : 'short'}`;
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
  /** "off a side slope", where the smart caddie has counted it. */
  slope?: string | null;
}
/** "Uphill 6 m, into the wind and from heavy rough." Only what changes the number. */
export function shotReason(a: Pick<Answer, 'playsLike'>, s: ShotWhy, u: Units): string {
  const parts: string[] = [];
  const up = s.climbM ?? 0;
  if (u.show(Math.abs(up)) >= 1) parts.push(`${up > 0 ? 'uphill' : 'downhill'} ${u.say(Math.abs(up))}`);
  if (s.windKmh >= 1) parts.push(windWords(s.windKmh, s.windFromDeg));
  const lie = LIE_REASONS[s.lie];
  if (lie) parts.push(lie);
  if (s.slope) parts.push(s.slope);
  const { air, elevation, wind, lie: ball } = a.playsLike ?? { air: 0, elevation: 0, wind: 0, lie: 0 };
  // It is much the same all day, and in the working as well. So it is only worth a word when nothing else counts for more, or
  // when it turns the rest round: "Uphill 5 m" can't be all there is to say about a shot that plays shorter.
  const rest = elevation + wind + ball;
  const turns = rest !== 0 && rest * (rest + air) <= 0;
  if (Math.abs(air) >= 1.5 && (turns || (Math.abs(air) >= Math.max(...[elevation, wind, ball].map(Math.abs)) && !(s.slope && parts.length > 2)))) parts.push(air > 0 ? 'in heavy, cold air' : 'in warm or thin air');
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
    return [`${what} ${SIDE_WORDS[h.side]}`, to - from < 2 ? `${to}\u00a0${u.short}` : `${from} to ${to}\u00a0${u.short}`];
  });
  const has = (kind: 'bunker' | 'water') => a.list.some((h) => h.kind === kind);
  if (!a.bunkersMapped && !a.waterMapped) return { rows, none: 'Bunkers and water aren’t mapped here.' };
  const none = [
    a.bunkersMapped ? !has('bunker') && 'No bunkers on the map near this line.' : 'Bunkers aren’t mapped here.',
    a.waterMapped ? !has('water') && 'No water on the map near this line.' : 'Water isn’t mapped here.',
  ].filter(Boolean);
  return { rows, none: none.join(' ') || null };
}

/** To the nearest 5, because it is only an estimate, and never none or all of them. */
export const shareWords = (part: number): string => (part < 0.03 ? 'under 5%' : part > 0.97 ? 'over 95%' : `about ${Math.min(95, Math.max(5, Math.round(part * 20) * 5))}%`);
const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
const small = (s: string): string => s[0]!.toLowerCase() + s.slice(1);

/** "About 60% hit the green." Null when the map can't say. `toFlag` is whether the green is what they are playing at. */
export function chanceWords(c: Chances, known: Scene['known'], toFlag: boolean): string | null {
  if (toFlag || c.green >= 0.2) return known.greenOutline ? `${capital(shareWords(c.green))} hit the green` : null;
  return known.fairways ? `${capital(shareWords(c.fairway + c.green))} hit the fairway` : null;
}
/** "Not mapped here: water and trees." One line for what the caddie can't see, because any of it could change the club. */
export function unmappedWords(known: Scene['known']): string | null {
  const out = [!known.greenOutline && 'edge of the green', !known.fairways && 'fairway', !known.bunkers && 'bunkers', !known.water && 'water', known.trees === 'none' && 'trees'].filter((x) => x !== false);
  const last = out.pop();
  return last ? `Not mapped here: ${out.length ? `${out.join(', ')} and ${last}` : last}` : null;
}
/** Further out than this, the position is a good part of what isn't sure. The caddie counts it from about here as well. */
const ROUGH_GPS_M = 12;
/** "Low confidence in the club, rough GPS." It is about the choice, and not how likely the shot is to come off. */
export const confidenceWords = (c: CaddieAnswer['confidence'], { laserM, accuracyM }: Pick<ShotSetup, 'laserM' | 'accuracyM'>): string =>
  `${{ high: 'High', medium: 'Medium', low: 'Low' }[c]} confidence in the club${laserM === null && (accuracyM ?? 0) > ROUGH_GPS_M ? ', rough GPS' : ''}`;

/** What the clubs either side would do: "9 m short, front bunker in play". */
export const besideWords = (past: number, risk: string | null, u: Units): string => [finishWords(past, u), risk && small(risk.replace(/\.$/, ''))].filter(Boolean).join(', ');

const SURFACE_WORDS: Record<Surface, string> = {
  green: 'On the green', fairway: 'Fairway', tee: 'Tee', rough: 'Rough', bunker: 'Bunker', water: 'Water', trees: 'Trees', out: 'Out of bounds', path: 'Path', building: 'Building',
};
/** Where the shots finish, the likeliest first, leaving out what hardly ever happens. Only what the map knows about. */
export function whereWords(c: Chances, known: Scene['known']): [label: string, share: string, part: number][] {
  return (Object.entries(c) as [Surface, number][])
    .filter(([s, part]) => part >= 0.01 && !(s === 'green' && !known.greenOutline))
    .sort((a, b) => b[1] - a[1])
    // With no fairway on the map there is no telling it from rough.
    .map(([s, part]) => [s === 'rough' && !known.fairways ? 'Fairway or rough' : SURFACE_WORDS[s], capital(shareWords(part)), part]);
}

export const STRATEGY_WORDS: Record<Strategy, { name: string; what: string }> = {
  safe: { name: 'Safe', what: 'Keeps away from water, sand and trees, even if the next shot is longer.' },
  normal: { name: 'Normal', what: 'Takes the fewest strokes in the long run, good shots and bad ones together.' },
  aggressive: { name: 'Aggressive', what: 'Goes for the flag, and puts up with more trouble when it misses.' },
};
