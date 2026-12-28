import type { Units } from '../ui/units.ts';
import type { Answer, Conditions } from './calculator.ts';
import type { SwingSize } from './calibrate.ts';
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
