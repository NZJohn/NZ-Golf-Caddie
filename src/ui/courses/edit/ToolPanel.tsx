/** While something is being placed: what to do, one big button, and marking the spot by standing on it. */
import { useEffect, useRef, useState } from 'react';
import type { Course } from '../../../course/mine.ts';
import { distanceM } from '../../../geo/geo.ts';
import { announce } from '../../announce.tsx';
import { Icon } from '../../controls.tsx';
import { markHere, roughWarning, type Fix } from '../../gps.ts';
import type { Units } from '../../units.ts';
import { TOO_FAR, useCross, type Cross, type MapHands } from './EditMap.tsx';
import { Panel } from './Panels.tsx';
import { canRemove, movesPoints, pointsOf, wordsFor, type Draft } from './tools.ts';

interface Props {
  course: Course;
  draft: Draft;
  cross: Cross;
  hands: React.RefObject<MapHands | null>;
  units: Units;
  /** Why the last press was refused. */
  problem: string;
  standing: Fix | null;
  setStanding: (f: Fix | null) => void;
  onPlace: () => void;
  onFinish: () => void;
  onRemove: () => void;
  onStraighten: () => void;
  /** Moves on to the next or last dot, or puts down the one picked up. */
  onPick: (index: number | null) => void;
  onClose: () => void;
}
/** Further than this from the middle of the course and the player isn't at it. */
const AWAY_M = 4000;

export function ToolPanel(p: Props) {
  const { course, draft, cross, units } = p;
  const words = wordsFor(course, draft);
  const now = useCross(cross);
  const far = !!now && now.mPerPx > TOO_FAR;
  const moves = movesPoints(draft.tool);
  const { points } = pointsOf(course, draft);
  const main = useRef<HTMLButtonElement>(null);
  const [marking, setMarking] = useState(false);
  const last = points.length - 1;

  // A keyboard or a screen reader carries on from the button that places things.
  useEffect(() => main.current?.focus({ preventScroll: true }), []);
  useEffect(() => announce(`${words.title}. ${words.hint}`), [words.title, words.hint]);

  if (marking)
    return (
      <Marking
        units={units}
        title={words.title}
        onStop={() => setMarking(false)}
        onFix={(f) => {
          const away = distanceM(f.at, course.pack.centre);
          if (away > AWAY_M) return `You’re ${Math.round(away / 1000)}\u00a0km from this course. Mark it when you’re there, or place it on the map.`;
          p.setStanding(f);
          setMarking(false);
          return null;
        }}
      />
    );
  const rough = p.standing && roughWarning(p.standing);
  return (
    <Panel
      title={words.title}
      right={
        <button className="nav-btn" onClick={p.onClose}>
          {moves ? 'Done' : 'Cancel'}
        </button>
      }
      foot={
        <>
          <div className="ed-pair">
            {moves && draft.picked === null && (
              <>
                <button className="btn grey" disabled={!points.length} onClick={() => p.onPick(0)}>
                  First dot
                </button>
                {draft.tool.do === 'line' && (
                  <button className="btn grey" disabled={points.length < 3} onClick={p.onStraighten}>
                    Straighten
                  </button>
                )}
              </>
            )}
            {moves && draft.picked !== null && (
              <>
                <button className="ed-round" aria-label="Previous dot" onClick={() => p.onPick(draft.picked === 0 ? last : draft.picked! - 1)}>
                  <Icon name="back" />
                </button>
                <button className="btn grey danger" disabled={!canRemove(course, draft)} onClick={p.onRemove}>
                  Remove
                </button>
                <button className="ed-round" aria-label="Next dot" onClick={() => p.onPick(draft.picked === last ? 0 : draft.picked! + 1)}>
                  <Icon name="next" />
                </button>
              </>
            )}
            {(!moves || draft.picked !== null) && !p.standing && (
              <button className="btn grey" aria-label="I’m standing on it" onClick={() => setMarking(true)}>
                <Icon name="here" />
                {moves || (draft.tool.do === 'outline' && draft.points.length > 2) ? 'I’m on it' : 'I’m standing on it'}
              </button>
            )}
            {p.standing && (
              <button className="btn grey" onClick={() => setMarking(true)}>
                <Icon name="here" />
                Try again
              </button>
            )}
            {draft.tool.do === 'outline' && draft.points.length > 2 && (
              <button className="btn grey" onClick={p.onFinish}>
                <Icon name="check" />
                Finish
              </button>
            )}
          </div>
          <button ref={main} className="btn ed-main" onClick={() => (far ? p.hands.current?.zoom(2) : p.onPlace())}>
            {far ? 'Zoom in here first' : p.standing ? 'Save this spot' : words.action}
          </button>
        </>
      }
    >
      {p.problem ? (
        <p className="warn" role="alert">
          {p.problem}
        </p>
      ) : rough ? (
        <p className="warn" role="alert">
          {rough}
        </p>
      ) : (
        <p className="ed-hint">{p.standing ? `The cross is where you’re standing, to within about ${units.say(Math.max(1, p.standing.accuracyM))}. Move the map if it looks wrong.` : words.hint}</p>
      )}
    </Panel>
  );
}

/** Nine seconds of standing still. */
function Marking({ title, units, onStop, onFix }: { title: string; units: Units; onStop: () => void; onFix: (f: Fix) => string | null }) {
  const [part, setPart] = useState(0);
  const [soFar, setSoFar] = useState<Fix | null>(null);
  const [problem, setProblem] = useState('');
  const [go, setGo] = useState(0);
  const done = useRef(onFix);
  done.current = onFix;
  useEffect(() => {
    const stop = new AbortController();
    setProblem('');
    setPart(0);
    setSoFar(null);
    announce('Stand still on the spot.');
    markHere({
      signal: stop.signal,
      onProgress: (n, f) => {
        setPart(n);
        setSoFar(f);
      },
    }).then(
      (f) => {
        const why = done.current(f);
        if (why) setProblem(why);
        else announce(`Marked, to within about ${units.say(Math.max(1, f.accuracyM))}.`);
      },
      (e: Error) => e.name !== 'AbortError' && setProblem(e.message),
    );
    return () => stop.abort();
  }, [go]);
  return (
    <Panel
      title={title}
      foot={
        <>
          {problem && (
            <button className="btn grey" onClick={() => setGo(go + 1)}>
              Try again
            </button>
          )}
          <button className="btn ed-main grey" onClick={onStop}>
            {problem ? 'Place it on the map' : 'Stop'}
          </button>
        </>
      }
    >
      {problem ? (
        <p className="warn" role="alert">
          {problem}
        </p>
      ) : (
        <>
          <p className="ed-hint">Stand still on the spot for a few seconds.</p>
          <progress className="ed-progress" value={part} max={1} aria-label="Averaging your position" />
          <p className="ed-where">{soFar ? `Within about ${units.say(Math.max(1, soFar.accuracyM))} so far` : 'Finding your position…'}</p>
        </>
      )}
    </Panel>
  );
}
