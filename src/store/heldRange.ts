/** What was just tapped at the range, kept in the browser's small store until the database has it. The same idea as `held.ts` has for rounds. */
import { useSyncExternalStore } from 'react';
import { applyTap, type RangeTap } from '../range/session.ts';
import type { RangeSession } from '../range/types.ts';

/** One entry for each tap, so two tabs never overwrite each other's. */
const KEY = 'golf-caddie-range-tap-';

/** False when there is no room here either. */
export function holdRange(t: RangeTap): boolean {
  try {
    localStorage.setItem(KEY + t.id, JSON.stringify(t));
    return true;
  } catch {
    return false;
  }
}
/** Oldest first. */
export function heldRange(sessionId?: string): RangeTap[] {
  const taps: RangeTap[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(KEY)) continue;
      try {
        const t = JSON.parse(localStorage.getItem(key)!) as RangeTap;
        if (!sessionId || t.sessionId === sessionId) taps.push(t);
      } catch {
        // Cut short as the phone died. There is nothing in it to save.
      }
    }
  } catch {
    // Storage is blocked.
  }
  return taps.sort((a, b) => a.at - b.at || a.seq - b.seq);
}
/** A session with everything that is still on its way to the database. */
export const withHeld = (s: RangeSession): RangeSession => heldRange(s.id).reduce(applyTap, s);

// ---- The ones the database wouldn't take ----

const stuck = new Set<string>();
const listeners = new Set<() => void>();
let changes = 0;
function tell(): void {
  changes++;
  for (const f of listeners) f();
}
/** These stay here until there is room. */
export function rangeStuck(ids: string[]): void {
  for (const id of ids) stuck.add(id);
  if (ids.length) tell();
}
export function letGoRange(ids: string[]): void {
  try {
    for (const id of ids) localStorage.removeItem(KEY + id);
  } catch {
    // Storage is blocked, so there was nothing here.
  }
  // Every one of them, so not `some`, which stops at the first.
  if (ids.filter((id) => stuck.delete(id)).length) tell();
}
/** Another tab may have put some of them away since. */
export function tidyRange(): void {
  const here = new Set(heldRange().map((t) => t.id));
  letGoRange([...stuck].filter((id) => !here.has(id)));
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** How many are waiting for room. They are safe, but the phone needs space. */
export const useRangeWaiting = (): number => useSyncExternalStore(subscribe, () => stuck.size);
/** Changes whenever one of those does, for reading sessions again. */
export const useRangeChanges = (): number => useSyncExternalStore(subscribe, () => changes);
