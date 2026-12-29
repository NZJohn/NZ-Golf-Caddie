/** The words for where shots are lost, and for the caddie's club against the player's own. Pure. */
import { FEWEST_HOLES, type CaddieCheck, type PartLoss, type WhereLost } from './lost.ts';
import { sayPlayer, sayShots } from './practise.ts';
import type { Part } from './types.ts';

export const PART_NAMES: Record<Part, string> = { driving: 'Off the tee', approach: 'Shots to the green', short: 'Round the green', putting: 'Putting' };
/** What counts as each, in a few words. */
export const PART_WHAT: Record<Part, string> = { driving: 'Tee shots on par 4s and 5s', approach: 'From further out, and par 3 tee shots', short: 'Chips, pitches and sand', putting: 'From your first putt on' };
const WHERE: Record<Part, string> = { driving: 'off the tee', approach: 'on the way to the green', short: 'round the green', putting: 'with the putter' };
/** At the start of a sentence, with its verb. */
const COSTS: Record<Part, string> = { driving: 'Your tee shots cost', approach: 'Your shots to the green cost', short: 'Your shots round the green cost', putting: 'Your putting costs' };
const MAY_COST: Record<Part, string> = { driving: 'Your tee shots', approach: 'Your shots to the green', short: 'Your shots round the green', putting: 'Your putting' };

const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
/** What makes a hole count, wherever that has to be said. */
export const COUNTS = 'A hole counts when every shot to the green is marked, and your first putt.';

export interface Said {
  title: string;
  text: string;
}
/** The one thing worth saying first. */
export function sayWhereLost(w: WhereLost): Said {
  const them = sayPlayer(w.target);
  if (w.holesNeeded > 0) return { title: `${w.holesUsed ? `${w.holesUsed} of ${FEWEST_HOLES} holes` : 'No holes to go by'} so far`, text: `It takes ${FEWEST_HOLES} holes before luck stops telling the story. ${COUNTS}` };
  if (w.unlike) return { title: 'Not enough of your holes count', text: `The ${w.holesUsed} that do went about ${sayShots(w.unlike)} a round ${w.unlike > 0 ? 'better' : 'worse'} than your usual, so they can’t say where your shots go. ${COUNTS}` };
  const of = (part: Part): PartLoss => w.parts.find((p) => p.part === part)!;
  const [first] = w.worst;
  if (!first) {
    const biggest = [...w.parts].sort((a, b) => b.lost - a.lost)[0]!;
    if (half(biggest.lost) <= 0) return { title: 'No part stands out', text: `Nothing costs you more than it costs ${them}.` };
    return { title: 'No part stands out', text: `${COSTS[biggest.part]} about ${sayShots(biggest.lost)} a round more than ${them}’s, the most of the four. That could still be luck, or our figures being out.` };
  }
  if (w.worst.length > 2) return { title: 'You lose shots in most parts', text: `${capital(list(w.worst.map((p) => WHERE[p])))}, it takes you clearly more shots than ${them}. No one of them is clearly the worst.` };
  if (w.worst.length === 2) return { title: `You lose shots ${list(w.worst.map((p) => WHERE[p]))}`, text: `${sayBoth(w.worst.map((p) => of(p).lost))} a round more than ${them}. ${WHY_BOTH[w.worst.join()] ?? 'That’s too close to say which is worse.'}` };
  const about = `About ${sayShots(of(first).lost)} a round more than ${them}.`;
  if (w.most) return { title: `You lose most shots ${WHERE[first]}`, text: about };
  const rival = w.parts.filter((p) => p.part !== first && p.lost > of(first).lost * 0.6).sort((a, b) => b.lost - a.lost)[0];
  return { title: `You lose shots ${WHERE[first]}`, text: `${about}${rival ? ` ${MAY_COST[rival.part]} may cost you as much, but that isn’t certain.` : ''}` };
}
const WHY_BOTH: Record<string, string> = {
  'driving,approach': 'A poor tee shot makes the next one harder, so start with the tee.',
  'short,putting': 'A poor chip leaves a longer putt, so work on both.',
};
const half = (n: number): number => Math.round(n * 2) / 2 || 0;
/** "About 2 shots and 1.5 shots", or "Each costs you about 2 shots" */
const sayBoth = (n: number[]): string => (n.every((v) => half(v) === half(n[0]!)) ? `Each costs you about ${sayShots(n[0]!)}` : `About ${list(n.map(sayShots))}`);

/** "1.5 more", "half a shot fewer", "Level" */
export function sayLoss(lost: number): string {
  const n = half(lost);
  return n === 0 ? 'Level' : `${Math.abs(n) === 0.5 ? 'Half a shot' : Math.abs(n)} ${n > 0 ? 'more' : 'fewer'}`;
}
export const sayLuck = (luck: number): string => `Give or take ${sayShots(Math.max(0.5, luck))}`;
/** Lately, against their own rounds before that. */
export function sayAgainstSelf({ againstSelf, changed }: PartLoss): string {
  if (againstSelf === null || !changed) return 'No clear change';
  return `${half(againstSelf) === 0.5 || half(againstSelf) === -0.5 ? 'Half a shot' : Math.abs(half(againstSelf))} ${changed}`;
}
/** How to get more holes to count. Null when nearly all of them do. */
export function sayMoreHoles(w: WhereLost): string | null {
  const out = w.holesPlayed - w.holesUsed;
  if (out <= w.holesPlayed / 20) return null;
  if (w.noPutt > 0) return `${plural(w.noPutt, 'more hole')} would count if you had marked your first putt as well.`;
  return `The other ${plural(out, 'hole')} had a shot that nobody marked, or no place for the ball or the green.`;
}

/** The caddie's club or theirs. It never says more than the shots do, and never crows. */
export function sayCaddieCheck(c: CaddieCheck | null): Said {
  if (!c) return { title: 'No shots to go by yet', text: `This compares the shots where you hit the caddie’s club with the ones where you chose another. ${COUNTS}` };
  if (c.says === 'few') {
    const fewer = c.followed < c.own ? 'with the caddie’s club' : 'with a club you chose yourself';
    return { title: 'Too few shots to tell', text: c.needed ? `It takes ${plural(c.needed, 'more shot')} ${fewer} before the two can be compared. There’s no need to go looking for them.` : 'The two haven’t been used for the same kinds of shot yet.' };
  }
  const by = `about ${sayInTen(c.saves!)}`;
  if (c.says === 'close') return { title: 'Nothing much between them', text: `Over ${c.parts.reduce((n, p) => n + p.followed.shots + p.own.shots, 0)} shots, your own choices have done about as well as the caddie’s. Any difference could be luck.` };
  if (c.says === 'caddie') return { title: 'The caddie’s club has done a bit better', text: `By ${by}, going by where the ball finished. It could still be that the shots you played your own way were the harder ones.` };
  return { title: 'Your own choice has done better', text: `By ${by}, going by where the ball finished. Trust it. If the caddie’s club keeps coming up wrong, check your distances in My bag.` };
}
/** Strokes a shot, in words anyone can picture: "1 shot in every 10". */
function sayInTen(saves: number): string {
  const every = Math.max(2, Math.round(1 / Math.abs(saves)));
  return `1 shot in every ${every > 10 ? Math.round(every / 5) * 5 : every}`;
}
