/** What was put aside by "Start clean" on the crash screen (`src/rescue.ts`): whole databases, still on the phone, that the app no longer opens. */
import { parseBackup, type Backup } from './backup.ts';
import { DATABASE, loadBackup } from './db.ts';
import { hold, type Tap } from './held.ts';
import { holdRange } from './heldRange.ts';
import { saveHeldRange } from './ranges.ts';
import { saveHeld } from './rounds.ts';
import type { RangeTap } from '../range/session.ts';

const KEY = 'golf-caddie-aside';

/** Newest first. */
export function putAside(): PutAside[] {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(all) ? (all as PutAside[]).filter((a) => typeof a?.name === 'string' && a.name !== DATABASE).reverse() : [];
  } catch {
    return [];
  }
}
/** Adds it to what is here now, as a backup is. What was put aside stays, so nothing hangs on this having worked. */
export async function bringBack(a: PutAside): Promise<{ count: number; backup: Backup }> {
  const backup = parseBackup(await (await window.rescue.file(a.name)).text());
  const count = await loadBackup(backup);
  // Taps that the old database never got.
  for (const [key, text] of Object.entries(a.words ?? {})) {
    try {
      if (key.startsWith('golf-caddie-tap-')) hold(JSON.parse(text) as Tap);
      if (key.startsWith('golf-caddie-range-tap-')) holdRange(JSON.parse(text) as RangeTap);
    } catch {
      // Cut short as the phone died.
    }
  }
  await saveHeld();
  await saveHeldRange();
  return { count, backup };
}
/** For good. */
export async function dropAside(a: PutAside): Promise<void> {
  await new Promise<void>((ok, no) => {
    const ask = indexedDB.deleteDatabase(a.name);
    ask.onsuccess = () => ok();
    ask.onerror = () => no(ask.error);
    // Another tab has it open. It goes when that tab does.
    ask.onblocked = () => ok();
  });
  localStorage.setItem(KEY, JSON.stringify(putAside().filter((x) => x.name !== a.name).reverse()));
}
