import { useEffect, useMemo, useState } from 'react';
import type { LngLat } from '../../geo/geo.ts';
import { pace, sayMinutes, sayPace, type Pace } from '../../round/pace.ts';
import { daylight, lightAt, type Daylight } from '../../round/sun.ts';
import type { RoundState } from '../../round/types.ts';
import { Group } from '../layout.tsx';

const LOOK_MS = 30_000;
/** The time, looked at twice a minute and when the app comes back into view. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const look = () => !document.hidden && setNow(Date.now());
    look();
    const t = window.setInterval(look, LOOK_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', look);
    };
  }, [on]);
  return now;
}
export const sayTime = (t: number): string => new Date(t).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });

export interface RoundTime {
  pace: Pace;
  day: Daylight | null;
  /** Fit to show, when the round looks like finishing after the light does. */
  late: string | null;
}
export function useRoundTime(state: RoundState, at: LngLat | null, on: boolean): RoundTime {
  const now = useNow(on);
  return useMemo(() => {
    const time = Math.max(now, state.lastEvent?.at ?? 0);
    const p = pace(state, time);
    const day = at && daylight(at, state.round.startedAt);
    // Someone trying it out in the evening knows that it's dark.
    const byDay = day && !state.round.practice && p.startedAt > day.sunrise && p.startedAt < day.sunset;
    const light = byDay && p.finish !== null ? lightAt(day, p.finish) : 'fine';
    return { pace: p, day, late: light === 'fine' ? null : `At this pace you finish about ${sayTime(p.finish!)}. The sun sets at ${sayTime(day!.sunset)}.` };
  }, [now, state, at]);
}

/** "About on pace, 1 h 10 min so far. Done about 4:35 pm." */
export const sayRoundTime = ({ pace: p }: RoundTime): string => `${sayPace(p)}, ${sayMinutes(p.round)} so far.${p.finish === null ? '' : ` Done about ${sayTime(p.finish)}.`}`;

export function RoundClock({ time: { pace: p, day, late } }: { time: RoundTime }) {
  const row = (label: string, value: string, more?: string) => (
    <div className="row fact">
      <span className="row-text">
        {label}
        {more && <small>{more}</small>}
      </span>
      <b>{value}</b>
    </div>
  );
  return (
    <Group title="Time" note={`Usual times are an estimate: about ${sayMinutes(p.usualRound)} for this round. Breaks aren’t counted.`}>
      {row('This hole', sayMinutes(p.hole), `Usually about ${sayMinutes(p.usualHole)}`)}
      {row('The round so far', sayMinutes(p.round), sayPace(p))}
      {p.finish !== null && row('Done at about', sayTime(p.finish))}
      {day && row('Sunset', sayTime(day.sunset))}
      {late && <p className="row prose">{late}</p>}
    </Group>
  );
}
