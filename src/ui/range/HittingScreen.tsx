import { useRef, useState } from 'react';
import { usesPartSwings, type Bag, type Club } from '../../bag/model.ts';
import type { SwingSize } from '../../caddie/calibrate.ts';
import { numbersOf, sameSwing, type ClubNumbers } from '../../range/numbers.ts';
import type { RangeSession, Side } from '../../range/types.ts';
import { allowedWords, ballWords, count, soFar, swingName } from '../../range/words.ts';
import { addBall, changeRange, deleteSession, takeLast } from '../../store/ranges.ts';
import { announce } from '../announce.tsx';
import { bounced } from '../bounce.ts';
import { Icon } from '../controls.tsx';
import { BackButton, Group, Sheet } from '../layout.tsx';
import { useWakeLock } from '../play/wakelock.ts';
import { swap } from '../route.ts';
import { toast } from '../toast.tsx';
import type { Units } from '../units.ts';
import { buzz } from '../voice.ts';
import { BallsSheet, ClubStrip, DaySheet, RangeGaps, RangeNote } from './parts.tsx';

interface Now {
  session: string;
  clubId: string | null;
  size: SwingSize;
  /** The distance so far, as typed. */
  typed: string;
  /** It came in one go, from a round number or an undone ball, so the next digit starts a new one. */
  whole: boolean;
}
const KEY = 'golf-caddie-range-now';
/** What isn't saved with a ball yet, and mustn't go with a reload either. */
function useNow(session: string): [Now, (change: Partial<Now>) => void] {
  const [now, setNow] = useState<Now>(() => {
    const fresh: Now = { session, clubId: null, size: 'full', typed: '', whole: false };
    try {
      const was = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Now | null;
      return was?.session === session ? { ...fresh, ...was } : fresh;
    } catch {
      return fresh;
    }
  });
  const latest = useRef(now);
  return [
    now,
    (change) => {
      latest.current = { ...latest.current, ...change };
      setNow(latest.current);
      try {
        localStorage.setItem(KEY, JSON.stringify(latest.current));
      } catch {
        // No room. It is only half a ball.
      }
    },
  ];
}

const hits = (c: Club): boolean => c.kind !== 'putter';
const MAX_FAR = 450;

/** One hand and a glove: how far on the big keys, then which side, and it is saved. */
export function HittingScreen({ s, bag, clubs, units: u }: { s: RangeSession; bag: Bag | null; clubs: Club[]; units: Units }) {
  const [now, setNow] = useNow(s.id);
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState(false);
  const [show, setShow] = useState<ClubNumbers | 'all' | null>(null);
  const busy = useRef(false);
  useWakeLock(true);

  const all = numbersOf(s.shots);
  const last = s.shots.at(-1);
  const list = clubs.filter(hits);
  const has = (id: string | null | undefined) => list.find((c) => c.id === id);
  const club = has(now.clubId) ?? has(last?.clubId) ?? list.find((c) => c.name === '7-iron') ?? list[0];
  const size: SwingSize = has(now.clubId) ? now.size : club && last?.clubId === club.id ? last.size : 'full';
  const swing = club && { clubId: club.id, clubName: club.name, size };
  const n = (swing && all.find((x) => sameSwing(x, swing))) ?? null;

  const far = Number(now.typed);
  const ready = far >= 1 && far <= MAX_FAR && !!swing;
  const usual = club && (size === 'full' ? club.carry : club[size]);
  // Round numbers near where this club usually lands, which is as fine as most people can see. They stay put, or one would be tapped by mistake.
  const expect = (usual?.metres ?? 0) * (1 - s.ballShare);
  const middle = n && n.good >= 3 && Math.abs((n.middleM ?? expect) - expect) > 10 ? n.middleM! : expect;
  const near = middle > 0 ? [-10, -5, 0, 5, 10].map((d) => Math.round(u.show(middle) / 5) * 5 + d).filter((d) => d > 0) : [];

  const type = (typed: string, whole = false) => setNow({ typed, whole });
  const key = (digit: string) => type(((now.whole ? '' : now.typed) + digit).replace(/^0+/, '').slice(0, 3));
  const save = async (e: React.MouseEvent, how: { side?: Side; mishit?: boolean }) => {
    if (!swing || busy.current || bounced(e)) return;
    busy.current = true;
    const { typed } = now;
    const ball = { ...swing, carryM: ready ? u.metres(far) : 0, rightM: null, mishit: false, ...how };
    setNow({ typed: '', whole: false, clubId: swing.clubId, size });
    try {
      await addBall(s.id, ball);
      buzz();
      announce(`Ball ${s.shots.length + 1} saved. ${ballWords({ ...ball, id: '', at: 0 }, u)}`);
    } catch {
      setNow({ typed });
      toast('That ball didn’t save. Try again.');
    } finally {
      busy.current = false;
    }
  };
  /** Its number goes back on the keys, so a wrong side is one more tap to put right. */
  const undo = async (e: React.MouseEvent) => {
    if (busy.current || bounced(e)) return;
    busy.current = true;
    try {
      const b = await takeLast(s.id);
      if (!b) return;
      setNow({ typed: b.carryM > 0 ? String(u.show(b.carryM)) : '', whole: true, clubId: b.clubId, size: b.size });
      announce(`Ball taken out. ${ballWords(b, u)}`);
    } catch {
      toast('That didn’t save. Try again.');
    } finally {
      busy.current = false;
    }
  };
  const finish = async () => {
    if (s.shots.length || s.note) return void (await changeRange(s.id, { set: { finishedAt: Date.now() } }).catch(() => toast('That didn’t save. Try again.')));
    await deleteSession(s.id);
    swap('bag/range');
    toast('No balls, so there’s nothing to keep.');
  };
  const sizes = (c: Club): SwingSize[] => ['full', ...(usesPartSwings(c) ? (['threeQuarter', 'half'] as const).filter((x) => c[x]) : [])];
  const pick = (c: Club, z: SwingSize) => {
    setNow({ clubId: c.id, size: z });
    setPicking(false);
    announce(swingName({ clubName: c.name, size: z }));
  };
  const chip = (c: Club, z: SwingSize) => {
    const balls = all.find((x) => sameSwing(x, { clubId: c.id, size: z }))?.balls.length;
    return (
      <button key={`${c.id} ${z}`} aria-pressed={c.id === club?.id && z === size} onClick={() => pick(c, z)}>
        <span>
          {c.name}
          {z !== 'full' && ` ${z === 'half' ? 'half' : '¾'}`}
          {!!balls && <small>{count(balls, 'ball')}</small>}
        </span>
      </button>
    );
  };
  const chips = (which: Club[]) => <div className="chips tall range-clubs">{which.flatMap((c) => sizes(c).map((z) => chip(c, z)))}</div>;
  const away = list.filter((c) => !c.enabled);

  return (
    <>
      <header className="nav solid titled">
        <div>
          <div>
            <BackButton to="bag/range" />
          </div>
          <span aria-hidden>{s.shots.length ? count(s.shots.length, 'ball') : 'At the range'}</span>
          <div>
            <button className="nav-btn" onClick={() => void finish()}>
              Finish
            </button>
          </div>
        </div>
      </header>
      <main className="page split range">
        <h1 className="sr" tabIndex={-1}>
          At the range
        </h1>
        {swing ? (
          <section className="range-hit" aria-label="Write down a ball">
            <div className="sign range-board">
              <button className="range-club" aria-label={`${swingName(swing)}. Change club`} onClick={() => setPicking(true)}>
                <span className="sign-club" style={{ '--chars': swing.clubName.length } as React.CSSProperties}>
                  {swing.clubName}
                </span>
                <small>
                  {size !== 'full' && `${size === 'half' ? 'Half' : '¾'} swing. `}Change club <Icon name="updown" />
                </small>
              </button>
              <p className="range-far" aria-live="off">
                <b className={now.typed ? '' : 'none'}>{now.typed || '–'}</b> {u.short}
              </p>
              <p className="range-story">{soFar(n, u)}</p>
              <p className="range-last">{far > MAX_FAR ? `Nobody hits it ${far}\u00a0${u.short}. Check the number.` : last ? `Last ball ${ballWords(last, u)}.` : 'Type how far, then tap which side.'}</p>
            </div>
            <div className="range-keys" role="group" aria-label={`How far it landed, ${u.long}`}>
              {near.map((d) => (
                <button key={`near ${d}`} className="near" aria-label={`About ${d}`} aria-pressed={now.typed === String(d)} onClick={() => type(String(d), true)}>
                  {d}
                </button>
              ))}
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => (
                <button key={k} className={`digit k${k}`} onClick={() => key(k)}>
                  {k}
                </button>
              ))}
              <button className="digit side-key" disabled={!now.typed} onClick={() => type('')}>
                Clear
              </button>
              <button className="digit" onClick={() => key('0')}>
                0
              </button>
              <button className="digit side-key" aria-label="Delete the last digit" disabled={!now.typed} onClick={() => type(now.typed.slice(0, -1))}>
                <Icon name="rub" />
              </button>
            </div>
            <div className="range-side">
              {(
                [
                  ['left', 'Left', 'back'],
                  ['straight', 'Straight', 'up'],
                  ['right', 'Right', 'next'],
                ] as const
              ).map(([side, text, icon]) => (
                <button key={side} disabled={!ready} onClick={(e) => void save(e, { side })}>
                  <Icon name={icon} />
                  {text}
                </button>
              ))}
              <button className="plain" onClick={(e) => void save(e, { mishit: true })}>
                Mishit
              </button>
              <button className="plain" disabled={!ready} onClick={(e) => void save(e, {})}>
                Just save
              </button>
              <button className="plain" disabled={!last} onClick={(e) => void undo(e)}>
                <Icon name="undo" />
                Undo
              </button>
            </div>
          </section>
        ) : (
          <p className="lead">There are no clubs in this bag to hit. Add one under My bag first.</p>
        )}
        <div className="far">
          {n && (
            <Group title={swingName(n)}>
              <ClubStrip n={n} units={u} />
            </Group>
          )}
          {all.length > 0 && <RangeGaps all={all} units={u} onPick={setShow} />}
          <Group title="This session">
            <button className="row" onClick={() => setDay(true)}>
              <span className="row-text">Balls and weather</span>
              <span className="row-value">{allowedWords(s, u)}</span>
              <Icon name="next" />
            </button>
            {s.shots.length > 0 && (
              <button className="row" onClick={() => setShow('all')}>
                <span className="row-text">Every ball</span>
                <span className="row-value">{s.shots.length}</span>
                <Icon name="next" />
              </button>
            )}
            <div className="row stack">
              <RangeNote s={s} />
            </div>
          </Group>
        </div>
      </main>
      <Sheet open={picking} onClose={() => setPicking(false)} title="Which club?" close="Close">
        {chips(list.filter((c) => c.enabled))}
        {away.length > 0 && (
          <section className="section">
            <h2>Not in the bag</h2>
            {chips(away)}
          </section>
        )}
      </Sheet>
      <BallsSheet s={s} all={all} show={show} clubs={clubs} units={u} onClose={() => setShow(null)} />
      <DaySheet open={day} onClose={() => setDay(false)} s={s} bag={bag} units={u} />
    </>
  );
}
