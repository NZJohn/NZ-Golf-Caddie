import { useRef, useState } from 'react';
import { parseBackup } from '../store/backup.ts';
import { loadBackup } from '../store/db.ts';
import { toast } from './toast.tsx';

/** A row that opens the phone's file picker and loads what is chosen. */
export function LoadBackup({ label = 'Load a backup' }: { label?: string }) {
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');
  const load = async (f: File) => {
    setProblem('');
    try {
      const count = await loadBackup(parseBackup(await f.text()));
      toast(count ? 'Backup loaded.' : 'You already have everything in that backup.');
    } catch (e) {
      setProblem((e as Error).message);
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
