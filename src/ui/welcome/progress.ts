/**
 * How far someone new to the app has got. Nothing is written until they tap something on the very first screen, which only comes
 * up on a phone with nothing in it. So nobody who already had the app has any of this, and none of it is ever shown to them.
 */
import { useSyncExternalStore } from 'react';

export interface Progress {
  /** They have been through the first few screens, or skipped them. */
  over: boolean;
  /** Where each hint was shown, or nothing once it has been put away. See `hints.ts`. */
  hints: Record<string, string>;
}
const KEY = 'golf-caddie-welcome';

function read(): Progress | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Progress> | null;
    return p && typeof p === 'object' ? { over: p.over === true, hints: p.hints ?? {} } : null;
  } catch {
    return null;
  }
}
let progress = read();
const listeners = new Set<() => void>();
function write(next: Progress | null): void {
  progress = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked or full. It holds until the app is closed.
  }
  for (const f of listeners) f();
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** Null for everyone who didn't start with the first screen. */
export const useProgress = (): Progress | null => useSyncExternalStore(subscribe, () => progress);

export const begin = (): void => {
  if (!progress) write({ over: false, hints: {} });
};
export const finish = (): void => {
  if (progress && !progress.over) write({ ...progress, over: true });
};
/** They have used the app before after all: a backup has brought their things back. */
export const forget = (): void => {
  if (progress) write(null);
};
export const noteHint = (id: string, where: string): void => {
  if (progress && progress.hints[id] !== where) write({ ...progress, hints: { ...progress.hints, [id]: where } });
};
