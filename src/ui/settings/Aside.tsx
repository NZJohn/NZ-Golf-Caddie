import { useState } from 'react';
import { bringBack, dropAside, putAside } from '../../store/aside.ts';
import { Alert, Group } from '../layout.tsx';
import { sayLoaded } from '../LoadBackup.tsx';
import { give } from '../saveFile.ts';
import { toast } from '../toast.tsx';

/** On the Backup page after someone started clean: what they had, and the way back to it. */
export function Aside() {
  const [list, setList] = useState(putAside);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState<PutAside | null>(null);
  const run = (what: () => Promise<unknown>) => {
    setProblem('');
    setBusy(true);
    what()
      .catch((e: Error) => setProblem(`That didn’t work, and nothing was changed. ${e.message}`))
      .finally(() => (setBusy(false), setList(putAside())));
  };
  if (!list.length) return null;
  return (
    <>
      {problem && (
        <p className="warn" role="alert">
          {problem}
        </p>
      )}
      {list.map((a) => (
        <Group
          key={a.name}
          title={`Put aside on ${new Date(a.at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'long' })}`}
          note="From before you started clean. It’s still on this phone. Bringing it back adds it to what you have now."
        >
          <button className="row action" disabled={busy} onClick={() => run(async () => bringBack(a).then(({ count, backup }) => toast(sayLoaded(count, backup).replace('Backup loaded', 'It’s all back').replace('that backup', 'it'))))}>
            Bring it back
          </button>
          <button className="row action" disabled={busy} onClick={() => run(async () => give(await window.rescue.file(a.name)))}>
            Save it to a file
          </button>
          <button className="row action danger" disabled={busy} onClick={() => setDropping(a)}>
            Delete it
          </button>
        </Group>
      ))}
      <Alert
        open={!!dropping}
        onClose={() => setDropping(null)}
        title="Delete what was put aside?"
        text="The rounds and clubs in it go for good, unless you’ve brought them back or saved them to a file."
        action="Delete"
        onAction={() => {
          const a = dropping!;
          setDropping(null);
          run(() => dropAside(a));
        }}
      />
    </>
  );
}
