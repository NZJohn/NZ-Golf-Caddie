/** Giving the player a file to keep: a backup, or a round. */
import { makeBackup, makeRoundsFile, saveSettings } from '../store/db.ts';
import { saveHeld } from '../store/rounds.ts';
import { isIPhone } from './phone.ts';

const day = (t: Date | number): string => new Date(t).toLocaleDateString('en-CA'); // 2026-12-28

/** False when the player changed their mind. Throws words fit to show. */
async function give(what: unknown, name: string): Promise<boolean> {
  const f = new File([JSON.stringify(what)], name, { type: 'application/json' });
  // Installed iPhone apps can't download files, but they can share them to Files.
  if (isIPhone() && navigator.canShare?.({ files: [f] })) {
    try {
      await navigator.share({ files: [f] });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      throw new Error('The phone couldn’t share the file. Try again.');
    }
    return true;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}

/** What the database says when it fails means nothing to a player. */
const made = <T>(making: Promise<T>): Promise<T> =>
  making.catch(() => {
    throw new Error('The phone couldn’t read everything, so nothing was saved. Close the app fully, open it and try again.');
  });

/** Everything the player has put in. */
export async function saveBackup(): Promise<boolean> {
  const now = new Date();
  await saveHeld();
  if (!(await give(await made(makeBackup(now)), `golf-caddie-backup-${day(now)}.json`))) return false;
  // The backup is made. If only its date can't be kept, saying "that didn't save" would be wrong.
  await saveSettings({ lastBackupAt: now.getTime() }).catch(() => undefined);
  return true;
}

/** One round, or every round. It loads like a backup, on this phone or another. */
export async function saveRounds(round?: { id: string; courseId: string; startedAt: number }): Promise<boolean> {
  const now = new Date();
  await saveHeld();
  return give(await made(makeRoundsFile(now, round?.id)), round ? `golf-round-${day(round.startedAt)}-${round.courseId}.json` : `golf-rounds-${day(now)}.json`);
}
