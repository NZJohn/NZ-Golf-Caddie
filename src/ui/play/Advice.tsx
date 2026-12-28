import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { shortName, type Bag, type Club, type Settings } from '../../bag/model.ts';
import type { Option } from '../../caddie/calculator.ts';
import type { SwingSize } from '../../caddie/calibrate.ts';
import { LIE_NAMES } from '../../caddie/lies.ts';
import { lineOf, shotQuestion, type ShotAdvice, type ShotSetup } from '../../caddie/shot.ts';
import { relativeWind } from '../../caddie/wind.ts';
import { aimWords, finishWords, shotReason, SWING_WORDS } from '../../caddie/words.ts';
import type { Course } from '../../course/mine.ts';
import type { Terrain } from '../../course/terrain.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import type { Lie, Wind } from '../../round/types.ts';
import { compassPoint, sayAge, type WeatherHour } from '../../round/weather.ts';
import { useAsk } from '../../worker/client.ts';
import { announce } from '../announce.tsx';
import { Estimate, Icon } from '../controls.tsx';
import { Sheet } from '../layout.tsx';
import type { Units } from '../units.ts';
import './advice.css';
import { ShotSheet } from './ShotSheet.tsx';

export interface PickedClub {
  id: string;
  size: SwingSize;
}
export interface AdviceProps {
  course: Course;
  /** Undefined while the heights are being opened. */
  terrain: Terrain | null | undefined;
  /** Null, or no clubs, and only distances show. */
  bag: Bag | null;
  clubs: Club[];
  settings: Settings;
  units: Units;
  from: LngLat;
  /** How far out that could be. It widens the scatter. */
  accuracyM?: number | null;
  target: LngLat;
  /** The target is a spot on the way, because the flag is out of reach or round a corner. */
  onTheWay?: boolean;
  lie: Lie;
  onLie: (lie: Lie) => void;
  /** The forecast for now, and how long ago it was fetched. */
  weather: WeatherHour | null;
  weatherAgeMs: number | null;
  /** What the player said the wind is, used instead of the forecast. */
  wind: Wind | null;
  onWind: (wind: Wind | null) => void;
  /** Typed from a laser for this shot. */
  laserM?: number | null;
  onLaser?: (metres: number | null) => void;
  /** The club the player says they are hitting, if it isn't the one suggested. */
  club?: PickedClub | null;
  onClub?: (club: PickedClub | null) => void;
  competition: boolean;
  /** Told each new answer, so that Mark shot can fill in the club. Null while there isn't one. */
  onAdvice?: (advice: ShotAdvice | null) => void;
}

/** A forecast older than this is worth a word. */
const OLD_FORECAST_MS = 3 * 3_600_000;

/** What to hit and why. In a competition, only how far. */
export function Advice(p: AdviceProps) {
  const { course, terrain, bag, clubs, settings, units: u, from, target, lie, weather, competition } = p;
  const wind: Wind | null = (!competition && p.wind) || (weather && { kmh: weather.windKmh, fromDeg: weather.windFromDeg, source: 'forecast' });
  const effect = settings.lies?.[lie];
  const laserM = p.laserM ?? null;
  const question = useMemo(
    () =>
      shotQuestion(course, terrain ?? null, {
        from,
        target,
        lie,
        wind,
        tempC: weather?.tempC ?? null,
        pressureHpa: weather?.pressureHpa ?? null,
        firmness: settings.firmness ?? 'normal',
        windGrowsWithHeight: settings.windGrowsWithHeight,
        laserM,
        competition,
        effect,
        accuracyM: p.accuracyM ?? null,
      }),
    [
      course, terrain, from[0], from[1], target[0], target[1], lie, wind?.kmh, wind?.fromDeg, wind?.source, weather?.tempC, weather?.pressureHpa, settings.firmness,
      settings.windGrowsWithHeight, laserM, competition, effect, p.accuracyM,
    ],
  );
  const [tries, setTries] = useState(0);
  const ask = competition || !bag || terrain === undefined ? null : ({ kind: 'shot', bag, clubs, question, tries } as const);
  const { reply, asked, failed } = useAsk<'shot'>(ask);
  // Nobody should have to do anything about a background worker the phone has shut down.
  useEffect(() => {
    if (!failed || tries > 4) return;
    const t = window.setTimeout(() => setTries(tries + 1), 400 * (tries + 1));
    return () => window.clearTimeout(t);
  }, [failed, tries]);
  const advice: ShotAdvice | null = ask ? reply : competition || !bag ? { kind: 'distance', distanceM: question.distanceM } : null;
  useEffect(() => p.onAdvice?.(advice), [advice?.kind, reply]);

  const [open, setOpen] = useState(false);
  const s = asked?.question.setup ?? question.setup;
  const best = advice?.kind === 'advice' ? advice.answer.best : null;
  const said = useRef(best?.name);
  useEffect(() => {
    // Only a new club. The distance changes at every step, and nobody wants that read out.
    if (best && said.current !== best.name) announce(`${best.name}. ${SWING_WORDS[best.size]}. ${aimWords(best.drift, u)}.`);
    if (best) said.current = best.name;
  }, [best?.name]);

  return (
    <section className="sign advice" aria-busy={!advice || undefined} aria-label={competition ? 'Distance' : 'Club'}>
      <div className="advice-top">
        <Head advice={advice} units={u} distanceM={question.distanceM} />
        <button className="round-btn" aria-label={competition ? 'Club and laser distance' : 'Change this shot, or see the working'} onClick={(e) => (e.currentTarget.focus(), setOpen(true))}>
          <Icon name="tune" />
        </button>
      </div>
      {advice && <Body {...p} advice={advice} s={s} forecast={wind} />}
      {!competition && advice && lie !== 'tee' && <Lies {...p} />}
      {/* Out of the board, or its white letters would come along. */}
      {createPortal(
        <Sheet open={open} onClose={() => setOpen(false)} title="This shot">
          <ShotSheet {...p} advice={advice} asked={s} windNow={wind} />
        </Sheet>,
        document.body,
      )}
    </section>
  );
}

/** The biggest words on the screen: the club, or how far when there is no club to give. */
function Head({ advice, units: u, distanceM: d }: { advice: ShotAdvice | null; units: Units; distanceM: number }) {
  const text = advice?.kind === 'advice' ? advice.answer.best.name : u.say(advice?.distanceM ?? d);
  return (
    <p className="sign-club" style={{ '--chars': text.length } as React.CSSProperties}>
      {text}
    </p>
  );
}

const PROBLEMS = {
  'no-clubs': 'No clubs to pick from. Turn some on in My bag.',
  'no-club-for-lie': 'None of your clubs suits this lie.',
  'cannot-reach-height': 'Too high to reach. None of your clubs gets up there from here.',
} as const;
const SHORT = {
  green: 'Putt.',
  bunker: 'Bunker shot, shorter than any swing in your bag.',
  near: 'Chip or pitch, shorter than any swing in your bag.',
} as const;

function Body({ advice, s, forecast, units: u, onTheWay, weatherAgeMs, competition }: AdviceProps & { advice: ShotAdvice; s: ShotSetup; forecast: Wind | null }) {
  const to = onTheWay ? 'To the ring on the map' : 'To the flag';
  const old = forecast?.source === 'forecast' && weatherAgeMs !== null && weatherAgeMs > OLD_FORECAST_MS ? `The wind is from a forecast ${sayAge(weatherAgeMs)}` : null;
  const laser = s.laserM === null ? null : 'Laser distance';
  if (advice.kind === 'distance') {
    return (
      <>
        <p className="sign-swing">{laser ?? to}.</p>
        {competition && <p className="advice-why">{forecast ? `Forecast wind ${Math.round(forecast.kmh)} km/h from the ${compassPoint(forecast.fromDeg)}, ${sayAge(weatherAgeMs ?? 0)}.` : 'No forecast.'}</p>}
      </>
    );
  }
  const blows = s.wind ? relativeWind(s.wind.fromDeg, lineOf(s.from, s.target)) : 0;
  const why = (a: Parameters<typeof shotReason>[0]) => shotReason(a, { climbM: advice.climbM, windKmh: s.wind?.kmh ?? 0, windFromDeg: blows, lie: s.lie }, u);
  if (advice.kind !== 'advice') {
    return (
      <>
        <p className="sign-swing">{advice.kind === 'short' ? SHORT[advice.where] : PROBLEMS[advice.problem]}</p>
        <p className="advice-why">{[laser ?? to, advice.climbM !== null && u.show(Math.abs(advice.climbM)) >= 1 && `${u.say(Math.abs(advice.climbM))} ${advice.climbM > 0 ? 'up' : 'down'}`].filter(Boolean).join(', ')}.</p>
      </>
    );
  }
  const { answer } = advice;
  const { best, longer, shorter, verdict } = answer;
  // What a lie does is a guess until the player puts in their own figures.
  const guessed = best.estimate || (!s.effect && s.lie !== 'tee' && s.lie !== 'fairway');
  const notes = [...advice.missing, ...(old ? [old] : []), ...(s.wind?.source === 'player' ? ['Using the wind you set'] : [])];
  return (
    <>
      <p className="sign-swing">
        {SWING_WORDS[best.size]}. <b>{aimWords(best.drift, u)}.</b> {guessed && <Estimate>est.</Estimate>}
      </p>
      <p className="sign-plays">
        <b>
          {u.say(advice.distanceM)}
          {verdict === 'ok' && answer.playsLike ? `, plays ${u.show(answer.playsLike.total)}` : ''}
        </b>{' '}
        <span>
          {laser && `${laser}. `}
          {onTheWay && !laser && `${to}. `}
          {verdict === 'too-far' ? `Out of reach, leaves about ${u.say(-best.past)}. ` : ''}
          {why(answer)}
        </span>
      </p>
      {notes.length > 0 && (
        <p className="advice-missing">
          <Icon name="warn" />
          <span>{notes.join('. ')}.</span>
        </p>
      )}
      {verdict === 'ok' && (
        <ul className="advice-near">
          {[shorter, best, longer].map((o) => o && <Finish key={o === best ? 'best' : o.clubId} o={o} on={o === best} units={u} />)}
        </ul>
      )}
    </>
  );
}
/** Where a club would finish. Short names, as on the charts in My bag, so that all three fit on one line. */
const Finish = ({ o, on, units }: { o: Option; on: boolean; units: Units }) => (
  <li className={on ? 'on' : ''}>
    <span className="sr">{o.name} </span>
    <span aria-hidden>{shortName(o)}</span> <b>{finishWords(o.past, units)}</b>
  </li>
);

/** The likely ones, a tap each. The rest are behind the button. */
function Lies({ lie, onLie, from, target }: AdviceProps) {
  // Which bunker it is depends on how far there is to go, and the player just knows they are in sand. One beside another hole's
  // green can still be a long way from this one.
  const usual: Lie[] = ['fairway', 'lightRough', 'heavyRough', distanceM(from, target) < 45 ? 'greensideBunker' : 'fairwayBunker'];
  const four = usual.includes(lie) ? usual : [lie, ...usual.filter((l) => l !== (lie === 'green' ? 'heavyRough' : 'fairwayBunker'))].slice(0, 4);
  return (
    <div className="advice-lies" role="group" aria-label="Your ball is on">
      {four.map((l) => (
        <button key={l} aria-pressed={l === lie} onClick={() => onLie(l)}>
          {l === 'fairwayBunker' || l === 'greensideBunker' ? 'Bunker' : LIE_NAMES[l]}
        </button>
      ))}
    </div>
  );
}
