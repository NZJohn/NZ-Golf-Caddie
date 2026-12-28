import { useEffect, useState } from 'react';
import { fromMarks } from '../../round/marks.ts';
import { holeLabel, sayResult } from '../../round/scoreWords.ts';
import { scoreHole, scorers, sideName } from '../../round/scoring.ts';
import type { HoleScore, Player, RoundHole, RoundState } from '../../round/types.ts';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import { Sheet } from '../layout.tsx';
import { toast } from '../toast.tsx';
import type { Units } from '../units.ts';
import { bounced } from './bounce.ts';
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
}

const NONE: HoleScore = { strokes: null, putts: null, penalties: 0, pickedUp: false };
const same = (a: HoleScore | null, b: HoleScore | null): boolean =>
  a === b || (!!a && !!b && a.strokes === b.strokes && a.putts === b.putts && a.penalties === b.penalties && a.pickedUp === b.pickedUp);

/** Every player's score on one hole, in a sheet of its own. Show it only while it is wanted. */
export function ScoreEntry({ state, hole, units, onSave, onClose, action = 'Save' }: ScoreEntryProps) {
  // What was tapped, until it has come back from the phone's storage.
  const [taps, setTaps] = useState<Record<string, HoleScore | null>>({});
  const saved = (id: string): HoleScore | null => state.scores[id]?.[hole.key] ?? null;
  useEffect(() => {
    const done = Object.keys(taps).filter((id) => same(taps[id]!, saved(id)));
    if (done.length) setTaps((t) => Object.fromEntries(Object.entries(t).filter(([id]) => !done.includes(id))));
  });
  const players = scorers(state.round);
  const me = players.find((p) => p.me) ?? players[0];
  const marks = fromMarks(state, hole.key);
  const offered = me && marks && !(me.id in taps) && !saved(me.id) ? marks : null;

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
        {players.map((p) => (
          <OnePlayer key={p.id} state={now} hole={hole} player={p} offered={p === me ? offered : null} units={units} onChange={(s) => void save(p, s)} />
        ))}
        <div className="scores-foot">
          <button
            className="btn"
            onClick={async (e) => {
              if (bounced(e)) return; // the tap that opened this, twice
              if (offered) await save(me!, offered.score);
              onClose(true);
            }}
          >
            {action}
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
  /** Worked out from the marked shots and not saved yet. */
  offered: ReturnType<typeof fromMarks>;
  units: Units;
  onChange: (score: HoleScore | null) => void;
}
function OnePlayer({ state, hole, player, offered, onChange }: OneProps) {
  const r = scoreHole(state, player.id, hole);
  const score = r.score ?? offered?.score ?? null;
  const [more, setMore] = useState(false);
  const [extras, setExtras] = useState(player.me);
  /** The strokes come from the marked shots, until a number is tapped. */
  const [counted, setCounted] = useState(false);
  const name = sideName(state.round, player);
  const start = Math.max(1, (r.par ?? 4) - 1 + Math.max(0, (r.strokes ?? 0) - 1));
  const set = (change: Partial<HoleScore>) => {
    const next = { ...(score ?? NONE), ...change };
    onChange(next);
    announce(next.pickedUp ? `${name} picked up` : next.strokes === null ? name : `${name} ${next.strokes}`);
  };
  const pick = (strokes: number) => {
    setMore(false);
    setCounted(false);
    // Two putts were only a guess to go with the score offered.
    const putts = offered?.puttsGuessed && strokes !== offered.score.strokes ? null : (score?.putts ?? null);
    set({ strokes, pickedUp: false, putts: putts !== null && putts > strokes ? null : putts });
  };
  /** With marked shots to go by, more putts or penalties make a higher score. */
  const extra = (change: { putts?: number; penalties?: number }) => {
    if (!score || !(offered || counted)) return set(change);
    setCounted(true);
    const was = { putts: score.putts ?? 0, penalties: score.penalties };
    const now = { ...was, ...change };
    set({ ...change, strokes: score.strokes! + now.putts - was.putts + now.penalties - was.penalties });
  };
  const near = [0, 1, 2, 3].map((i) => start + i);
  const shown = score?.strokes ?? null;
  const beyond = shown !== null && !near.includes(shown);
  const top = Math.max(18, (shown ?? 0) + 6);
  const id = `score-${player.id}`;
  return (
    <section className={offered ? 'score offered' : 'score'} aria-labelledby={id}>
      <header>
        <h3 id={id}>{name}</h3>
        <p>{offered ? `${offered.shots} marked, ${offered.score.putts} putts${offered.puttsGuessed ? ' guessed' : ''}` : sayResult(state, player.id, hole)}</p>
        {!extras && (
          <button className="score-more" onClick={() => setExtras(true)} aria-label={`Putts and penalties for ${name}`}>
            Putts
          </button>
        )}
      </header>
      <div className="keys" role="group" aria-label={`Score for ${name}`}>
        {(more ? Array.from({ length: top }, (_, i) => i + 1) : near).map((n) => (
          <button key={n} aria-pressed={n === shown} onClick={() => pick(n)}>
            {n}
            {n === r.par && <small>par</small>}
          </button>
        ))}
        {!more && (
          <button aria-pressed={beyond || !!score?.pickedUp} aria-expanded={more} aria-label={`More scores for ${name}`} onClick={() => setMore(true)}>
            {beyond ? shown : <span className="word">{score?.pickedUp ? 'Up' : 'More'}</span>}
          </button>
        )}
      </div>
      {more && (
        <div className="keys words">
          <button aria-pressed={!!score?.pickedUp} onClick={() => (setMore(false), setCounted(false), set({ strokes: null, putts: null, pickedUp: true }))}>
            Picked up
          </button>
          {score && !offered && (
            <button onClick={() => (setMore(false), setCounted(false), onChange(null))}>No score</button>
          )}
        </div>
      )}
      {extras && !score?.pickedUp && (
        <>
          <Count label="Putts" who={name} value={score?.putts ?? null} off={!score} onChange={(putts) => extra({ putts })} />
          <Count label="Penalties" who={name} value={score ? score.penalties : null} off={!score} onChange={(penalties) => extra({ penalties })} />
        </>
      )}
    </section>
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
