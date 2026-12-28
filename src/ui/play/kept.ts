import { useCallback, useState } from 'react';
import type { SwingSize } from '../../caddie/calibrate.ts';
import type { LngLat } from '../../geo/geo.ts';
import type { Lie, Shot } from '../../round/types.ts';

/** What the player has set for the shot they are about to hit. It isn't part of the round until they mark it. */
export interface Next {
  target: LngLat | null;
  /** Put on the map by hand, and used instead of the GPS. */
  ball: LngLat | null;
  /** Where the GPS had them then, so that walking off lets go of it. */
  ballGps: LngLat | null;
  lie: Lie | null;
  club: { id: string; size: SwingSize } | null;
  provisional: boolean;
  laserM: number | null;
  /** Where it was typed, so that walking off lets go of it too. */
  laserAt: LngLat | null;
  /** Where the ball was when any of it was last set. */
  setAt: LngLat | null;
}
export const NOTHING: Next = { target: null, ball: null, ballGps: null, lie: null, club: null, provisional: false, laserM: null, laserAt: null, setAt: null };

export interface Kept {
  /** Which shot `next` is for: the hole and how many have been hit there. */
  shot: string;
  next: Next;
  /** GPS has worked in this round, so it can be turned on again after a reload without asking for a tap. */
  gps: boolean;
  /** When the search for a ball began. */
  searching: number | null;
  /** Holes where the player closed the score without filling it in, with what brought it up. Leaving the green can bring it up once, and getting to the next tee once more. */
  later: string[];
  /** When they last said that they are still on the hole that is showing. */
  stay: number | null;
  /** A shot that isn't saved until they say which hole it is on: the one it says, or `hole`. `seen` is whether the GPS thinks so. */
  asking: { hole: string; seen: boolean; shot: Shot } | null;
}
const EMPTY: Kept = { shot: '', next: NOTHING, gps: false, searching: null, later: [], stay: null, asking: null };
const KEY = 'golf-caddie-round-';

const read = (id: string): Kept => {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY + id) ?? '{}') as Partial<Kept>) };
  } catch {
    return EMPTY;
  }
};
export const forget = (id: string): void => {
  try {
    localStorage.removeItem(KEY + id);
  } catch {
    // Storage is blocked, so nothing was kept.
  }
};

/** Things on the round screen that a reload mustn't lose, but that aren't part of the round. */
export function useKept(id: string): [Kept, (change: (was: Kept) => Partial<Kept>) => void] {
  const [kept, setKept] = useState(() => read(id));
  const change = useCallback(
    (f: (was: Kept) => Partial<Kept>) =>
      setKept((was) => {
        const now = { ...was, ...f(was) };
        try {
          localStorage.setItem(KEY + id, JSON.stringify(now));
        } catch {
          // A full phone. It still works until the app is closed.
        }
        return now;
      }),
    [id],
  );
  return [kept, change];
}
