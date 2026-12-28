import { useMemo, useState } from 'react';
import type { Course } from '../../course/mine.ts';
import { sayStrokes } from '../../round/scoreWords.ts';
import { FORMAT_NAMES, formatNeeds, known, type Known } from '../../round/setup.ts';
import { FORMATS, type RoundEvent, type RoundState } from '../../round/types.ts';
import { newId } from '../../store/db.ts';
import { record, useRounds } from '../../store/rounds.ts';
import { Icon, NumberInput, Select, Switch } from '../controls.tsx';
import { BackButton, Group, Screen, Sheet } from '../layout.tsx';
import { back } from '../route.ts';
import { toast } from '../toast.tsx';
import { changeTo, draftOf, everyone, settleRound } from './change.ts';
import type { Draft, DraftPlayer } from './draft.ts';
import { PlayerSheet, Regulars } from './PlayerSheet.tsx';

/** Putting right a handicap, a name, the tees or the format after the round has begun. Scores already in stay as they are. */
export function ChangeRound({ course, state, events, to }: { course: Course; state: RoundState; events: RoundEvent[]; to: string }) {
  const { round } = state;
  const rounds = useRounds();
  // From other rounds only, or a name just put right would be offered again the way it was.
  const people = useMemo(() => known((rounds ?? []).filter((r) => !r.practice && r.id !== round.id), course.id), [rounds, course.id, round.id]);
  const [d, setDraft] = useState<Draft>(() => draftOf(course, round));
  const [editing, setEditing] = useState<string | null>(null);
  const set = (change: Partial<Draft>) => setDraft((was) => ({ ...was, ...change }));
  const setPlayer = (id: string, change: Partial<DraftPlayer>) => set({ players: d.players.map((p) => (p.id === id ? { ...p, ...change } : p)) });

  const s = settleRound(course, round, d, people);
  const team = d.format === 'ambrose';
  const first = d.players[0]!;
  const open = s.seats.find((x) => x.player.id === editing);
  const spare = people.filter((k) => !k.me && !d.players.some((p) => p.name.trim().toLowerCase() === k.name.trim().toLowerCase()));
  const change = changeTo(course, round, d, people, everyone(rounds?.find((r) => r.id === round.id) ?? round, events));
  const add = (k?: Known) => {
    const id = newId();
    set({ players: [...d.players, { id, name: k?.name ?? `Player ${d.players.length + 1}`, me: false, tee: null, index: k?.handicapIndex ?? null, strokes: k && k.handicapIndex === null ? k.courseHandicap : null }] });
    setEditing(k ? null : id);
  };
  const save = async () => {
    try {
      if (change) await record(round.id, { kind: 'setup', change });
      back(to);
    } catch {
      toast('That didn’t save. Try again.');
    }
  };
  return (
    <Screen title="Players and format" pushed split left={<BackButton to={to}>Card</BackButton>}>
      <Group title="Game" note={formatNeeds(d.format, d.players.length) ?? undefined}>
        <div className="row">
          <span className="row-text">Format</span>
          <Select label="Format" value={d.format} options={FORMATS.map((f) => [f, FORMAT_NAMES[f]] as const)} onChange={(format) => set({ format })} />
        </div>
        <Switch label="Count handicaps" value={d.net} onChange={(net) => set({ net })} />
        {team && d.net && (
          <label className="row" htmlFor="team-handicap">
            <span className="row-text">
              Team handicap<small>For this round, as the club works it out</small>
            </span>
            <NumberInput id="team-handicap" label="Team handicap" decimals min={0} max={72} value={first.strokes} onChange={(strokes) => setPlayer(first.id, { strokes })} />
          </label>
        )}
      </Group>
      <div className="far">
        <Group title={team ? 'Team' : 'Players'}>
          {s.seats.map((x) => (
            <button key={x.player.id} className="row" onClick={() => setEditing(x.player.id)}>
              <span className="row-text">
                {x.player.name.trim() || 'No name'}
                <small>{[x.tee.label, d.net && !team && sayStrokes(x.strokes)].filter(Boolean).join(' · ')}</small>
              </span>
              <span className="row-value">Change</span>
              <Icon name="next" />
            </button>
          ))}
          {d.players.length < 4 && (
            <button className="row action" onClick={() => (spare.length ? setEditing('new') : add())}>
              Add a player
            </button>
          )}
        </Group>
        <div className="finish">
          <button className="btn" disabled={!change} onClick={() => void save()}>
            Save changes
          </button>
          <p className="note">Scores and shots stay as they are.</p>
        </div>
      </div>
      <Sheet open={!!open || editing === 'new'} onClose={() => setEditing(null)} title={!open ? 'Add a player' : open.player.me ? 'You' : 'Player'}>
        {open ? (
          <PlayerSheet
            key={open.player.id}
            seat={open}
            tees={s.tees}
            team={team}
            onChange={(c) => setPlayer(open.player.id, c)}
            {...(!open.player.me && {
              onRemove: () => {
                set({ players: d.players.filter((p) => p.id !== open.player.id) });
                setEditing(null);
              },
            })}
          />
        ) : (
          <>
            <Regulars people={spare} onPick={add} />
            <button className="btn grey" onClick={() => add()}>
              Someone new
            </button>
          </>
        )}
      </Sheet>
    </Screen>
  );
}
