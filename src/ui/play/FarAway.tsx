/** Someone starting a real round from home may only want a look, and that would end up in their scores and their statistics. */
import type { Course } from '../../course/mine.ts';
import { mapHoleOf } from '../../round/holes.ts';
import type { Round } from '../../round/types.ts';
import { newId } from '../../store/db.ts';
import { deleteRound, openRound, startRound } from '../../store/rounds.ts';
import { Sheet } from '../layout.tsx';
import { swap } from '../route.ts';
import { toast } from '../toast.tsx';

/** Nearer than this they may be at the hotel, or on the way. */
export const FAR_M = 2000;

/** The same round as practice. The real one goes only if nothing has happened in it. */
async function practise(round: Round, course: Course): Promise<void> {
  const now = Math.max(Date.now(), round.startedAt + 2000);
  const { hidden: _, ...same } = round;
  const id = await startRound({ ...same, id: newId(), practice: true, competition: false, holes: round.holes.filter((h) => mapHoleOf(course, h)), startedAt: now, finishedAt: null, updatedAt: now });
  swap(`play/${id}`);
  const was = await openRound(round.id);
  if (was && !was.state.shots.length && !was.events.some((e) => ['shot', 'score', 'penalty', 'note'].includes(e.kind))) await deleteRound(round.id);
}

export function FarAway({ far, round, course, onReal, onClose }: { far: string | null; round: Round; course: Course | null; onReal: () => void; onClose: () => void }) {
  return (
    <Sheet open={far !== null} onClose={onClose} title={`You’re ${far ?? 'a long way'} away`} close="Cancel">
      <p className="lead">Just trying it out? In a practice round the app hits the ball for you, and nothing counts in your scores.</p>
      <button className="btn" onClick={() => course && void practise(round, course).catch(() => toast('That didn’t start. Try Practice on the Play screen.'))}>
        Practise instead
      </button>
      <button className="btn grey" onClick={onReal}>
        Carry on with a real round
      </button>
    </Sheet>
  );
}
