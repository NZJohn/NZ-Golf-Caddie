/**
 * Asking the phone not to clear the app's storage when space runs short. Chrome and Safari decide without a word, and are likelier
 * to say yes once the app is on the Home Screen and used, so it is asked again at each good moment. Firefox asks the player, so it
 * is only ever asked straight after a tap that saved something of theirs.
 */
import { useSyncExternalStore } from 'react';

/** Undefined until the phone has answered. Null when it can't say. */
let kept: boolean | null | undefined;
const listeners = new Set<() => void>();
const set = (now: boolean | null): boolean => {
  if (now !== kept) {
    kept = now;
    for (const f of listeners) f();
  }
  return now === true;
};
const look = async (): Promise<boolean> => {
  const s = globalThis.navigator?.storage;
  return set(s?.persisted ? await s.persisted().catch(() => null) : null);
};
/** Whether the phone has promised. Never throws, and never holds anything up. */
export async function askToKeep(): Promise<boolean> {
  if (await look()) return true;
  const s = globalThis.navigator?.storage;
  if (!s?.persist) return false;
  const yes = await s.persist().catch(() => false);
  return kept === null ? yes : set(yes);
}
/** Without a tap, so not in a browser that would ask the player out of nowhere. */
export const askQuietly = (): void => void (/Firefox/.test(navigator.userAgent) ? look() : askToKeep());

export function useKept(): boolean | null | undefined {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      if (kept === undefined) void look();
      return () => void listeners.delete(f);
    },
    () => kept,
  );
}
/** About how much room everything takes. Null when the phone doesn't say. */
export const roomTaken = async (): Promise<number | null> => (await globalThis.navigator?.storage?.estimate?.().catch(() => null))?.usage ?? null;
