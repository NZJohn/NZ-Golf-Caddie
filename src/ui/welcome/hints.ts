/**
 * One thing worth knowing at the start of each of someone's first few holes, on the line under the board. Each comes up on one hole
 * only, ever, and only for someone who began with the first screen.
 */
import { useEffect } from 'react';
import { noteHint, useProgress, type Progress } from './progress.ts';

export type HintId = 'explain' | 'measure' | 'why' | 'change' | 'more';
const HINTS: [HintId, string][] = [
  ['explain', 'Not sure what something means? Tap ?, then tap it.'],
  ['measure', 'Tap any spot on the map to see how far it is.'],
  ['why', 'Why this club? Tap the line with the %.'],
  ['change', 'Wind not right? Change it with the button beside the club.'],
  ['more', 'Lost ball, penalty or a break? Tap the three dots.'],
];
/** What a place is called once its hint has been put away, so that no other takes over there. */
const done = (where: string): string => `${where} done`;

/** Which hint goes here, if any. Pure. */
export function hintFor(progress: Progress | null, where: string, not: HintId[] = []): HintId | null {
  if (!progress) return null;
  const at = Object.entries(progress.hints);
  if (at.some(([, w]) => w === done(where))) return null;
  const here = at.find(([, w]) => w === where)?.[0];
  return HINTS.find(([id]) => (here ? id === here : !(id in progress.hints)) && !not.includes(id))?.[0] ?? null;
}

/** `where` is the hole of the round, or null when it isn't the time for one. */
export function useHint(where: string | null, not?: HintId[]): { text: string; putAway: () => void } | null {
  const progress = useProgress();
  const id = where === null ? null : hintFor(progress, where, not);
  useEffect(() => {
    if (id && where) noteHint(id, where);
  }, [id, where]);
  return id && where ? { text: HINTS.find(([x]) => x === id)![1], putAway: () => noteHint(id, done(where)) } : null;
}
