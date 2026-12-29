import { useState } from 'react';
import { stamp } from '../../round/competition.ts';
import { cardNotes, UNOFFICIAL } from '../../round/scoreWords.ts';
import { scoreRound } from '../../round/scoring.ts';
import type { RoundHole } from '../../round/types.ts';
import { useCourse } from '../../store/courses.ts';
import { record, useRound } from '../../store/rounds.ts';
import { BackButton, Group, Screen } from '../layout.tsx';
import { newerCards } from './change.ts';
import { ChangeRound } from './ChangeRound.tsx';
import { CompetitionStamp } from './Competition.tsx';
import type { RoundProps } from './props.ts';
import { RoundCard, Standings } from './RoundCard.tsx';
import { ScoreEntry } from './ScoreEntry.tsx';

/** `sub` is a hole to change, or "players" for who is playing and for what. */
export default function CardScreen({ roundId, sub, units }: RoundProps) {
  const open = useRound(roundId);
  const course = useCourse(open?.state.round.courseId ?? '');
  const [editing, setEditing] = useState(sub ?? null);
  if (open === undefined) return null;
  if (open === null) return <NoRound />;
  const { state, events } = open;
  const { round } = state;
  const score = scoreRound(state);
  const hole = round.holes.find((h) => h.key === editing) ?? null;
  const path = `play/${encodeURIComponent(roundId)}`;
  if (sub === 'players' && course) return <ChangeRound course={course} state={state} events={events} to={`${path}/card`} />;
  const newer = course && newerCards(course, round);
  const mark = stamp(round, events);
  return (
    <Screen title="Scorecard" pushed split left={<BackButton to={state.finished ? `${path}/summary` : path} />}>
      <p className="lead">
        {round.courseName}, {new Date(round.startedAt).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replaceAll(' ', '\u00a0')}
      </p>
      <Standings state={state} score={score} />
      <div className="far">
        <RoundCard state={state} score={score} onHole={(h: RoundHole) => setEditing(h.key)} />
      </div>
      <Notes notes={cardNotes(state, score)} net={round.net || round.format === 'stableford'} />
      {course && (
        <Group>
          {newer && (
            <button className="row action" onClick={() => void record(roundId, { kind: 'setup', change: newer })}>
              The course’s scorecard has changed. Use it as it is now
            </button>
          )}
          <a className="row action" href={`#${path}/card/players`}>
            Change players, handicaps or format
          </a>
        </Group>
      )}
      {mark && <CompetitionStamp stamp={mark} />}
      {hole && <ScoreEntry state={state} hole={hole} units={units} action="Done" onSave={(player, s) => record(roundId, { kind: 'score', hole: hole.key, player, score: s })} onClose={() => setEditing(null)} />}
    </Screen>
  );
}

export const NoRound = () => (
  <Screen title="No such round" split left={<BackButton to="play" />}>
    <p className="lead">This round isn’t on this phone. It may have been deleted.</p>
    <a className="btn" href="#play">
      Go to Play
    </a>
  </Screen>
);

export function Notes({ notes, net }: { notes: string[]; net: boolean }) {
  return (
    <div className="card-notes">
      {notes.map((n) => (
        <p key={n} className="warn">
          {n}
        </p>
      ))}
      <p className="note">Tap a hole to change it. A ring is under par and a square is over.{net && ' A dot is a stroke received.'} “Up” is a hole picked up.</p>
      {net && <p className="note">{UNOFFICIAL}</p>}
    </div>
  );
}
