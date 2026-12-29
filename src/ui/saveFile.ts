/** Giving the player a file to keep or send: a backup, a round, a picture of a card, a table. */
import { liveQuery } from 'dexie';
import { useEffect, useRef } from 'react';
import { makeBackup, makeRoundsFile, saveSettings } from '../store/db.ts';
import { saveHeld } from '../store/rounds.ts';
import { isIPhone } from './phone.ts';
import { fileName } from './share/fileName.ts';

/** Whether the phone has a share sheet that takes this kind of file. */
export const canShare = (type: string, name: string): boolean => {
  try {
    return !!navigator.canShare?.({ files: [new File(['x'], name, { type })] });
  } catch {
    return false;
  }
};
/** Opens the phone's own share sheet. The player picks who gets it, or nobody. False when they changed their mind. */
export async function share(f: File): Promise<boolean> {
  try {
    await navigator.share({ files: [f] });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return false;
    throw new Error('The phone couldn’t share the file. Try again.');
  }
  return true;
}
export function download(f: File): true {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}
/** Installed iPhone apps can't download files, but they can share them to Files. */
export const sharesToSave = (type: string, name: string): boolean => isIPhone() && canShare(type, name);
/** False when the player changed their mind. Throws words fit to show. */
export const give = async (f: File): Promise<boolean> => (sharesToSave(f.type, f.name) ? share(f) : download(f));
const JSON_FILE = 'application/json';
/** Dated when it began to be read: what was saved after that may not be in it. */
const jsonFile = (what: unknown, name: string, now: Date): File => new File([JSON.stringify(what)], name, { type: JSON_FILE, lastModified: now.getTime() });

/** What the database says when it fails means nothing to a player. */
const made = <T>(making: Promise<T>): Promise<T> =>
  making.catch(() => {
    throw new Error('The phone couldn’t read everything, so nothing was saved. Close the app fully, open it and try again.');
  });

/** Everything the player has put in. */
export const backupFile = async (now = new Date()): Promise<File> => jsonFile(await made(makeBackup(now)), fileName('golf-caddie-backup', 'json', undefined, now), now);
/** One round, or every round. It loads like a backup, on this phone or another. */
export const roundsFile = async (round?: { id: string; courseId: string; startedAt: number }, now = new Date()): Promise<File> =>
  jsonFile(await made(makeRoundsFile(now, round?.id)), fileName(round ? 'golf-round' : 'golf-rounds', 'json', round, now), now);

/** Not before the screen has settled. */
const SOON_MS = 500;
/**
 * A file made before anyone asks for it, and made again when what goes in it changes. An iPhone opens its share sheet only straight
 * after a tap, and with hundreds of rounds, reading them all first takes too long for that. Elsewhere it is made at the tap, because
 * a download doesn't mind and most people never ask. `of` says which file it is.
 */
export function useReady(make: () => Promise<File>, of: string): () => Promise<File> {
  const ready = useRef<File | null>(null);
  const now = useRef(make);
  now.current = make;
  useEffect(() => {
    ready.current = null;
    if (!sharesToSave(JSON_FILE, 'x.json')) return;
    let watching: { unsubscribe(): void } | null = null;
    let here = true;
    const soon = setTimeout(async () => {
      await saveHeld().catch(() => undefined);
      if (here) watching = liveQuery(() => now.current()).subscribe({ next: (f) => (ready.current = f), error: () => (ready.current = null) });
    }, SOON_MS);
    return () => {
      here = false;
      clearTimeout(soon);
      watching?.unsubscribe();
    };
  }, [of]);
  return async () => ready.current ?? (await saveHeld(), await now.current());
}

/** Gives the player a backup, and remembers when. `file` is from `useReady(backupFile, 'backup')`. */
export async function saveBackup(file: () => Promise<File>): Promise<boolean> {
  const f = await file();
  if (!(await give(f))) return false;
  // The backup is made. If only its date can't be kept, saying "that didn't save" would be wrong.
  await saveSettings({ lastBackupAt: f.lastModified }).catch(() => undefined);
  return true;
}
