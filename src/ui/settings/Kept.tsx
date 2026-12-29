import { useEffect, useState } from 'react';
import { sayBytes } from '../../store/courses.ts';
import { askToKeep, roomTaken, useKept } from '../../store/keep.ts';
import { Icon } from '../controls.tsx';
import { Group } from '../layout.tsx';
import { isInstalled, isIPhone } from '../phone.ts';
import { toast } from '../toast.tsx';

/** What the player can do about a phone that hasn't promised. */
const advice = (): string =>
  isInstalled()
    ? 'It hardly ever happens, but save a backup now and then.'
    : isIPhone()
      ? 'Safari can clear an app you haven’t opened for a week, unless it’s on your Home Screen. Add it there, and save a backup now and then.'
      : 'Phones usually promise once the app is installed. Until then, save a backup now and then.';

/** Whether the phone will keep the app's storage when space runs short, and how much there is. */
export function KeptHere() {
  const kept = useKept();
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => void roomTaken().then(setBytes), []);
  if (kept === undefined) return null;
  return (
    <Group title="On this phone" note={kept ? undefined : advice()}>
      <div className="row check">
        <span className={kept ? 'badge ok' : 'badge no'}>
          <Icon name={kept ? 'check' : 'warn'} />
        </span>
        <span className="row-text">
          {kept ? 'The phone has promised to keep it all' : kept === null ? 'This browser can’t promise to keep it' : 'The phone may clear it if space runs short'}
          {bytes !== null && bytes > 1e5 && <small>About {sayBytes(bytes)}, courses and photos included</small>}
        </span>
      </div>
      {kept === false && (
        <button className="row action" onClick={() => void askToKeep().then((yes) => toast(yes ? 'The phone will keep it.' : 'Not this time. The phone decides.'))}>
          Ask the phone to keep it
        </button>
      )}
    </Group>
  );
}
