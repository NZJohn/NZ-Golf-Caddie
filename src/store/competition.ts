/** Whether a competition round is under way, which locks the caddie everywhere in the app until it ends. */
import { liveQuery } from 'dexie';
import { useSyncExternalStore } from 'react';
import { unfinished } from './db.ts';

/** Asks the phone. Any unfinished one counts, however many rounds have been started since. */
export const competitionUnderWay = async (): Promise<boolean> => (await unfinished()).some((r) => r.competition);

/** Null until the phone has answered, and until then the app is locked, so nothing shows for a moment that shouldn't. */
let locked: boolean | null = null;
let asking = false;
const listeners = new Set<() => void>();
function set(now: boolean): void {
  if (now === locked) return;
  locked = now;
  for (const f of listeners) f();
}
function ask(): void {
  asking = true;
  liveQuery(competitionUnderWay).subscribe({
    next: set,
    // The rounds can't be read. Nothing else can then either, and that shows by itself.
    error: () => void (asking = false),
  });
}
const subscribe = (f: () => void) => {
  if (!asking) ask();
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** True while a competition round is under way: show distances, and nothing about heights, clubs, lines or lies. */
export const useCompetition = (): boolean => useSyncExternalStore(subscribe, () => locked ?? true);
/** False for the first moment after opening, when `useCompetition` says true to be safe. */
export const useCompetitionKnown = (): boolean => useSyncExternalStore(subscribe, () => locked !== null);

/** The same for code outside a screen. It doesn't read the rounds, or everything that asks would be worked out again at every shot. */
export const isLocked = async (): Promise<boolean> => locked ?? competitionUnderWay();
/** After a round starts or ends, so that the next screen is right from the start. */
export async function lockAgain(): Promise<void> {
  if (locked !== null) set(await competitionUnderWay());
}
