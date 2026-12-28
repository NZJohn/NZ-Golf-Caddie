/** Whether a competition round is under way, which locks the caddie everywhere in the app until it ends. */
import { liveQuery } from 'dexie';
import { useSyncExternalStore } from 'react';
import { db } from './db.ts';

/** Asks the phone. Any unfinished one counts, however many rounds have been started since. */
export const competitionUnderWay = async (): Promise<boolean> => (await db.rounds.filter((r) => r.competition && r.finishedAt === null).count()) > 0;

/** Locked until the phone has answered, so nothing shows for a moment that shouldn't. */
let locked = true;
let known = false;
let asking = false;
const listeners = new Set<() => void>();
function ask(): void {
  asking = true;
  liveQuery(competitionUnderWay).subscribe({
    next: (now) => {
      locked = now;
      known = true;
      for (const f of listeners) f();
    },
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
export const useCompetition = (): boolean => useSyncExternalStore(subscribe, () => locked);
/** False for the first moment after opening, when `useCompetition` says true to be safe. */
export const useCompetitionKnown = (): boolean => useSyncExternalStore(subscribe, () => known);
