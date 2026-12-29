/** The drawings, and the sheets for changing what was written down. */
import { useEffect, useRef, useState } from 'react';
import { shortName, type Bag, type Club } from '../../bag/model.ts';
import { windParts, windWords } from '../../caddie/wind.ts';
import { sameSwing, type ClubNumbers } from '../../range/numbers.ts';
import { BALL_SHARE, MAX_BALL_SHARE, sideOf, type Details } from '../../range/session.ts';
import type { RangeSession, RangeShot, Side } from '../../range/types.ts';
import { ballWords, clubStory, swingName, windFrom } from '../../range/words.ts';
import { changeBall, changeRange, takeOut } from '../../store/ranges.ts';
import { Choice, Estimate, Icon, NumberInput, Select, Stepper, Switch } from '../controls.tsx';
import { useWidth } from '../FlightChart.tsx';
import { Group, Sheet } from '../layout.tsx';
import { toast } from '../toast.tsx';
import type { Units } from '../units.ts';
import { WindDial } from '../WindDial.tsx';

const failed = (what: string) => () => toast(`${what} didn’t save. Try again.`);

// ---- One club ----

const LANES: [Side | null, string][] = [['left', 'Left'], ['straight', 'Straight'], ['right', 'Right'], [null, 'Not said']];
const LANE = 30;
const NAMES = 70;

/** Every ball with one swing, by how far and which side. The band is where about two in three landed. */
export function ClubStrip({ n, units: u }: { n: ClubNumbers; units: Units }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const story = clubStory(n, u);
  // One topped ball would squash all the good ones into a corner, so a mishit well away from them is left to the words.
  const near = (b: RangeShot) => n.shortestM === null || (b.carryM > n.shortestM - 15 && b.carryM < n.longestM! + 15);
  const drawn = n.balls.filter((b) => b.carryM > 0 && (!b.mishit || near(b)));
  const lanes = LANES.filter(([side]) => side !== null || drawn.some((b) => sideOf(b) === null)).filter(([side], _, all) => side === null || all.length < 4 || drawn.some((b) => sideOf(b) !== null));
  const plain = lanes.length === 1;
  const left = plain ? 14 : NAMES;
  const far = drawn.map((b) => u.show(b.carryM));
  const step = Math.max(...far) - Math.min(...far) > 60 ? 20 : 10;
  const from = Math.floor((Math.min(...far) - 2) / step) * step;
  const to = Math.max(from + 2 * step, Math.ceil((Math.max(...far) + 2) / step) * step);
  const x = (m: number) => left + ((u.show(m) - from) / (to - from)) * (width - left - 16);
  const floor = lanes.length * LANE + 4;
  const ticks = Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step).filter((_, i, all) => all.length < 8 || i % 2 === 0);
  return (
    <figure className="chart range-strip">
      {drawn.length > 0 && (
        <div ref={ref} style={{ height: floor + 24 }}>
          {width > 0 && (
            <svg width={width} height={floor + 24} role="img" aria-label={`${swingName(n)}. ${story}`}>
              {n.middleM !== null && n.scatterM !== null && (
                <rect className="range-band" x={x(Math.max(u.metres(from), n.middleM - n.scatterM))} width={Math.max(2, x(Math.min(u.metres(to), n.middleM + n.scatterM)) - x(Math.max(u.metres(from), n.middleM - n.scatterM)))} y={2} height={floor - 2} rx="6" />
              )}
              {ticks.map((t) => (
                <g key={t}>
                  <line className="grid" x1={x(u.metres(t))} x2={x(u.metres(t))} y1={2} y2={floor} />
                  <text className="tick" x={x(u.metres(t))} y={floor + 17} textAnchor="middle">
                    {t}
                  </text>
                </g>
              ))}
              {lanes.map(([side, name], i) => (
                <g key={name}>
                  {!plain && (
                    <text className="range-lane" x={0} y={i * LANE + LANE / 2 + 7}>
                      {name}
                    </text>
                  )}
                  {i > 0 && <line className="grid" x1={0} x2={width} y1={i * LANE + 2} y2={i * LANE + 2} />}
                  {drawn
                    .filter((b) => sideOf(b) === side)
                    .map((b, k) => {
                      const [cx, cy] = [x(b.carryM), i * LANE + LANE / 2 + 2 + ((k % 3) - 1) * 5];
                      return b.mishit ? <path key={b.id} className="range-miss" d={`M${cx - 4} ${cy - 4}l8 8M${cx + 4} ${cy - 4}l-8 8`} /> : <circle key={b.id} className="range-ball" cx={cx} cy={cy} r="5" />;
                    })}
                </g>
              ))}
              {n.middleM !== null && <line className="range-middle" x1={x(n.middleM)} x2={x(n.middleM)} y1={0} y2={floor} />}
            </svg>
          )}
        </div>
      )}
      <figcaption>{story}</figcaption>
    </figure>
  );
}

// ---- Every club ----

const label = (n: ClubNumbers): string => shortName({ name: n.clubName }) + { full: '', threeQuarter: '¾', half: '½' }[n.size];

/** As typed. Needs a middle for each club, so those with too few balls wait underneath in words. */
export function RangeGaps({ all, units: u, onPick }: { all: ClubNumbers[]; units: Units; onPick: (n: ClubNumbers) => void }) {
  const rows = all.filter((n) => n.middleM !== null);
  const few = all.filter((n) => n.middleM === null);
  const lo = Math.min(...rows.map((n) => n.shortestM!));
  const hi = Math.max(...rows.map((n) => n.longestM!));
  const from = Math.max(0, Math.floor((u.show(lo) - 4) / 10) * 10);
  const to = Math.ceil((u.show(hi) + 4) / 10) * 10;
  const at = (m: number) => `${Math.max(0, Math.min(100, ((u.show(m) - from) / (to - from || 1)) * 100))}%`;
  return (
    <Group title="Gaps so far" note={`As they landed at the range, ${u.long}. Tap a club for its balls.`} className="range-gaps">
      {rows.length > 0 && (
        <>
          <ul className="legend">
            <li><i className="dot" /> Middle ball</li>
            {rows.some((n) => n.scatterM !== null) && <li><i className="bar" /> Two in three</li>}
          </ul>
          <div className="gaps">
            {rows.map((n, i) => {
              const next = rows[i + 1];
              const gap = next && n.middleM! - next.middleM!;
              return (
                <div key={`${n.clubId} ${n.size}`}>
                  <button className="gap-row" aria-label={`${swingName(n)}. ${clubStory(n, u)}`} onClick={() => onPick(n)}>
                    <span>{label(n)}</span>
                    <div>
                      {n.scatterM !== null && <i className="bar" style={{ left: at(n.middleM! - n.scatterM), right: `calc(100% - ${at(n.middleM! + n.scatterM)})` }} />}
                      <i className="dot" style={{ left: at(n.middleM!) }} />
                    </div>
                    <b>{u.show(n.middleM!)}</b>
                  </button>
                  {gap !== undefined && (
                    <p className="gap-note">
                      <b>{u.say(gap)}</b> {gap < 5 ? 'apart, nearly the same club' : 'apart'}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
      {few.map((n) => (
        <button key={`${n.clubId} ${n.size}`} className="row" onClick={() => onPick(n)}>
          <span className="row-text">
            {swingName(n)}
            <small>{clubStory(n, u)}</small>
          </span>
          <Icon name="next" />
        </button>
      ))}
    </Group>
  );
}

// ---- Balls, to look back at and put right ----

export function BallsSheet({ s, all, show, clubs, units: u, onClose }: { s: RangeSession; all: ClubNumbers[]; /** One swing, or every one. Null when shut. */ show: ClubNumbers | 'all' | null; clubs: Club[]; units: Units; onClose: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const n = show === 'all' || !show ? null : (all.find((x) => sameSwing(x, show)) ?? null);
  const balls = show === 'all' ? s.shots : (n?.balls ?? []);
  const ball = s.shots.find((b) => b.id === editing);
  const close = () => {
    setEditing(null);
    onClose();
  };
  const number = (b: RangeShot) => s.shots.indexOf(b) + 1;
  return (
    <Sheet open={show !== null} onClose={close} title={ball ? `Ball ${number(ball)}` : n ? swingName(n) : show === 'all' ? 'Every ball' : 'Balls'} close={ball ? 'Cancel' : undefined}>
      {ball ? (
        <EditBall key={ball.id} s={s} ball={ball} clubs={clubs} units={u} onDone={close} />
      ) : (
        <>
          {n && (
            <Group>
              <ClubStrip n={n} units={u} />
            </Group>
          )}
          {balls.length ? (
            <Group title={n ? 'Its balls, newest first' : 'Newest first'} note="Tap one to put it right or take it out.">
              {[...balls].reverse().map((b) => (
                <button key={b.id} className="row" onClick={() => setEditing(b.id)}>
                  <span className="range-n">{number(b)}</span>
                  <span className="row-text">
                    {ballWords(b, u)}
                    {!n && <small>{swingName(b)}</small>}
                  </span>
                  <Icon name="next" />
                </button>
              ))}
            </Group>
          ) : (
            <p className="lead">No balls here any more.</p>
          )}
        </>
      )}
    </Sheet>
  );
}

function EditBall({ s, ball, clubs, units: u, onDone }: { s: RangeSession; ball: RangeShot; clubs: Club[]; units: Units; onDone: () => void }) {
  const [far, setFar] = useState<number | null>(ball.carryM > 0 ? u.show(ball.carryM) : null);
  const [side, setSide] = useState<Side | 'none'>(sideOf(ball) ?? 'none');
  const [off, setOff] = useState<number | null>(ball.rightM ? u.show(Math.abs(ball.rightM)) : null);
  const [mishit, setMishit] = useState(ball.mishit);
  const [clubId, setClub] = useState(ball.clubId);
  const club = clubs.find((c) => c.id === clubId);
  const gone = clubs.some((c) => c.id === ball.clubId) ? [] : [[ball.clubId, ball.clubName] as const];
  const wide = off && side !== 'none' && side !== 'straight' ? u.metres(off) * (side === 'left' ? -1 : 1) : null;
  const save = async () => {
    const undo = await changeBall(s.id, ball, {
      // A number that wasn't touched keeps its decimals.
      carryM: far === null ? 0 : ball.carryM > 0 && far === u.show(ball.carryM) ? ball.carryM : u.metres(far),
      rightM: wide,
      side: wide !== null || side === 'none' ? undefined : side,
      mishit,
      // A part swing belongs to its club.
      ...(clubId !== ball.clubId && club && { clubId, clubName: club.name, size: 'full' as const }),
    });
    onDone();
    toast('Ball changed.', { label: 'Undo', run: () => void undo().catch(failed('That')) });
  };
  const remove = async () => {
    const undo = await takeOut(s.id, ball);
    onDone();
    toast('Ball taken out.', { label: 'Undo', run: () => void undo().catch(failed('That')) });
  };
  return (
    <>
      <Group>
        <div className="row">
          <label className="row-text" htmlFor="ball-far">
            Landed at
          </label>
          <NumberInput id="ball-far" label="Landed at" min={1} max={450} value={far} onChange={setFar} />
          <span className="unit">{u.short}</span>
        </div>
        <Switch label="Mishit" hint="Left out of the averages" value={mishit} onChange={setMishit} />
        <div className="row stack">
          <Choice label="Which side" value={side} options={[['left', 'Left'], ['straight', 'Straight'], ['right', 'Right'], ['none', 'Not said']]} onChange={setSide} />
        </div>
        {(side === 'left' || side === 'right') && (
          <div className="row">
            <label className="row-text" htmlFor="ball-off">
              How far {side}
              <small>If you know it</small>
            </label>
            <NumberInput id="ball-off" label={`How far ${side}`} min={1} max={200} value={off} onChange={setOff} />
            <span className="unit">{u.short}</span>
          </div>
        )}
        <div className="row">
          <span className="row-text">Club</span>
          <Select label="Club" value={clubId} options={[...gone, ...clubs.filter((c) => c.kind !== 'putter').map((c) => [c.id, c.name] as const)]} onChange={setClub} />
        </div>
      </Group>
      <button className="btn" disabled={far === null && !mishit} onClick={() => void save().catch(failed('That ball'))}>
        Save
      </button>
      <button className="btn grey danger" onClick={() => void remove().catch(failed('That'))}>
        Take this ball out
      </button>
    </>
  );
}

// ---- The balls and the day ----

export function DaySheet({ open, onClose, s, bag, units: u }: { open: boolean; onClose: () => void; s: RangeSession; bag: Bag | null; units: Units }) {
  return (
    <Sheet open={open} onClose={onClose} title="Balls and weather">
      <Day s={s} bag={bag} units={u} />
    </Sheet>
  );
}
function Day({ s, bag, units: u }: { s: RangeSession; bag: Bag | null; units: Units }) {
  // Its own copy, so that holding a button down isn't slowed by saving. Each step is saved all the same.
  const [d, setD] = useState<Pick<Details, 'ballShare' | 'tempC' | 'altitudeM' | 'wind'>>({ ballShare: s.ballShare, tempC: s.tempC, altitudeM: s.altitudeM, wind: s.wind });
  const set = (change: Partial<typeof d>) => {
    setD((was) => ({ ...was, ...change }));
    void changeRange(s.id, { set: change }).catch(failed('That'));
  };
  const [first] = useState(() => (s.wind ? windFrom(s.wind) : ([0, 0] as const)));
  const [from, setFrom] = useState<number>(first[1]);
  const kmh = d.wind ? windFrom(d.wind)[0] : 0;
  const blow = (speed: number, deg: number) => {
    setFrom(deg);
    const w = windParts(speed, deg);
    set({ wind: speed ? { helpKmh: w.along * 3.6, acrossKmh: w.across * 3.6 } : null });
  };
  const unset = <span className="range-unset">Not set</span>;
  return (
    <>
      <Group
        note={
          <>
            Range balls don’t carry as far as good ones. Published tests found 2 to 6% less for ordinary ones, and more for limited-flight ones. {Math.round(BALL_SHARE * 100)}% is our estimate until you change it. Set it to 0 if you hit your own balls, or if the
            range’s screen already allows for it.
          </>
        }
      >
        <Stepper label="Range balls fly short by" value={Math.round(d.ballShare * 100)} min={0} max={MAX_BALL_SHARE * 100} unit="%" onChange={(v) => set({ ballShare: v / 100 })} />
        {d.ballShare === BALL_SHARE && (
          <p className="row note">
            <Estimate />
          </p>
        )}
      </Group>
      <Group title="The day" note="All of it is optional. What you set is taken back out before a distance goes in your bag, so a windy day doesn’t change your numbers.">
        <Stepper label="Wind" value={kmh} step={5} min={0} max={90} unit="km/h" onChange={(v) => blow(v, from)} />
        <div className="row wind">
          <WindDial speed={kmh} from={from} onChange={(deg) => blow(kmh || 10, deg)} />
          <p>
            {kmh > 0 && <b>{windWords(kmh, from).replace(/^./, (c) => c.toUpperCase())}</b>}
            <span className={kmh > 0 ? 'how' : ''}>Tap the ring where the wind comes from. The flag is where you’re hitting.</span>
          </p>
        </div>
        <Stepper label="Temperature" value={d.tempC ?? bag?.measuredTempC ?? 15} min={-5} max={45} show={(v) => (d.tempC === null ? unset : `${v}°`)} onChange={(tempC) => set({ tempC })} />
        <Stepper
          label="Height above sea level"
          value={u.show(d.altitudeM ?? bag?.measuredAltitudeM ?? 0)}
          step={50}
          min={0}
          max={u.show(2000)}
          show={(v) => (d.altitudeM === null ? unset : `${v}\u00a0${u.short}`)}
          onChange={(v) => set({ altitudeM: u.metres(v) })}
        />
        {(d.wind || d.tempC !== null || d.altitudeM !== null) && (
          <button className="row action" onClick={() => set({ wind: null, tempC: null, altitudeM: null })}>
            Clear the day
          </button>
        )}
      </Group>
    </>
  );
}

/** Saved as they type, a moment behind, and again on the way out. */
export function RangeNote({ s }: { s: RangeSession }) {
  const [text, setText] = useState(s.note);
  const saved = useRef(text);
  const latest = useRef(text);
  latest.current = text;
  const keep = () => {
    if (latest.current === saved.current) return;
    saved.current = latest.current;
    void changeRange(s.id, { set: { note: latest.current } }).catch(failed('Your note'));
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
  return <textarea className="range-note" aria-label="Note" rows={3} maxLength={2000} placeholder="Such as: new grip, ball further back" value={text} onChange={(e) => setText(e.target.value)} />;
}
