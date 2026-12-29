/** What a hole comes to, on the first tee of someone's first round. It comes up once, over the map, and only for someone new. */
import { noteHint, useProgress } from '../welcome/progress.ts';

/** Gives what puts them away, and null when they aren't wanted. `now` is on the first tee with nothing marked. Practice has steps of its own. */
export function useFirstSteps(now: boolean, practice: boolean): (() => void) | null {
  const progress = useProgress();
  const id = practice ? 'steps-practice' : 'steps';
  return progress && now && !progress.hints[id] ? () => noteHint(id, 'done') : null;
}
export function FirstSteps({ practice, onDone }: { practice: boolean; onDone: () => void }) {
  return (
    <section className="first-steps" aria-label="How a hole goes">
      <ol>
        {practice ? (
          <>
            <li>
              <span>Tap <b>Hit it</b>. The app hits the ball for you.</span>
            </li>
            <li>
              <span>See where it went, and hit it again.</span>
            </li>
            <li>
              <span>On the green, tap <b>Putt out</b>. That’s the hole.</span>
            </li>
          </>
        ) : (
          <>
            <li>
              <span>Stand at your ball, tap <b>Mark shot</b>, then hit. That counts the shot.</span>
            </li>
            <li>
              <span>Walk to your ball, and do the same there.</span>
            </li>
            <li>
              <span>When it drops, tap <b>In the hole</b>. That’s your score.</span>
            </li>
          </>
        )}
      </ol>
      <button className="btn small on-board" onClick={onDone}>
        Got it
      </button>
    </section>
  );
}
