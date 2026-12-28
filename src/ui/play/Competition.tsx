/** What the app says about competition mode, wherever something is taken away. */
import { useLiveQuery } from 'dexie-react-hooks';
import { HIDDEN, type Stamp } from '../../round/competition.ts';
import { unfinished } from '../../store/db.ts';
import { Icon } from '../controls.tsx';
import { Group, Screen } from '../layout.tsx';

/** In place of a whole screen that has to stay shut until the round is over. */
export function LockedScreen({ title, what }: { title: string; what: string }) {
  const round = useLiveQuery(async () => (await unfinished()).find((r) => r.competition), []);
  return (
    <Screen title={title} split>
      <p className="lead">{what} is off while you play your competition round. It comes back when you finish the round.</p>
      {round && (
        <a className="btn" href={`#play/${round.id}`}>
          Back to your round
        </a>
      )}
      <div className="far">
        <WhatIsOff />
      </div>
    </Screen>
  );
}

/** For the round's setup and its menu as well. */
export const WhatIsOff = ({ hidden = HIDDEN }: { hidden?: readonly string[] }) => (
  <Group title="Off in competition mode" note="Rule 4.3a allows distance and direction, but not heights or advice from a device. A committee can ban distance devices altogether, so check the local rules first.">
    {hidden.map((what) => (
      <div key={what} className="row check">
        <span className="badge">
          <Icon name="close" />
        </span>
        <span className="row-text">{what}</span>
      </div>
    ))}
  </Group>
);

const time = (t: number): string => new Date(t).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });

/** Printed on the card and the summary of a competition round, for good. */
export const CompetitionStamp = ({ stamp }: { stamp: Stamp }) => (
  <Group title="Competition mode">
    <p className="row prose">
      Played in competition mode, with these off: {stamp.hidden.map((h) => h[0]!.toLowerCase() + h.slice(1)).join('; ')}.
    </p>
    {stamp.open.map((o) => (
      <p key={o.from} className="row prose">
        The round was finished at {time(o.from)} and carried on with at {time(o.to)}. In between, everything was on.
      </p>
    ))}
  </Group>
);
