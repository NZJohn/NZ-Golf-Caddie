import { useState } from 'react';
import { sayHandicap } from '../../round/handicap.ts';
import { NO_CARD, type Known, type Tee } from '../../round/setup.ts';
import { NumberInput, Select, Stepper, Switch } from '../controls.tsx';
import { Group } from '../layout.tsx';
import type { DraftPlayer, Seat } from './draft.ts';

const TEE_NAMES = (tees: Tee[]) => tees.map((t) => [t.id, t.from === 'map' && t.gender ? `${t.label}, from the map` : t.label] as const);
export const TeeSelect = ({ label, tees, tee, onChange }: { label: string; tees: Tee[]; tee: Tee; onChange: (id: string) => void }) => (
  <Select label={label} value={tee.id} options={TEE_NAMES(tees)} onChange={onChange} />
);

/** Name, tees and handicap for one player. Every change counts straight away, so there is nothing to save. */
export function PlayerSheet({ seat, tees, team, onChange, onRemove }: { seat: Seat; tees: Tee[]; team: boolean; onChange: (c: Partial<DraftPlayer>) => void; onRemove?: () => void }) {
  const { player: p, tee, strokes, worked } = seat;
  const [plus, setPlus] = useState((p.index ?? 0) < 0);
  const setIndex = (v: number | null, minus = plus) => onChange({ index: v === null ? null : minus ? -Math.abs(v) || 0 : Math.abs(v), strokes: null });
  return (
    <>
      <Group>
        <label className="row">
          <span className="row-text">Name</span>
          <input
            className="text"
            value={p.name}
            maxLength={24}
            autoComplete="off"
            autoCapitalize="words"
            enterKeyHint="done"
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </label>
        <div className="row">
          <span className="row-text">Tees</span>
          <TeeSelect label="Tees" tees={tees} tee={tee} onChange={(id) => onChange({ tee: id })} />
        </div>
      </Group>
      {team ? null : (
        <Group title="Handicap" note={note(seat)}>
          <label className="row" htmlFor="index">
            <span className="row-text">
              Handicap index<small>Leave it empty to play without</small>
            </span>
            <NumberInput id="index" label="Handicap index" decimals min={0} max={54} value={p.index === null ? null : Math.abs(p.index)} onChange={(v) => setIndex(v)} />
          </label>
          {p.index !== null && Math.abs(p.index) <= 10 && (
            <Switch
              label="Plus handicap"
              hint="Better than scratch, so they give strokes back"
              value={plus}
              onChange={(v) => {
                setPlus(v);
                setIndex(p.index, v);
              }}
            />
          )}
          <Stepper label="Strokes over 18 holes" value={strokes ?? 0} min={-10} max={72} show={(v) => (strokes === null ? 'None' : sayHandicap(v))} onChange={(v) => onChange({ strokes: v })} />
          {p.strokes !== null && (worked !== null || p.index !== null) && p.strokes !== worked && (
            <button className="row action" onClick={() => onChange({ strokes: null })}>
              {worked === null ? 'Use the handicap index' : `Use ${sayHandicap(worked)}, worked out from the card`}
            </button>
          )}
          {p.strokes !== null && p.index === null && (
            <button className="row action" onClick={() => onChange({ strokes: null })}>
              Play without a handicap
            </button>
          )}
        </Group>
      )}
      {tee.id === NO_CARD && <p className="note">With no scorecard, only strokes are counted. Stableford and handicap strokes need par and stroke index.</p>}
      {onRemove && (
        <Group>
          <button className="row action danger" onClick={onRemove}>
            Take {p.name.trim() || 'this player'} out
          </button>
        </Group>
      )}
    </>
  );
}
const note = ({ player: p, worked, strokes, rough }: Seat): string =>
  p.strokes !== null
    ? 'Unofficial. You typed these strokes yourself.'
    : worked !== null
      ? 'Unofficial. Index × slope ÷ 113, plus the course rating less par.'
      : rough
        ? 'Unofficial, and an estimate: this card has no slope and rating, so the index is used as it is.'
        : strokes === null
          ? 'Any handicap in the app is unofficial.'
          : 'Unofficial.';

/** People who have played on this phone and aren't in this round yet. */
export const Regulars = ({ people, onPick }: { people: Known[]; onPick: (k: Known) => void }) =>
  people.length ? (
    <section className="section">
      <h2 id="regulars">Played before</h2>
      <div className="chips" role="group" aria-labelledby="regulars">
        {people.slice(0, 12).map((k) => (
          <button key={k.name} onClick={() => onPick(k)}>
            {k.name}
          </button>
        ))}
      </div>
    </section>
  ) : null;
