import { useState } from 'react';
import type { Bag } from '../../bag/model.ts';
import { shortName } from '../../bag/model.ts';
import { numbersOf } from '../../range/numbers.ts';
import type { RangeSession } from '../../range/types.ts';
import { count, swingInText } from '../../range/words.ts';
import { startSession } from '../../store/ranges.ts';
import { Icon } from '../controls.tsx';
import { BackButton, Group, Screen } from '../layout.tsx';
import { go } from '../route.ts';
import { toast } from '../toast.tsx';

export const day = (t: number): string => {
  const d = new Date(t);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  return d.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
};
const time = (t: number): string => new Date(t).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });
const FIRST = 12;

export function SessionsScreen({ sessions, bag, bags }: { sessions: RangeSession[]; bag: Bag; bags: Bag[] }) {
  const [all, setAll] = useState(false);
  const going = sessions.find((s) => s.finishedAt === null && s.shots.length > 0);
  const past = sessions.filter((s) => s !== going && (s.shots.length > 0 || s.note));
  const last = going?.shots.at(-1);
  const start = () =>
    startSession(bag.id)
      .then((id) => go(`bag/range/${id}`))
      .catch(() => toast('That didn’t save. Try again.'));
  return (
    <Screen title="Range" split left={<BackButton to="bag">My bag</BackButton>}>
      {going && (
        <section className="sign range-going" aria-label="The session you’re on">
          <h2 className="sign-title">{count(going.shots.length, 'ball')} so far</h2>
          <p>
            Last with your {swingInText(last!)}. Started {day(going.startedAt) === 'Today' ? '' : `${day(going.startedAt)}, `}
            {time(going.startedAt)}.
          </p>
          <a className="btn on-sign" href={`#bag/range/${going.id}`}>
            Carry on
          </a>
        </section>
      )}
      <button className={going ? 'btn grey' : 'btn range-start'} onClick={() => void start()}>
        {going ? 'Start another session' : 'Start a session'}
      </button>
      <div className="far">
        {past.length === 0 ? (
          <p className="lead">
            Hit some balls and tap in how far each one landed. You’ll see what each club really carries and the gaps between them, and you can put those distances in My bag if you want to.
          </p>
        ) : (
          <Group title="Past sessions">
            {(all ? past : past.slice(0, FIRST)).map((s) => {
              const other = s.bagId !== bag.id;
              return (
                <a key={s.id} className="row" href={`#bag/range/${s.id}`}>
                  <span className="row-text">
                    {day(s.startedAt)}
                    <small>
                      {numbersOf(s.shots).map((n) => shortName({ name: n.clubName })).filter((x, i, xs) => xs.indexOf(x) === i).join(', ')}
                      {other && ` · ${bags.find((b) => b.id === s.bagId)?.name ?? 'A bag that has gone'}`}
                    </small>
                  </span>
                  <span className="row-value">{count(s.shots.length, 'ball')}</span>
                  <Icon name="next" />
                </a>
              );
            })}
            {!all && past.length > FIRST && (
              <button className="row action" onClick={() => setAll(true)}>
                Show all {past.length}
              </button>
            )}
          </Group>
        )}
      </div>
    </Screen>
  );
}
