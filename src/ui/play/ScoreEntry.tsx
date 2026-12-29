import { useEffect, useState } from 'react';
import { countWords, fromMarks, withPutts, type FromMarks } from '../../round/marks.ts';
import { shotsOn } from '../../round/holes.ts';
import { holeLabel, sayResult } from '../../round/scoreWords.ts';
import { scoreHole, scorers, sideName } from '../../round/scoring.ts';
import type { HoleScore, Player, RoundHole, RoundState } from '../../round/types.ts';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import { Sheet } from '../layout.tsx';
import { toast } from '../toast.tsx';
import type { Units } from '../units.ts';
import './score.css';

export interface ScoreEntryProps {
  state: RoundState;
  hole: RoundHole;
  units: Units;
  /**
   * Called at every tap, so nothing waits for a Save button: `(player, score) => record(id, { kind: 'score', hole:
   * hole.key, player, score })`. Return the promise, and a score that couldn't be saved goes back to what it was.
   */
  onSave: (player: string, score: HoleScore | null) => Promise<unknown>;
  /** `finished` is true for the big button at the bottom, and false when the sheet was only closed. */
  onClose: (finished: boolean) => void;
  /** What the big button says. */
  action?: string;
  /** What is known of the last shot marked there. Left out, the ball may have been putted since. */
  last?: { moved: boolean; wentIn: boolean } | undefined;
}

const NONE: HoleScore = { strokes: null, putts: null, penalties: 0, pickedUp: false };
const same = (a: HoleScore | null, b: HoleScore | null): boolean =>
  a === b || (!!a && !!b && a.strokes === b.strokes && a.putts === b.putts && a.penalties === b.penalties && a.pickedUp === b.pickedUp);

/** Every player's score on one hole, in a sheet of its own. Show it only while it is wanted. */
export function ScoreEntry({ state, hole, units, onSave, onClose, action = 'Save', last }: ScoreEntryProps) {
  // What was tapped, until it has come back from the phone's storage.
  const [taps, setTaps] = useState<Record<string, HoleScore | null>>({});
  const saved = (id: string): HoleScore | null => state.scores[id]?.[hole.key] ?? null;
  useEffect(() => {
    const done = Object.keys(taps).filter((id) => same(taps[id]!, saved(id)));
    if (done.length) setTaps((t) => Object.fromEntries(Object.entries(t).filter(([id]) => !done.includes(id))));
  });
  const players = scorers(state.round);
  const me = players.find((p) => p.me) ?? players[0];
  // As it was when the sheet came up. The GPS goes on moving about under it.
  const [known] = useState(last);
  const marks = fromMarks(state, hole.key, known);
  const mine = me && (me.id in taps ? taps[me.id]! : saved(me.id));
  /** Nothing is saved until they say so, or tap something. */
  const offered = marks && !mine ? marks : null;
  const [asked] = useState(!!offered?.asks);
  /** Going on to the next hole without a score is a mistake. On the card they may only be here for somebody else's. */
  const waits = !!offered?.asks && !!last;
  const undecided = !mine && shotsOn(state, hole.key).some((s) => s.provisional && !s.dead);

  const save = async (p: Player, score: HoleScore | null) => {
    setTaps((t) => ({ ...t, [p.id]: score }));
    try {
      await onSave(p.id, score);
    } catch {
      setTaps(({ [p.id]: _, ...t }) => t);
      toast(`${p.name}’s score didn’t save. Try again.`);
    }
  };
  // The screen with this change in it, so what it says about the hole keeps up with the taps.
  const now: RoundState = { ...state, scores: { ...state.scores } };
  for (const [id, score] of Object.entries(taps)) {
    const { [hole.key]: _, ...rest } = now.scores[id] ?? {};
    now.scores[id] = score ? { ...rest, [hole.key]: score } : rest;
  }
  return (
    <Sheet open onClose={() => onClose(false)} title={holeLabel(state.round, hole)} close="Close">
      <div className="scores">
        {undecided && <p className="score-note">Close this and say whether you found the first ball. Then your shots can be counted.</p>}
        {players.map((p) => (
          <OnePlayer key={p.id} state={now} hole={hole} player={p} alone={players.length === 1} marks={p === me ? marks : null} offered={p === me ? offered : null} ask={p === me && asked} units={units} onChange={(s) => void save(p, s)} />
        ))}
        <div className="scores-foot">
          <button
            className="btn"
            disabled={waits}
            onClick={async () => {
              if (offered && !offered.asks) await save(me!, withPutts(offered, 0));
              onClose(true);
            }}
          >
            {waits ? 'Tap how many putts first' : action}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

interface OneProps {
  state: RoundState;
  hole: RoundHole;
  player: Player;
  /** Nobody else's score is in the sheet, so it needn't say whose this is. */
  alone: boolean;
  /** What the marked shots come to. */
  marks: FromMarks | null;
  /** The same, while there is no score. */
  offered: FromMarks | null;
  /** The marks end before the ball was in, so the first thing to say is how many putts there were. */
  ask: boolean;
  units: Units;
  onChange: (score: HoleScore | null) => void;
}
function OnePlayer({ state, hole, player, alone, marks, offered, ask, onChange }: OneProps) {
  const r = scoreHole(state, player.id, hole);
  /** Known without asking: every shot is marked, the one that went in as well. */
  const counted = offered && !offered.asks ? withPutts(offered, 0) : null;
  const score = r.score ?? counted;
  const [more, setMore] = useState(false);
  const [extras, setExtras] = useState(player.me);
  /** The strokes come from the marked shots, until a number is tapped. */
  const [adds, setAdds] = useState(false);
  const name = sideName(state.round, player);
  const start = Math.max(1, (r.par ?? 4) - 1 + Math.max(0, (r.strokes ?? 0) - 1));
  const set = (change: Partial<HoleScore>) => {
    const next = { ...(score ?? NONE), ...change };
    onChange(next);
    announce(next.pickedUp ? `${name} picked up` : next.strokes === null ? name : `${name} ${next.strokes}`);
  };
  const pick = (strokes: number) => {
    setMore(false);
    setAdds(false);
    const putts = score?.putts ?? null;
    set({ strokes, pickedUp: false, putts: putts !== null && putts > strokes ? null : putts });
  };
  /** With marked shots to go by, more putts or penalties make a higher score. */
  const extra = (change: { putts?: number; penalties?: number }) => {
    if (!score || !(offered || adds)) return set(change);
    setAdds(true);
    const was = { putts: score.putts ?? 0, penalties: score.penalties };
    const now = { ...was, ...change };
    set({ ...change, strokes: score.strokes! + now.putts - was.putts + now.penalties - was.penalties });
  };
  const near = [0, 1, 2, 3].map((i) => start + i);
  const shown = score?.strokes ?? null;
  const beyond = shown !== null && !near.includes(shown);
  const top = Math.max(18, (shown ?? 0) + 6);
  const id = `score-${player.id}`;
  /** The score is still what the marks and the putts come to, and nobody has put another number in. */
  const fits = !!marks && !!score && score.strokes !== null && score.putts !== null && score.putts >= marks.putts && score.strokes - score.putts - score.penalties === marks.shots;
  return (
    <section className={offered ? 'score offered' : 'score'} aria-labelledby={id}>
      <header>
        <h3 id={id} className={alone ? 'sr' : undefined}>
          {name}
        </h3>
        <p className={fits ? 'score-count' : undefined}>{fits ? countWords(score) : offered ? `${offered.shots + offered.putts} ${offered.shots + offered.putts === 1 ? 'shot' : 'shots'} marked${offered.penalties ? `, ${offered.penalties} ${offered.penalties === 1 ? 'penalty stroke' : 'penalty strokes'}` : ''}.` : sayResult(state, player.id, hole)}</p>
        {!extras && (
          <button className="score-more" onClick={() => setExtras(true)} aria-label={`Putts and penalties for ${name}`}>
            Putts
          </button>
        )}
      </header>
      {ask && marks && (offered || fits) && (
        <HowMany who={name} marks={marks} value={fits ? score.putts! - marks.putts : null} onPick={(n) => {
            const now = withPutts({ ...marks, penalties: score?.penalties ?? marks.penalties }, n);
            setAdds(true);
            onChange(now);
            announce(countWords(now));
          }} />
      )}
      {ask && <p className="score-or">Shots not right? Tap your score instead.</p>}
      <div className="keys" role="group" aria-label={`Score for ${name}`}>
        {(more ? Array.from({ length: top }, (_, i) => i + 1) : near).map((n) => (
          <button key={n} aria-pressed={n === shown} onClick={() => pick(n)}>
            {n}
            {n === r.par && <small>par</small>}
          </button>
        ))}
        {!more && (
          <button aria-pressed={beyond || !!score?.pickedUp} aria-expanded={more} aria-label={`${score?.pickedUp ? 'Up. ' : beyond ? `${shown}. ` : ''}More scores for ${name}`} onClick={() => setMore(true)}>
            {beyond ? shown : <span className="word">{score?.pickedUp ? 'Up' : 'More'}</span>}
          </button>
        )}
      </div>
      {more && (
        <div className="keys words">
          <button aria-pressed={!!score?.pickedUp} onClick={() => (setMore(false), setAdds(false), set({ strokes: null, putts: null, pickedUp: true }))}>
            Picked up
          </button>
          {score && !offered && (
            <button onClick={() => (setMore(false), setAdds(false), onChange(null))}>No score</button>
          )}
        </div>
      )}
      {extras && !score?.pickedUp && (
        <>
          {!(ask && (fits || offered)) && <Count label="Putts" who={name} value={score?.putts ?? null} off={!score} onChange={(putts) => extra({ putts })} />}
          <Count label="Penalties" who={name} value={score ? score.penalties : null} off={!score} onChange={(penalties) => extra({ penalties })} />
        </>
      )}
    </section>
  );
}

/** The one thing the marks can't say. Nothing is filled in as if it were known. */
function HowMany({ who, marks, value, onPick }: { who: string; marks: FromMarks; value: number | null; onPick: (more: number) => void }) {
  // Five big ones, and the row moves on by one for the bad days.
  const first = value !== null && value > 3 ? value - 3 : 0;
  const again = marks.putts > 0;
  return (
    <div className="how-many" role="group" aria-label={`${again ? 'More putts' : 'Putts'} for ${who}`}>
      <h4>{again ? 'How many more putts?' : 'How many putts?'}</h4>
      <div className="keys">
        {[0, 1, 2, 3, 4].map((i) => (
          <button key={i} aria-pressed={first + i === value} onClick={() => onPick(first + i)}>
            {first + i}
          </button>
        ))}
      </div>
      <p>{again ? `You marked ${marks.putts}. Tap 0 if ${marks.putts === 1 ? 'it' : 'the last one'} went in.` : 'Tap 0 if it went straight in. A gimme counts as a putt.'}</p>
    </div>
  );
}

/** 0 to 3, and a plus for the bad days. Off until there is a score for them to go with. */
function Count({ label, who, value, off, onChange }: { label: string; who: string; value: number | null; off: boolean; onChange: (v: number) => void }) {
  const list = [0, 1, 2, Math.max(3, value ?? 0)];
  return (
    <div className="count" role="group" aria-label={`${label} for ${who}`}>
      <span>{label}</span>
      <div className="keys">
        {list.map((n) => (
          <button key={n} disabled={off} aria-pressed={n === value} onClick={() => onChange(n)}>
            {n}
          </button>
        ))}
        <button disabled={off} aria-label={`More ${label.toLowerCase()} for ${who}`} onClick={() => onChange(Math.max(4, (value ?? 0) + 1))}>
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}
