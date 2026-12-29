/** What the player's own shots say about a club, in plain words. Pure. */
import type { Club } from '../bag/model.ts';
import type { SwingSize } from '../caddie/calibrate.ts';
import type { Units } from '../ui/units.ts';
import type { ClubRecord, Suggestion } from './learn.ts';

const SIZES: Record<SwingSize, string> = { full: '', threeQuarter: '¾ ', half: 'half ' };
/** "7-iron", "¾ pitching wedge". A name the player made up keeps its capitals. */
export function clubWords(name: string, size: SwingSize): string {
  const plain = /^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name;
  return SIZES[size] + plain;
}
/** What My bag says for this swing. */
export const inBag = (club: Club, size: SwingSize): Club['carry'] => (size === 'full' ? club.carry : club[size]);

/** In whole metres, as it goes in the bag. Otherwise a button could say 130 yards and the bag then 129. */
export const asPutIn = (s: Suggestion): Suggestion => ({ ...s, toM: Math.round(s.toM) });

/** "Your 7-iron is averaging 127, not 135." A number the app guessed isn't theirs to be wrong about. */
export function suggestionWords(club: Club, s: Suggestion, u: Units): string {
  const [to, from] = [u.show(s.toM), u.show(s.fromM)];
  const name = clubWords(club.name, s.size);
  return inBag(club, s.size)?.estimate ? `Your ${name} is averaging ${to}. The estimate was ${from}.` : `Your ${name} is averaging ${to}, not ${from}.`;
}
export const shotsWords = (n: number, unsureM: number, u: Units): string => `From ${n} good ${n === 1 ? 'shot' : 'shots'}. Give or take ${Math.max(1, u.show(unsureM))}\u00a0${u.short}.`;

/** "Of 31 shots, 8 went left, 6 straight and 17 right." Null when nobody knows where any was aimed. */
export function sidesWords({ tally: t }: ClubRecord): string | null {
  if (!t.sides) return null;
  const straight = t.sides - t.left - t.right;
  return t.green
    ? `Of ${t.sides + t.green} with a target, ${t.green} finished on the green, and of the others ${t.left} went left, ${straight} straight and ${t.right} right.`
    : `Of ${t.sides} with a target, ${t.left} finished left, ${straight} straight and ${t.right} right.`;
}
/** The same for short and long, for targets the club can just reach. */
export function lengthWords({ tally: t }: ClubRecord): string | null {
  if (t.reachable < 5) return null;
  return `Of ${t.reachable} at a target about that far off, ${t.short} came up short and ${t.long} went long.`;
}
/** Why there are fewer than they hit. */
export function leftOutWords({ leftOut, unknown }: Pick<ClubRecord, 'leftOut' | 'unknown'>): string {
  const other = leftOut - unknown;
  const parts = [
    other > 0 && `${other} ${other === 1 ? 'was' : 'were'} left out: caught badly, stopped by trees, hit at something near, or with too rough a position.`,
    unknown > 0 && `${unknown} more may have reached the green, but with no putts on the card nobody can tell, so this club can look shorter than it is.`,
  ];
  return parts.filter(Boolean).map((x) => ` ${x}`).join('');
}
