import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { nearest, sayKm } from '../../course/search.ts';
import { headline, type Headline } from '../../round/headline.ts';
import { nextHole } from '../../round/holes.ts';
import { FORMAT_NAMES, sayHole } from '../../round/setup.ts';
import type { Round } from '../../round/types.ts';
import { provider } from '../../store/courses.ts';
import { openRound, record, useRound, useRounds } from '../../store/rounds.ts';
import { Icon } from '../controls.tsx';
import { useWhere } from '../courses/CoursesScreen.tsx';
import { Alert, Group, LinkRow, Screen } from '../layout.tsx';
import type { PlayProps } from './props.ts';
import './start.css';

/** Close enough to a course that it is surely the one they have come to play. */
const HERE_M = 3000;
const FIRST = 10;

export function HomeScreen(_props: PlayProps) {
  const rounds = useRounds();
  const { at } = useWhere();
  const [all, setAll] = useState(false);
  if (!rounds) return null;
  const going = rounds.filter((r) => r.finishedAt === null);
  const past = rounds.filter((r) => r.finishedAt !== null);
  const strict = going.some((r) => r.competition);
  const near = at ? nearest(provider.list(), at)[0]! : null;
  const here = near && near.m < HERE_M && !going.length ? near : null;
  return (
    <Screen title="Play" split>
      {going.map((r) => (
        <Going key={r.id} round={r} />
      ))}
      {!strict && (
        <section className="section">
          {here ? (
            <>
              <a className="btn tall" href={`#play/new/${encodeURIComponent(here.course.id)}`}>
                <span>
                  {here.course.name}
                  <small>Start a round here, {sayKm(here.m).toLowerCase()} away</small>
                </span>
              </a>
              <a className="btn grey" href="#play/new">
                Another course
              </a>
            </>
          ) : (
            <a className={going.length ? 'btn grey' : 'btn tall'} href="#play/new">
              {going.length ? 'Start another round' : 'Start a round'}
            </a>
          )}
        </section>
      )}
      {!strict && (
        <Group>
          {past.some((r) => !r.practice) && <LinkRow href="#play/stats" icon="star" colour="#14763b" label="Your game" />}
          <LinkRow href="#play/practice" icon="phone" colour="#5856d6" label="Practise from a chair" />
        </Group>
      )}
      <div className="far">
        {past.length === 0 ? (
          <p className="lead">{going.length ? 'Finished rounds go here.' : 'No rounds yet. They’ll be kept here, on this phone.'}</p>
        ) : (
          <Group title="Past rounds">
            {(all ? past : past.slice(0, FIRST)).map((r) => (
              <Past key={r.id} round={r} />
            ))}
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

const time = (t: number): string => new Date(t).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });
const day = (t: number): string => {
  const d = new Date(t);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  return d.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
};

/** The round being played, big enough to hit with a glove on. */
function Going({ round }: { round: Round }) {
  const open = useRound(round.id);
  const [asking, setAsking] = useState(false);
  const s = open?.state;
  const hole = s?.round.holes.find((h) => h.key === s.hole);
  const done = !!s && s.round.holes.length > 0 && !nextHole(s) && !!hole && Object.values(s.scores).some((x) => x[hole.key]);
  const score = s && headline(s);
  const today = day(round.startedAt) === 'Today';
  return (
    <section className="sign going" aria-label={`${round.practice ? 'Practice' : 'Round'} at ${round.courseName}`}>
      <h2>{round.courseName}</h2>
      <p>
        {[done ? 'Every hole played' : hole && sayHole(hole), score?.big && `${score.big}${score.small ? ` ${score.small}` : ''}`, s?.paused && 'paused'].filter(Boolean).join(', ') || ' '}
      </p>
      <p className="when">
        {round.practice ? 'Practice, started' : 'Started'} {today ? '' : `${day(round.startedAt)}, `}
        {time(round.startedAt)}
        {round.competition && ' · Competition round'}
      </p>
      <a className="btn" href={`#play/${round.id}`}>
        Resume
      </a>
      <button className="plain" onClick={() => setAsking(true)}>
        Finish this round
      </button>
      <Alert
        open={asking}
        onClose={() => setAsking(false)}
        title="Finish this round?"
        text={
          round.competition
            ? 'Heights and club advice come back on. Only do this once you’ve played your last hole: if you carry on with the round later, its card will say so.'
            : 'It goes with your past rounds. You can open it again if there’s more to add.'
        }
        action="Finish"
        onAction={() => {
          setAsking(false);
          void record(round.id, { kind: 'finish' });
        }}
      />
    </section>
  );
}

function Past({ round: r }: { round: Round }) {
  // Only read again when the round changes. Undefined while it is being read.
  const h = useLiveQuery(async (): Promise<Headline | null> => {
    const open = await openRound(r.id);
    return open && headline(open.state);
  }, [r.id, r.updatedAt]);
  const about = [day(r.startedAt), `${r.holes.length} holes`, FORMAT_NAMES[r.format]];
  return (
    <a className="row past" href={`#play/${r.id}/summary`}>
      <span className="row-text">
        <b>{r.courseName}</b>
        <small>{about.join(' · ')}</small>
        {(r.competition || r.practice) && <span className="stamp">{r.competition ? 'Competition mode' : 'Practice'}</span>}
      </span>
      <span className="row-value">
        {h && <b>{h.big ?? '–'}</b>}
        {h && <small>{h.big === null ? 'No score' : h.small}</small>}
      </span>
      <Icon name="next" />
    </a>
  );
}
