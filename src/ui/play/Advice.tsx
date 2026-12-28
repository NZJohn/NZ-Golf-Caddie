import { useEffect, useMemo } from 'react';
import type { Bag, Club, Settings } from '../../bag/model.ts';
import type { Option } from '../../caddie/calculator.ts';
import { lineOf, shotQuestion, type ShotAdvice } from '../../caddie/shot.ts';
import { relativeWind } from '../../caddie/wind.ts';
import { aimWords, finishWords, shotReason, SWING_WORDS } from '../../caddie/words.ts';
import type { Course } from '../../course/mine.ts';
import type { Terrain } from '../../course/terrain.ts';
import type { LngLat } from '../../geo/geo.ts';
import type { Lie, Wind } from '../../round/types.ts';
import type { WeatherHour } from '../../round/weather.ts';
import { useCompetition } from '../../store/competition.ts';
import { useAsk } from '../../worker/client.ts';
import type { Units } from '../units.ts';
import './advice.css';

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
  target: LngLat;
  lie: Lie;
  onLie: (lie: Lie) => void;
  /** The forecast for now, and how long ago it was fetched. */
  weather: WeatherHour | null;
  weatherAgeMs: number | null;
  /** What the player said the wind is, used instead of the forecast. */
  wind: Wind | null;
  onWind: (wind: Wind | null) => void;
  competition: boolean;
  /** Told each new answer, so that Mark shot can fill in the club. Null while there isn't one. */
  onAdvice?: (advice: ShotAdvice | null) => void;
}

/** What to hit and why. In a competition, only how far. */
export function Advice(p: AdviceProps) {
  const { course, terrain, bag, clubs, settings, units: u, from, target, lie, weather } = p;
  // Any competition, not only this round: another one can be opened to look at in the middle of it.
  const competition = useCompetition() || p.competition;
  const wind: Wind | null = p.wind ?? (weather && { kmh: weather.windKmh, fromDeg: weather.windFromDeg, source: 'forecast' });
  const question = useMemo(
    () =>
      shotQuestion(course, terrain ?? null, {
        from,
        target,
        lie,
        wind,
        tempC: weather?.tempC ?? null,
        pressureHpa: weather?.pressureHpa ?? null,
        firmness: 'normal',
        windGrowsWithHeight: settings.windGrowsWithHeight,
        laserM: null,
        competition,
      }),
    [course, terrain, from[0], from[1], target[0], target[1], lie, wind?.kmh, wind?.fromDeg, weather?.tempC, weather?.pressureHpa, settings.windGrowsWithHeight, competition],
  );
  const ask = competition || !bag || terrain === undefined ? null : ({ kind: 'shot', bag, clubs, question } as const);
  const { reply, asked, failed } = useAsk<'shot'>(ask);
  const advice: ShotAdvice | null = ask ? reply : { kind: 'distance', distanceM: question.distanceM };
  useEffect(() => p.onAdvice?.(advice), [advice?.kind, reply]);

  if (!advice) {
    return (
      <section className="sign advice" aria-busy="true">
        <p className="sign-club">&nbsp;</p>
        <p className="sign-plays">
          <b>{failed ? 'The calculator stopped.' : u.say(question.distanceM)}</b>
        </p>
      </section>
    );
  }
  if (advice.kind !== 'advice') {
    return (
      <section className="sign advice">
        <p className="sign-club">{u.say(advice.distanceM)}</p>
        {advice.kind === 'problem' && <p className="sign-swing">{PROBLEMS[advice.problem]}</p>}
        {advice.kind === 'short' && <p className="sign-swing">{advice.where === 'green' ? 'Putt' : 'Shorter than any swing in your bag'}</p>}
      </section>
    );
  }
  const { answer } = advice;
  const { best } = answer;
  const s = asked!.question.setup;
  const blows = s.wind ? relativeWind(s.wind.fromDeg, lineOf(s.from, s.target)) : 0;
  return (
    <section className="sign advice">
      <p className="sign-club" style={{ '--chars': best.name.length } as React.CSSProperties}>
        {best.name}
      </p>
      <p className="sign-swing">
        {SWING_WORDS[best.size]}. <b>{aimWords(best.drift, u)}.</b>
      </p>
      <p className="sign-plays">
        <b>
          {u.say(advice.distanceM)}
          {answer.verdict === 'ok' && answer.playsLike ? `, plays ${u.show(answer.playsLike.total)}` : ''}
        </b>{' '}
        <span>
          {answer.verdict === 'too-far' && `Can’t reach. Leaves ${u.say(-best.past)}. `}
          {shotReason(answer, { climbM: advice.climbM, windKmh: s.wind?.kmh ?? 0, windFromDeg: blows, lie: s.lie, noWind: !s.wind }, u)}
        </span>
      </p>
      <ul className="sign-rows">
        {[answer.longer, best, answer.shorter]
          .filter((o): o is Option => !!o)
          .map((o) => (
            <li key={`${o.clubId} ${o.size}`} className={o === best ? 'on' : ''}>
              <span>{o.name}</span>
              <b>{finishWords(o.past, u)}</b>
            </li>
          ))}
      </ul>
    </section>
  );
}
const PROBLEMS = {
  'no-clubs': 'Turn on some clubs with a distance in My bag.',
  'no-club-for-lie': 'No club in your bag suits this lie.',
  'cannot-reach-height': 'Too high to reach. No club in your bag gets the ball up there.',
};
