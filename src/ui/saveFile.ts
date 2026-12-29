/** Giving the player a file to keep or send: a backup, a round, a picture of a card, a table. */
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
const giveJson = (what: unknown, name: string): Promise<boolean> => give(new File([JSON.stringify(what)], name, { type: 'application/json' }));

/** What the database says when it fails means nothing to a player. */
const made = <T>(making: Promise<T>): Promise<T> =>
  making.catch(() => {
    throw new Error('The phone couldn’t read everything, so nothing was saved. Close the app fully, open it and try again.');
  });

/** Everything the player has put in. */
export async function saveBackup(): Promise<boolean> {
  const now = new Date();
  await saveHeld();
  if (!(await giveJson(await made(makeBackup(now)), fileName('golf-caddie-backup', 'json', undefined, now)))) return false;
  // The backup is made. If only its date can't be kept, saying "that didn't save" would be wrong.
  await saveSettings({ lastBackupAt: now.getTime() }).catch(() => undefined);
  return true;
}

/** One round, or every round. It loads like a backup, on this phone or another. */
export async function saveRounds(round?: { id: string; courseId: string; startedAt: number }): Promise<boolean> {
  const now = new Date();
  await saveHeld();
  return giveJson(await made(makeRoundsFile(now, round?.id)), fileName(round ? 'golf-round' : 'golf-rounds', 'json', round, now));
}
