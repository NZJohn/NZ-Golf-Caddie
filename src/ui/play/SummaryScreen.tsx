import { lazy, Suspense, useState } from 'react';
import { stamp } from '../../round/competition.ts';
import { bestAndWorst, cardNotes, holesLabel, plural, sayAgainstPar, sayTally } from '../../round/scoreWords.ts';
import { scoreRound, type PlayerScore } from '../../round/scoring.ts';
import type { RoundHole, RoundState } from '../../round/types.ts';
import { useCompetition } from '../../store/competition.ts';
import { useCourse } from '../../store/courses.ts';
import { deleteRound, record, undeleteRound, useRound } from '../../store/rounds.ts';
import { Alert, BackButton, Group, Screen } from '../layout.tsx';
import { cameFrom, go, swap } from '../route.ts';
import { ShareRound } from '../share/ShareSheet.tsx';
import { toast } from '../toast.tsx';
import { BatteryUsed } from './Battery.tsx';
import { BackupPrompt } from './BackupPrompt.tsx';
import { NoRound, Notes } from './CardScreen.tsx';
import { CompetitionStamp } from './Competition.tsx';
import type { RoundProps } from './props.ts';
import { RoundCard, Standings } from './RoundCard.tsx';
import { ScoreEntry } from './ScoreEntry.tsx';

const ShotMap = lazy(() => import('./ShotMap.tsx'));

export default function SummaryScreen({ roundId, units, settings }: RoundProps) {
  const open = useRound(roundId);
  const course = useCourse(open?.state.round.courseId ?? '');
  const strict = useCompetition();
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState<'finish' | 'delete' | null>(null);
  if (open === undefined) return null;
  if (open === null) return <NoRound />;
  const { state, events } = open;
  const { round, finished } = state;
  const score = scoreRound(state);
  const hole = round.holes.find((h) => h.key === editing) ?? null;
  const me = score.players.find((p) => p.player.me) ?? score.players[0]!;
  const mark = stamp(round, events);
  // In a competition, what this round's own shots add up to has to wait until it is over.
  const review = finished || !round.competition;
  const path = `play/${encodeURIComponent(roundId)}`;

  const finish = () => {
    setAsking(null);
    void record(roundId, { kind: 'finish' });
  };
  const remove = async () => {
    setAsking(null);
    const gone = await deleteRound(roundId);
    swap('play');
    if (gone) toast('Round deleted.', { label: 'Undo', run: () => void undeleteRound(gone) });
  };
  return (
    <Screen title={finished ? 'Round finished' : 'Finish the round?'} pushed split left={<BackButton to={finished ? (cameFrom().startsWith('play/stats') ? cameFrom() : 'play') : path} />}>
      <p className="lead">
        {round.courseName}, {when(round.startedAt)}
        {finished && took(round.finishedAt! - round.startedAt - state.pausedMs)}
        {round.practice && '. Practice round, from a chair'}
      </p>
      <Standings state={state} score={score} />
      {!finished && (
        <div className="finish">
          {score.left.length > 0 && (
            <p className="warn">
              {holesLabel(round, score.left)} {score.left.length === 1 ? 'has' : 'have'} no score yet. Tap a hole on the card to fill it in, or finish without.
            </p>
          )}
          <button className="btn" onClick={() => (round.competition ? setAsking('finish') : finish())}>
            Finish the round
          </button>
          <a className="btn grey" href={`#${path}`}>
            Keep playing
          </a>
        </div>
      )}
      {finished && <ShareRound state={state} events={events} settings={settings} />}
      {/* The Rules don't let a player use figures worked out from a round while they are still in it. */}
      {(finished || !round.competition) && <Highlights state={state} me={me} />}
      <div className="far">
        <RoundCard state={state} score={score} onHole={(h: RoundHole) => setEditing(h.key)} />
        <Notes notes={cardNotes(state, score)} net={round.net || round.format === 'stableford'} />
        {review && course && state.shots.length > 0 && (
          <Suspense fallback={null}>
            <ShotMap course={course} state={state} units={units} look={settings.courseLook} />
          </Suspense>
        )}
      </div>
      <BatteryUsed state={state} />
      {finished && <BackupPrompt round={round} />}
      {mark && <CompetitionStamp stamp={mark} />}
      <Group>
        {finished && !(round.practice && strict) && (
          <button className="row action" onClick={() => void record(roundId, { kind: 'resume' }).then(() => go(path))}>
            Finished by mistake? Carry on playing
          </button>
        )}
        {(finished || !round.competition) && (
          <button className="row action danger" onClick={() => setAsking('delete')}>
            Delete this round
          </button>
        )}
      </Group>
      {hole && <ScoreEntry state={state} hole={hole} units={units} action="Done" onSave={(player, s) => record(roundId, { kind: 'score', hole: hole.key, player, score: s })} onClose={() => setEditing(null)} />}
      <Alert
        open={asking === 'finish'}
        onClose={() => setAsking(null)}
        title="Finish the competition round?"
        text="Club advice and heights come back on. If you carry on playing after that, the round will say so."
        action="Finish"
        onAction={finish}
      />
      <Alert open={asking === 'delete'} onClose={() => setAsking(null)} title="Delete this round?" text="Its scores and shots go from this phone. You can undo it straight afterwards." action="Delete" onAction={() => void remove()} />
    </Screen>
  );
}

const when = (t: number): string => new Date(t).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replaceAll(' ', '\u00a0');
/** ". 3 h 52 min", without the time it was paused. Nothing for a round that was forgotten and finished the next day. */
const took = (ms: number): string => {
  const min = Math.round(ms / 60_000);
  return min < 1 || min > 600 ? '' : min < 60 ? `. ${min}\u00a0min` : `. ${Math.floor(min / 60)}\u00a0h ${min % 60}\u00a0min`;
};

/** How the person with the phone got on, hole by hole. */
function Highlights({ state, me }: { state: RoundState; me: PlayerScore }) {
  const { best, worst } = bestAndWorst(state.round, me);
  const { putts, puttsOn, penalties, played } = me.total;
  const how = (holes: RoundHole[]): string => {
    const r = me.holes[holes[0]!.key]!;
    const more = holes.length > 4;
    return `${more ? plural(holes.length, 'hole') : holesLabel(state.round, holes)}, ${sayAgainstPar(r.gross!, r.par!)}`;
  };
  const tally = sayTally(me);
  if (!played) return null;
  return (
    <Group title={state.round.players.length > 1 ? me.name : 'Your round'}>
      {best.length > 0 && <Fact name="Best" value={how(best)} />}
      {worst.length > 0 && <Fact name="Worst" value={how(worst)} />}
      {tally && <div className="row prose">{tally}</div>}
      {putts !== null && <Fact name="Putts" value={puttsOn < played ? `${putts} on ${plural(puttsOn, 'hole')}` : `${putts}, ${(putts / puttsOn).toFixed(1)} a hole`} />}
      <Fact name="Penalty strokes" value={String(penalties)} />
    </Group>
  );
}
const Fact = ({ name, value }: { name: string; value: string }) => (
  <div className="row fact">
    <span className="row-text">{name}</span>
    <b>{value}</b>
  </div>
);
