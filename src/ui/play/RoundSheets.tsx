import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usesPartSwings, type Club } from '../../bag/model.ts';
import type { SwingSize } from '../../caddie/calibrate.ts';
import { LIE_NAMES } from '../../caddie/lies.ts';
import { planLine } from '../../caddie/plan.ts';
import { SWING_WORDS } from '../../caddie/words.ts';
import { holeClimb } from '../../course/measure.ts';
import type { Course } from '../../course/mine.ts';
import type { PhotoPack } from '../../course/photo.ts';
import { holeInfo } from '../../course/scorecard.ts';
import { hasSlopes } from '../../course/slope.ts';
import type { Terrain } from '../../course/terrain.ts';
import type { Hole } from '../../course/types.ts';
import { hasEdges } from '../../round/aim.ts';
import { holesLeft, isDone, nextHole, previousHole, shotLength } from '../../round/holes.ts';
import { cardOf, strokesOn } from '../../round/scoring.ts';
import { LIES, type EventBody, type HoleScore, type PenaltyKind, type Player, type RoundHole, type RoundState, type Shot } from '../../round/types.ts';
import { useCompetition } from '../../store/competition.ts';
import { record } from '../../store/rounds.ts';
import { Choice, Icon, type IconName } from '../controls.tsx';
import { Group, Sheet } from '../layout.tsx';
import { GreenCloseUp } from '../map/GreenCloseUp.tsx';
import { HoleDetails } from '../map/HoleDetails.tsx';
import { go } from '../route.ts';
import type { Units } from '../units.ts';
import { BatterySheet } from './Battery.tsx';
import { WhatIsOff } from './Competition.tsx';
import { HoleOverview, type HoleGlance } from './HolePlan.tsx';
import type { Next } from './kept.ts';
import { PENALTIES, sayShot, sayStrokes, whose } from './say.ts';
import { ScoreEntry } from './ScoreEntry.tsx';

export type Open = 'holes' | 'more' | 'battery' | 'plan' | 'shots' | 'score' | 'wentIn' | 'penalty' | 'flag' | 'note' | 'hole' | 'finish' | { shot: string };
export type Place = 'flag' | 'ball' | 'forgotten' | { shot: Shot };

export interface SheetsProps {
  open: Open | null;
  setOpen: (o: Open | null) => void;
  state: RoundState;
  course: Course | null;
  terrain: Terrain | null;
  hole: Hole | null;
  /** What the plan for the hole is made of. Null in a competition, and for a hole that isn't on the map. */
  glance: HoleGlance | null;
  /** The hole being played, as the round has it. */
  rh: RoundHole;
  me: Player;
  shots: Shot[];
  clubs: Club[];
  units: Units;
  photo: PhotoPack | null;
  /** Null when there is no photo to change to. */
  look: 'photo' | 'drawn' | null;
  changeLook: () => void;
  next: Next;
  setNext: (change: Partial<Next>) => void;
  save: (body: EventBody) => Promise<unknown>;
  goTo: (key: string, why?: 'player' | 'skip') => Promise<void>;
  /** The score sheet has closed. */
  scoreDone: (finished: boolean) => void;
  place: (what: Place) => void;
  /** Stroke and distance: the next one is hit from where this one was. */
  again: (shot: Shot) => void;
  search: () => void;
  /** The note for this hole, from this round or an earlier one. */
  wrote: string;
  /** The ball may have been hit again since the last shot marked here. */
  moved: boolean;
  /** Why the phone won't keep the screen on. */
  screenOff: string | null;
  /** The time, how long it has taken and when it will get dark. */
  time: ReactNode;
}

/** Everything on the round screen that slides up from the bottom. */
export function RoundSheets(p: SheetsProps) {
  const { open, setOpen, state, rh } = p;
  // One sheet can lead to another. The first one saying that it has shut mustn't shut the second.
  const latest = useRef(open);
  latest.current = open;
  const shut = (name: 'shot' | Exclude<Open, object>) => () => {
    if ((typeof latest.current === 'object' && latest.current ? 'shot' : latest.current) === name) setOpen(null);
  };
  const shot = typeof open === 'object' && open ? (p.shots.find((s) => s.id === open.shot) ?? null) : null;
  const title = `Hole ${rh.number}`;
  if (open === 'score' || open === 'wentIn') {
    return (
      <ScoreEntry
        last={{ moved: p.moved, wentIn: open === 'wentIn' }}
        state={state}
        hole={rh}
        units={p.units}
        onSave={(player: string, score: HoleScore | null) => record(state.round.id, { kind: 'score', hole: rh.key, player, score })}
        onClose={p.scoreDone}
        action={nextHole(state, rh.key) ? 'Save, next hole' : 'Save'}
      />
    );
  }
  return (
    <>
      <Sheet open={open === 'holes'} onClose={shut('holes')} title="Holes">
        <Holes {...p} />
      </Sheet>
      <Sheet open={open === 'more'} onClose={shut('more')} title={title}>
        <More {...p} />
      </Sheet>
      <Sheet open={open === 'plan' && !!p.glance} onClose={shut('plan')} title={`Plan for hole ${rh.number}`}>
        {p.glance && <HoleOverview {...p.glance} gets={strokesOn(state, p.me.id, rh)} wrote={p.wrote} onNote={() => setOpen('note')} />}
      </Sheet>
      <Sheet open={open === 'shots'} onClose={shut('shots')} title={`Shots on hole ${rh.number}`}>
        <Shots {...p} />
      </Sheet>
      <Sheet open={!!shot} onClose={shut('shot')} title={shot ? `Shot ${p.shots.indexOf(shot) + 1}` : ''}>
        {shot && <EditShot {...p} shot={shot} />}
      </Sheet>
      <Sheet open={open === 'penalty'} onClose={shut('penalty')} title="Penalty or drop">
        <Penalty {...p} />
      </Sheet>
      <Sheet open={open === 'flag'} onClose={shut('flag')} title="Where’s the flag?">
        <Flag {...p} />
      </Sheet>
      <Sheet open={open === 'note'} onClose={shut('note')} title={`Note for hole ${rh.number}`}>
        <Note key={rh.key} {...p} />
      </Sheet>
      <Sheet open={open === 'hole' && !!p.hole} onClose={shut('hole')} title={title}>
        <Details {...p} />
      </Sheet>
      <Sheet open={open === 'battery'} onClose={shut('battery')} title="Battery">
        <BatterySheet state={state} />
      </Sheet>
      <Sheet open={open === 'finish'} onClose={shut('finish')} title="Finish the round?">
        <Finish {...p} />
      </Sheet>
    </>
  );
}

const Action = ({ icon, colour = '#14763b', label, hint, value, onClick }: { icon: IconName; colour?: string; label: string; hint?: string | undefined; value?: string | undefined; onClick: () => void }) => (
  <button className="row" onClick={onClick}>
    <span className="tile" style={{ background: colour }}>
      <Icon name={icon} />
    </span>
    <span className="row-text">
      {label}
      {hint && <small>{hint}</small>}
    </span>
    {value && <span className="row-value">{value}</span>}
  </button>
);

function Holes({ state, me, rh, goTo }: SheetsProps) {
  const back = previousHole(state, rh.key);
  const on = nextHole(state, rh.key);
  return (
    <>
      <div className="hole-grid">
        <div>
          {state.round.holes.map((h) => {
            const score = state.scores[me.id]?.[h.key];
            const says = score ? (score.pickedUp ? 'Up' : String(score.strokes ?? '–')) : state.skipped.includes(h.key) ? 'Skip' : '–';
            return (
              <button
                key={h.key}
                aria-label={`Hole ${h.number}${h.lap === 2 ? ', second time round' : ''}, ${score ? (score.pickedUp ? 'picked up' : `score ${score.strokes ?? 'not known'}`) : state.skipped.includes(h.key) ? 'skipped' : 'no score'}`}
                aria-current={h.key === rh.key || undefined}
                data-done={isDone(state, h.key) || undefined}
                onClick={() => void goTo(h.key)}
              >
                {h.number}
                <small>{says}</small>
              </button>
            );
          })}
        </div>
      </div>
      <div className="two">
        <button className="btn grey" disabled={!back} onClick={() => back && void goTo(back.key)}>
          <Icon name="back" />
          {back ? `Hole ${back.number}` : 'First hole'}
        </button>
        <button className="btn grey" disabled={!on} onClick={() => on && void goTo(on.key)}>
          {on ? `Hole ${on.number}` : 'Last hole'}
          <Icon name="next" />
        </button>
      </div>
      {on && !isDone(state, rh.key) && (
        <button className="btn grey" onClick={() => void goTo(on.key, 'skip')}>
          Skip hole {rh.number}, don’t play it
        </button>
      )}
    </>
  );
}

function More({ state, course, hole, glance, rh, shots, next, setNext, setOpen, place, search, save, look, changeLook, screenOff, time, wrote }: SheetsProps) {
  const { round } = state;
  const last = shots.findLast((s) => !s.dead && !s.provisional);
  return (
    <>
      <Group>
        {last && !round.practice && !isDone(state, rh.key) && (
          <Action icon="check" colour="#c9101a" label="It went in" hint={`Shot ${shots.indexOf(last) + 1}${last.clubName ? `, ${last.clubName},` : ''} finished the hole`} onClick={() => setOpen('wentIn')} />
        )}
        <Action icon="shot" label="Shots on this hole" value={String(shots.length)} onClick={() => setOpen('shots')} />
        <Action icon="card" colour="#b0561c" label="Scorecard" onClick={() => go(`play/${round.id}/card`)} />
        {glance && <Action icon="map" colour="#0a5bd8" label="Plan for this hole" hint={glance.plan ? planLine(glance.plan) : undefined} onClick={() => setOpen('plan')} />}
        {hole && <Action icon="info" colour="#0a5bd8" label="About this hole" hint="Bunkers, water, shape and the green" onClick={() => setOpen('hole')} />}
      </Group>
      <Group title="Trouble">
        <Action icon="search" colour="#8a3ab9" label="Look for a ball" hint="Starts the 3 minutes" onClick={search} />
        <Action
          icon="plus"
          colour="#8a3ab9"
          label={next.provisional ? 'Not a provisional after all' : 'Hit a provisional ball'}
          hint={next.provisional ? 'The next shot you mark counts as usual' : 'The next shot you mark is with it'}
          onClick={() => (setNext({ provisional: !next.provisional }), setOpen(null))}
        />
        <Action icon="warn" colour="#8a3ab9" label="Penalty or drop" onClick={() => setOpen('penalty')} />
        {course && <Action icon="move" colour="#8a3ab9" label="Put my ball on the map" hint="When the GPS is wrong or missing" onClick={() => place('ball')} />}
      </Group>
      <Group>
        <Action icon="edit" colour="#5a5a60" label="Note" hint={wrote || undefined} onClick={() => setOpen('note')} />
        {look && <Action icon="layers" colour="#5a5a60" label={look === 'photo' ? 'Show the drawn map' : 'Show the aerial photo'} onClick={() => (changeLook(), setOpen(null))} />}
        <Action icon="battery" colour="#5a5a60" label="Battery" hint="Save it, or see what the round uses" onClick={() => setOpen('battery')} />
        <Action icon="pause" colour="#5a5a60" label="Pause the round" hint="Turns off the GPS and stops the clock" onClick={() => void save({ kind: 'pause' }).then(() => setOpen(null))} />
        <Action icon="help" colour="#5a5a60" label="Help" onClick={() => go('settings/help')} />
        <Action icon="check" colour="#5a5a60" label="Finish the round" onClick={() => setOpen('finish')} />
      </Group>
      {time}
      {screenOff && (
        <Group title="The screen may turn off">
          <p className="row prose">{screenOff}</p>
        </Group>
      )}
      {round.competition && <WhatIsOff hidden={round.hidden ?? undefined} />}
    </>
  );
}

function Shots({ state, rh, shots, units, setOpen, save, place, course }: SheetsProps) {
  const penalties = state.penalties.filter((p) => p.hole === rh.key);
  // Rule 4.3a: how far each club went in this round is for after it.
  const strict = useCompetition() || state.round.competition;
  if (!shots.length && !penalties.length) return <p className="lead">None marked yet. Stand at your ball and tap Mark shot before you hit it.</p>;
  return (
    <>
      <Group note={`Tap a shot to change it. ${strict ? 'How far each one went shows after the round.' : 'A shot’s length is measured once you mark the next one.'}`}>
        {shots.map((s, i) => {
          const m = strict ? null : shotLength(state, s);
          return (
            <button key={s.id} className="row" onClick={() => setOpen({ shot: s.id })}>
              <b className="shot-no">{i + 1}</b>
              <span className="row-text">
                {sayShot(s)}
                {(s.provisional || s.dead) && <small>{s.provisional ? (s.dead ? 'Provisional, not used' : 'Provisional') : 'Lost'}</small>}
              </span>
              <span className="row-value">{m === null ? '' : units.say(m)}</span>
              <Icon name="next" />
            </button>
          );
        })}
      </Group>
      {penalties.length > 0 && (
        <Group title="Penalties">
          {penalties.map((p) => (
            <div key={p.event} className="row">
              <span className="row-text">
                {PENALTIES[p.why]}
                <small>{sayStrokes(p.strokes)}</small>
              </span>
              <button className="btn small grey" onClick={() => void save({ kind: 'undo', event: p.event })}>
                Take off
              </button>
            </div>
          ))}
        </Group>
      )}
      {course && (
        <button className="btn grey" onClick={() => place('forgotten')}>
          Add a shot I forgot
        </button>
      )}
    </>
  );
}

function EditShot({ shot, clubs, save, setOpen, place, course, state }: SheetsProps & { shot: Shot }) {
  const change = (c: Partial<Omit<Shot, 'id'>>) => void save({ kind: 'shotChange', shot: shot.id, change: c });
  const club = clubs.find((c) => c.id === shot.clubId);
  const sizes: SwingSize[] = club && usesPartSwings(club) ? ['full', 'threeQuarter', 'half'] : [];
  return (
    <>
      <section className="section">
        <h2>Club</h2>
        <div className="picks">
          {clubs
            .filter((c) => c.enabled || c.id === shot.clubId)
            .map((c) => (
              <button key={c.id} aria-pressed={c.id === shot.clubId} onClick={() => change({ clubId: c.id, clubName: c.name, size: c.id === shot.clubId ? shot.size : 'full' })}>
                {c.name}
              </button>
            ))}
        </div>
        {!clubs.length && <p className="note">There are no clubs in your bag yet.</p>}
        {sizes.length > 0 && <Choice label="Swing" value={shot.size ?? 'full'} options={sizes.map((s) => [s, SWING_WORDS[s].replace(' swing', '')] as const)} onChange={(size) => change({ size })} />}
      </section>
      <section className="section">
        <h2>Lie</h2>
        <div className="picks">
          {LIES.map((l) => (
            <button key={l} aria-pressed={l === shot.lie} onClick={() => change({ lie: l, edge: false })}>
              {LIE_NAMES[l]}
            </button>
          ))}
        </div>
      </section>
      <Group>
        {course && <Action icon="move" label="Move it on the map" onClick={() => place({ shot })} />}
        {!shot.dead && !state.shots.some((s) => s.hole === shot.hole && s.provisional && s.id !== shot.id) && (
          <Action
            icon="plus"
            label={shot.provisional ? 'It wasn’t a provisional' : 'It was a provisional'}
            onClick={() => change({ provisional: !shot.provisional })}
          />
        )}
        <Action icon="bin" colour="#c9101a" label="Delete this shot" onClick={() => void save({ kind: 'shotDelete', shot: shot.id }).then(() => setOpen(null))} />
      </Group>
    </>
  );
}

const WHY: [why: PenaltyKind, strokes: number, label: string, hint: string][] = [
  ['water', 1, 'In the water', '1 stroke. Drop, then mark your next shot there.'],
  ['unplayable', 1, 'Unplayable', '1 stroke. Drop, then mark your next shot there.'],
  ['lost', 1, 'Lost ball', '1 stroke. Play again from where you last hit.'],
  ['outOfBounds', 1, 'Out of bounds', '1 stroke. Play again from where you last hit.'],
  ['other', 1, 'Another penalty, 1 stroke', ''],
  ['other', 2, 'Another penalty, 2 strokes', 'Also for a lost ball where the local rule lets you drop on the fairway.'],
];
function Penalty({ rh, save, setOpen, shots, again }: SheetsProps) {
  const last = shots.findLast((s) => !s.dead && !s.provisional);
  const spare = shots.some((s) => s.provisional && !s.dead);
  const add = async (why: PenaltyKind, strokes: number) => {
    await save({ kind: 'penalty', hole: rh.key, why, strokes, at: null });
    if ((why === 'lost' || why === 'outOfBounds') && last && !spare) again(last);
    setOpen(null);
  };
  return (
    <Group note={spare ? 'With a provisional down, a lost ball or one out of bounds makes the provisional your ball.' : 'Undo takes it off again.'}>
      {WHY.map(([why, strokes, label, hint]) => (
        <button key={label} className="row" onClick={() => void add(why, strokes)}>
          <span className="row-text">
            {label}
            {hint && <small>{hint}</small>}
          </span>
        </button>
      ))}
    </Group>
  );
}

function Flag({ state, course, hole, rh, save, setOpen, place }: SheetsProps) {
  const pin = state.pins[rh.key]?.where ?? 'middle';
  const edges = !!course && !!hole && hasEdges(course, hole);
  return (
    <>
      {edges ? (
        <div className="picks three">
          {(['front', 'middle', 'back'] as const).map((where) => (
            <button key={where} aria-pressed={pin === where} onClick={() => void save({ kind: 'pin', hole: rh.key, pin: { where } }).then(() => setOpen(null))}>
              {{ front: 'Front', middle: 'Middle', back: 'Back' }[where]}
            </button>
          ))}
        </div>
      ) : (
        <p className="lead">The edge of this green isn’t mapped, so front and back aren’t known. You can still put the flag on the map.</p>
      )}
      <button className="btn" onClick={() => place('flag')}>
        <Icon name="move" />
        Put it on the map
      </button>
      {pin === 'placed' && !edges && (
        <button className="btn grey" onClick={() => void save({ kind: 'pin', hole: rh.key, pin: { where: 'middle' } }).then(() => setOpen(null))}>
          Back to the middle
        </button>
      )}
    </>
  );
}

function Note({ rh, save, wrote }: SheetsProps) {
  const [text, setText] = useState(wrote);
  // Saved as they type, a moment behind, and again on the way out.
  const saved = useRef(text);
  const latest = useRef(text);
  latest.current = text;
  const keep = () => {
    if (latest.current === saved.current) return;
    saved.current = latest.current;
    void save({ kind: 'note', hole: rh.key, text: latest.current });
  };
  useEffect(() => {
    const t = window.setTimeout(keep, 800);
    return () => window.clearTimeout(t);
  }, [text]);
  useEffect(() => {
    document.addEventListener('visibilitychange', keep);
    return () => {
      document.removeEventListener('visibilitychange', keep);
      keep();
    };
  }, []);
  return (
    <>
      <textarea className="note-box" aria-label={`Note for hole ${rh.number}`} rows={5} maxLength={1000} placeholder="Such as: aim left of the bunker" value={text} onChange={(e) => setText(e.target.value)} />
      <p className="note">It shows again when you next play this hole.</p>
    </>
  );
}

function Details({ course, hole, rh, me, state, terrain, photo, units }: SheetsProps) {
  if (!course || !hole) return null;
  return (
    <HoleDetails course={course} hole={hole} info={holeInfo(course, hole.id, cardOf(state.round, me.id), rh.lap)} climbM={holeClimb(course.pack, hole, terrain)} photo={photo} units={units}>
      {!course.heightsHidden && hasSlopes(course) && (
        <section className="section">
          <h2>Slope of the green</h2>
          <GreenCloseUp course={course} terrain={terrain} hole={hole.id} units={units} />
        </section>
      )}
    </HoleDetails>
  );
}

function Finish({ state, me, save, setOpen, goTo }: SheetsProps) {
  const left = holesLeft(state);
  return (
    <>
      <p className="lead">
        {left.length ? `${left.length === 1 ? 'One hole has' : `${left.length} holes have`} no score for ${whose(state.round, me)}. Tap one to fill it in, or finish anyway.` : 'Every hole has a score.'}{' '}
        {state.round.competition ? 'Club advice and heights come back on. If you carry on playing after that, the round will say so.' : 'You can come back to it afterwards.'}
      </p>
      {left.length > 0 && (
        <div className="hole-grid">
          <div>
            {left.map((h) => (
              <button key={h.key} aria-label={`Hole ${h.number}, no score`} onClick={() => void goTo(h.key).then(() => setOpen('score'))}>
                {h.number}
                <small>–</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <button className="btn" onClick={() => void save({ kind: 'finish' })}>
        Finish the round
      </button>
      <button className="btn grey" onClick={() => setOpen(null)}>
        Keep playing
      </button>
    </>
  );
}

