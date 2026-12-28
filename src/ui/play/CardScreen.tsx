import { useState } from 'react';
import { cardNotes, UNOFFICIAL } from '../../round/scoreWords.ts';
import { scoreRound } from '../../round/scoring.ts';
import type { RoundHole } from '../../round/types.ts';
import { record, useRound } from '../../store/rounds.ts';
import { BackButton, Screen } from '../layout.tsx';
import type { RoundProps } from './props.ts';
import { RoundCard, Standings } from './RoundCard.tsx';
import { ScoreEntry } from './ScoreEntry.tsx';

export default function CardScreen({ roundId, sub, units }: RoundProps) {
  const open = useRound(roundId);
  const [editing, setEditing] = useState(sub ?? null);
  if (open === undefined) return null;
  if (open === null) return <NoRound />;
  const { state } = open;
  const { round } = state;
  const score = scoreRound(state);
  const hole = round.holes.find((h) => h.key === editing) ?? null;
  return (
    <Screen title="Scorecard" pushed split left={<BackButton to={`play/${encodeURIComponent(roundId)}${state.finished ? '/summary' : ''}`} />}>
      <p className="lead">
        {round.courseName}, {new Date(round.startedAt).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
      </p>
      <Standings state={state} score={score} />
      <div className="far">
        <RoundCard state={state} score={score} onHole={(h: RoundHole) => setEditing(h.key)} />
      </div>
      <Notes notes={cardNotes(state, score)} net={round.net || round.format === 'stableford'} />
      {hole && <ScoreEntry state={state} hole={hole} units={units} action="Done" onSave={(player, s) => record(roundId, { kind: 'score', hole: hole.key, player, score: s })} onClose={() => setEditing(null)} />}
    </Screen>
  );
}

export const NoRound = () => (
  <Screen title="No such round" left={<BackButton to="play" />}>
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
      <p className="note">Tap a hole to change it. A ring is under par and a square is over.{net && ' A dot is a stroke received.'}</p>
      {net && <p className="note">{UNOFFICIAL}</p>}
    </div>
  );
}
