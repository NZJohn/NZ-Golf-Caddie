/** What a hole comes to, on the first tee of someone's first round. It comes up once, over the map, and only for someone new. */
import { noteHint, useProgress } from '../welcome/progress.ts';

/** Gives what puts them away, and null when they aren't wanted. `now` is on the first tee with nothing marked. Practice has steps of its own. */
export function useFirstSteps(now: boolean, practice: boolean): (() => void) | null {
  const progress = useProgress();
  const id = practice ? 'steps-practice' : 'steps';
  return progress && now && !progress.hints[id] ? () => noteHint(id, 'done') : null;
}
type Words = [before: string, button: string, after: string];
const REAL: Words[] = [['At your ball, tap ', 'Mark shot', '. Then hit.'], ['Walk to your ball, and do it again.', '', ''], ['Ball in? Tap ', 'In the hole', '.']];
const PRACTICE: Words[] = [['Tap ', 'Hit it', '. The app hits for you.'], ['See where it went, and hit it again.', '', ''], ['On the green, tap ', 'Putt out', '.']];
export function FirstSteps({ practice, onDone }: { practice: boolean; onDone: () => void }) {
  return (
    <section className="first-steps" aria-label="How a hole goes">
      <ol>
        {(practice ? PRACTICE : REAL).map(([before, button, after]) => (
          <li key={before + button}>
            <span>
              {before}
              {button && <b>{button}</b>}
              {after}
            </span>
          </li>
        ))}
      </ol>
      <button className="btn small on-board" onClick={onDone}>
        Got it
      </button>
    </section>
  );
}
