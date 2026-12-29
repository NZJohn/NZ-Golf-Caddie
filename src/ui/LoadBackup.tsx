import { useRef, useState } from 'react';
import { parseBackup, type Backup } from '../store/backup.ts';
import { loadBackup } from '../store/db.ts';
import { toast } from './toast.tsx';
import { forget } from './welcome/progress.ts';

export const sayLoaded = (count: number, { lost }: Backup): string =>
  (count ? 'Backup loaded.' : 'You already have everything in that backup.') + (lost ? ` ${lost === 1 ? 'One thing' : `${lost} things`} in it couldn’t be read.` : '');

/** A row that opens the phone's file picker and loads what is chosen. */
export function LoadBackup({ label = 'Load a backup' }: { label?: string }) {
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');
  const load = async (f: File) => {
    setProblem('');
    let backup: Backup;
    try {
      backup = parseBackup(await f.text());
    } catch (e) {
      setProblem((e as Error).message);
      return;
    }
    try {
      const count = await loadBackup(backup);
      forget();
      toast(sayLoaded(count, backup));
    } catch {
      setProblem('The phone couldn’t save that backup, so nothing was imported. Free some space, then try again.');
    }
  };
  return (
    <>
      <button className="row action" onClick={() => file.current?.click()}>
        {label}
      </button>
      {problem && (
        <p className="row problem" role="alert">
          {problem}
        </p>
      )}
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        className="sr"
        tabIndex={-1}
        aria-label="Backup file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void load(f);
          e.target.value = '';
        }}
      />
    </>
  );
}
