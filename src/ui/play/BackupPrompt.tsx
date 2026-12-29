import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Round } from '../../round/types.ts';
import { getSettings } from '../../store/db.ts';
import { Icon } from '../controls.tsx';
import { Group } from '../layout.tsx';
import { backupFile, saveBackup, useReady } from '../saveFile.ts';

/** For the end of a round: asks for a backup. */
export function BackupPrompt({ round }: { round: Round }) {
  const settings = useLiveQuery(getSettings, []);
  const [problem, setProblem] = useState('');
  const file = useReady(backupFile, 'backup');
  const run = (save: () => Promise<boolean>) => {
    setProblem('');
    save().catch((e: Error) => setProblem(e.message));
  };
  if (!settings) return null;
  const at = settings.lastBackupAt;
  const done = at !== null && at >= round.updatedAt;
  return (
    <Group title="Keep it safe" note={done ? undefined : 'This round is only on this phone. A backup holds your rounds, clubs and scorecards.'}>
      {problem && (
        <p className="row problem" role="alert">
          {problem}
        </p>
      )}
      {done ? (
        <div className="row check">
          <span className="badge ok">
            <Icon name="check" />
          </span>
          <span className="row-text">This round is in your last backup</span>
        </div>
      ) : (
        <button className="row action" onClick={() => run(() => saveBackup(file))}>
          Save a backup
        </button>
      )}
    </Group>
  );
}
