import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Bag, Club, Settings } from '../bag/model.ts';
import type { Answer, Conditions, Option, PlaysLike, Result } from '../caddie/calculator.ts';
import { aimWords, finishWords, reasonWords, SWING_WORDS } from '../caddie/words.ts';
import { windWords } from '../caddie/wind.ts';
import { useAsk } from '../worker/client.ts';
import { announce } from './announce.tsx';
import { Choice, Estimate, Icon, Stepper } from './controls.tsx';
import { FlightChart } from './FlightChart.tsx';
import { Group, Sheet } from './layout.tsx';
import type { Units } from './units.ts';
import { WindDial } from './WindDial.tsx';

export const FIRST_SHOT: Conditions = {
  distance: 135,
  height: 0,
  windKmh: 0,
  windFromDeg: 0,
  tempC: 15,
  altitudeM: 0,
  firmness: 'normal',
  from: 'ground',
  aimFor: 'stop',
  windGrowsWithHeight: false,
};

/**
 * What was last typed, kept through a reload or the app being closed. This is in localStorage and
 * not the database because it is written at once: a database write may not finish as the app closes.
 */
const SHOT = 'golf-caddie-shot';
function lastShot(): Conditions {
  try {
    return { ...FIRST_SHOT, ...(JSON.parse(localStorage.getItem(SHOT) ?? '{}') as Partial<Conditions>) };
  } catch {
    return FIRST_SHOT;
  }
}
function keepShot(c: Conditions): void {
  try {
    localStorage.setItem(SHOT, JSON.stringify(c));
  } catch {
    // Storage is full or blocked. The calculator still works, it just won't remember.
  }
}

interface Props {
  bag: Bag;
  clubs: Club[];
  settings: Settings;
  units: Units;
  /** Answer on one half, controls on the other. */
  wide: boolean;
}

export function ShotScreen({ bag, clubs, settings, units: u, wide }: Props) {
  const [c, setC] = useState<Conditions>(lastShot);
  const set = (change: Partial<Conditions>) => setC((old) => ({ ...old, ...change }));
  useEffect(() => keepShot(c), [c]);
  const conditions = { ...c, windGrowsWithHeight: settings.windGrowsWithHeight };
  const { reply, asked, failed } = useAsk<'answer'>({ kind: 'answer', bag, clubs, conditions });
  // An answer is shown with the numbers it was worked out from, never with newer ones.
  const answered = asked?.conditions ?? conditions;
  const height = u.show(c.height);

  const [sheet, setSheet] = useState<'none' | 'air' | 'working'>('none');
  const close = () => setSheet('none');
  const openSheet = (e: React.MouseEvent<HTMLButtonElement>, which: 'air' | 'working') => {
    e.currentTarget.focus(); // Safari doesn't focus what you tap, and closing the sheet returns to it
    setSheet(which);
  };
  const answer = reply?.problem === null ? reply : null;

  return (
    <main className="page shot">
      <h1 className="sr" tabIndex={-1}>
        Shot
      </h1>
      <div className="answer">
        <Sign result={reply} failed={failed} c={answered} u={u} />
        {wide && answer && (
          <Group>
            <SideView a={answer} c={answered} u={u} />
          </Group>
        )}
      </div>

      <div className="inputs">
        <Group className="shot-group">
          <Stepper size="big" typed label="Distance" unit={u.short} value={u.show(c.distance)} min={1} max={u.show(600)} onChange={(v) => set({ distance: u.metres(v) })} />
          <Stepper
            label="Height"
            value={height}
            min={-u.show(80)}
            max={u.show(80)}
            show={(v) =>
              v === 0 ? (
                'Level'
              ) : (
                <>
                  {Math.abs(v)}
                  <small>
                    {u.short} {v > 0 ? 'up' : 'down'}
                  </small>
                </>
              )
            }
            onChange={(v) => set({ height: u.metres(v) })}
          />
          <Stepper label="Wind" value={c.windKmh} step={5} min={0} max={90} unit="km/h" onChange={(v) => set({ windKmh: v })} />
          <div className="row wind">
            <WindDial speed={c.windKmh} from={c.windFromDeg} onChange={(d) => set({ windFromDeg: d, windKmh: c.windKmh || 10 })} />
            <p>
              {c.windKmh > 0 && <b>{capital(windWords(c.windKmh, c.windFromDeg))}</b>}
              <span className={c.windKmh > 0 ? 'how' : ''}>Tap the ring where the wind comes from. The flag is your target.</span>
            </p>
          </div>
        </Group>

        <Choice hideLabel label="Playing from" value={c.from} options={[['tee', 'On a tee'], ['ground', 'Off the ground']]} onChange={(from) => set({ from })} />

        <Group>
          <button className="row" onClick={(e) => openSheet(e, 'air')}>
            <span className="row-text">Ground and air</span>
            <span className="row-value">{summary(c)}</span>
            <Icon name="next" />
          </button>
          <button className="row" disabled={!answer} onClick={(e) => openSheet(e, 'working')}>
            <span className="row-text">Show the working</span>
            <Icon name="next" />
          </button>
        </Group>
        <Group>
          <button className="row action" onClick={() => set({ height: 0, windKmh: 0, windFromDeg: 0 })}>
            Clear wind and height
          </button>
        </Group>
      </div>

      <Sheet title="Ground and air" open={sheet === 'air'} onClose={close}>
        <Group note="How much further it runs on firm ground, or less on soft, is an estimate.">
          <div className="row stack">
            <Choice label="Where it lands is" value={c.firmness} options={[['soft', 'Soft'], ['normal', 'Normal'], ['firm', 'Firm']]} onChange={(firmness) => set({ firmness })} />
          </div>
          <div className="row stack">
            <Choice label="I want it to" value={c.aimFor} options={[['stop', 'Stop at target'], ['land', 'Land at target']]} onChange={(aimFor) => set({ aimFor })} />
          </div>
        </Group>
        <Group>
          <Stepper label="Temperature" value={c.tempC} min={-5} max={40} unit="°C" onChange={(tempC) => set({ tempC })} />
          <Stepper label="Height above sea level" value={c.altitudeM} step={50} min={0} max={1500} unit="m" onChange={(altitudeM) => set({ altitudeM })} />
        </Group>
      </Sheet>
      <Sheet title="Show the working" open={sheet === 'working' && !!answer} onClose={close}>
        {answer && <Working a={answer} c={answered} u={u} />}
      </Sheet>
    </main>
  );
}

const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
const summary = (c: Conditions): string =>
  `${{ soft: 'Soft', normal: 'Normal', firm: 'Firm' }[c.firmness]}, ${c.tempC}°C${c.altitudeM ? `, ${c.altitudeM} m high` : ''}${c.aimFor === 'land' ? ', landing' : ''}`;

function Sign({ result, failed, c, u }: { result: Result | null; failed: boolean; c: Conditions; u: Units }) {
  if (failed) return <Notice title="No answer" text="The calculator stopped. Change any number to try again." />;
  if (!result) return <Waiting />;
  if (result.problem !== null) {
    return result.problem === 'no-clubs' ? (
      <Notice title="No clubs to pick from" text="Turn on some clubs with a distance in My bag." link="#bag" linkText="Open My bag" />
    ) : (
      <Notice title="Too high to reach" text={`No club in your bag gets the ball ${u.say(c.height)} up.`} />
    );
  }
  return <AnswerSign a={result} c={c} u={u} />;
}

/** The board before the first answer: laid out like one but blank, so nothing below it jumps when the answer lands. */
const Waiting = () => (
  <section className="sign waiting" aria-busy="true">
    <div aria-hidden="true">
      <p className="sign-club" style={{ '--chars': 6 } as React.CSSProperties}>
        &nbsp;
      </p>
      <p className="sign-swing">&nbsp;</p>
      <p className="sign-plays">
        <b>&nbsp;</b> <span>&nbsp;</span>
      </p>
      <ul className="sign-rows">
        {[1, 2, 3].map((row) => (
          <li key={row}>
            <b>&nbsp;</b>
          </li>
        ))}
      </ul>
    </div>
  </section>
);

/** A notice stands as tall as the last answer, so the buttons don't move from under a thumb holding one. */
let answerHeight = 0;

const Notice = ({ title, text, link, linkText }: { title: string; text: string; link?: string; linkText?: string }) => (
  <section className="sign" role="status" style={{ minHeight: answerHeight }}>
    <p className="sign-title">{title}</p>
    <p className="sign-swing">{text}</p>
    {link && (
      <a className="btn on-sign" href={link}>
        {linkText}
      </a>
    )}
  </section>
);

const optionId = (o: Option): string => `${o.clubId} ${o.size}`;
const optionName = (o: Option): string => (o.size === 'full' ? o.name : `${o.name}, ${SWING_WORDS[o.size].toLowerCase()}`);

function AnswerSign({ a, c, u }: { a: Answer; c: Conditions; u: Units }) {
  const { best, longer, shorter, playsLike, verdict } = a;
  const rows = [longer, best, shorter].filter((o): o is Option => !!o);
  const spoken = [
    optionName(best),
    verdict === 'too-far' ? 'out of reach' : verdict === 'too-close' ? 'too close for any of your swings' : '',
    aimWords(best.drift, u),
    `${u.say(c.distance)}${playsLike ? `, plays ${u.show(playsLike.total)}` : ''}`,
    reasonWords(a, c, u),
  ]
    .filter(Boolean)
    .join('. ');
  const board = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    answerHeight = board.current!.offsetHeight;
  });
  const said = useRef(spoken);
  useEffect(() => {
    if (said.current !== spoken) announce(spoken);
    said.current = spoken;
  }, [spoken]);
  return (
    <section ref={board} className="sign">
      <p className="sign-club" style={{ '--chars': best.name.length } as React.CSSProperties}>
        {best.name}
      </p>
      <p className="sign-swing">
        {verdict === 'ok' ? (
          <>
            {SWING_WORDS[best.size]}. <b>{aimWords(best.drift, u)}.</b>
          </>
        ) : (
          <b>{verdict === 'too-far' ? `Out of reach. ${aimWords(best.drift, u)}.` : 'Too close for any of your swings.'}</b>
        )}
      </p>
      <p className="sign-plays">
        <b>
          {u.say(c.distance)}
          {playsLike ? `, plays ${u.show(playsLike.total)}` : ''}
        </b>{' '}
        <span>{reasonWords(a, c, u)}</span>
      </p>
      <ul className="sign-rows">
        {rows.map((o) => (
          <li key={optionId(o)} className={o === best ? 'on' : ''}>
            <span>{optionName(o)}</span>
            {o.estimate && <Estimate>est.</Estimate>}
            <b>{finishWords(o.past, u)}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Whole numbers that still add up to the whole-number total. */
function wholeParts(c: Conditions, p: PlaysLike, u: Units) {
  const marks = [c.distance, c.distance + p.elevation, c.distance + p.elevation + p.wind, p.total].map(u.show);
  return { height: marks[1]! - marks[0]!, wind: marks[2]! - marks[1]!, air: marks[3]! - marks[2]!, total: marks[3]! };
}
const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

function Working({ a, c, u }: { a: Answer; c: Conditions; u: Units }) {
  const { best, playsLike, spread } = a;
  const p = playsLike && wholeParts(c, playsLike, u);
  return (
    <>
      {best.estimate && (
        <p className="warn">
          Your {best.name.toLowerCase()} distance is an estimate. <a href={`#bag/club/${best.clubId}`}>Confirm it</a> to be surer of this.
        </p>
      )}
      <Group title="Plays like" note={p ? undefined : 'No single swing would carry this one, so there is no “plays like” number.'}>
        <Fact label="Distance" value={u.say(c.distance)} />
        {p && (
          <>
            <Fact label={c.height < 0 ? 'Downhill' : c.height > 0 ? 'Uphill' : 'Height'} value={signed(p.height)} />
            <Fact label="Wind" value={signed(p.wind)} />
            <Fact label="Air temperature and altitude" value={signed(p.air)} />
            <Fact strong label="Plays like" value={`${p.total} ${u.short}`} />
          </>
        )}
      </Group>
      <Group title="From the side" note="Heights are drawn twice as tall. The dashed line joins you to the target. The ground between isn’t known here.">
        <SideView a={a} c={c} u={u} />
      </Group>
      <Group
        title={optionName(best)}
        note="Scatter comes from your handicap for now. Roughly two shots in three finish inside it. Bounce and roll are estimates unless you’ve entered a total for the club."
      >
        <Fact label="Lands" value={u.say(best.carry)} />
        <Fact label="Stops" value={u.say(best.finish)} />
        <Fact label="Highest point" value={u.say(best.apex)} />
        <Fact label="Comes down at" value={`${Math.round(best.landingDeg)}°`} />
        <Fact label="Scatter, long or short" estimate value={`±${u.say(spread.depth)}`} />
        <Fact label="Scatter, sideways" estimate value={`±${u.say(spread.side)}`} />
      </Group>
    </>
  );
}

function SideView({ a, c, u }: { a: Answer; c: Conditions; u: Units }) {
  const lines = [a.longer, a.shorter, a.best].filter((o): o is Option => !!o).map((o) => ({ id: optionId(o), label: optionName(o), path: o.path }));
  return <FlightChart lines={lines} selected={optionId(a.best)} target={c} units={u} title={`Side view of a ${a.best.name} to a target ${u.say(c.distance)} away`} />;
}

const Fact = ({ label, value, estimate, strong }: { label: string; value: string; estimate?: boolean; strong?: boolean }) => (
  <div className={strong ? 'row fact strong' : 'row fact'}>
    <span className="row-text">
      {label} {estimate && <Estimate />}
    </span>
    <b>{value}</b>
  </div>
);
