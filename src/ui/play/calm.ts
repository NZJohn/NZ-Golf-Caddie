/**
 * What a round leaves undone between shots, to save the battery. The smart caddie always waits a few steps between one answer
 * and the next. The rest is only while the player is saving battery: then the GPS rests, and the board and the map wait too.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Club } from '../../bag/model.ts';
import type { Course } from '../../course/mine.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import { reach } from '../../round/aim.ts';
import { isDone } from '../../round/holes.ts';
import { roomToRest, type ShotAhead } from '../../round/rest.ts';
import type { RoundState, Shot } from '../../round/types.ts';
import { restGps, type Gps } from '../gps.ts';

/** How long after the last touch somebody may still be looking. */
const LOOKING_MS = 15_000;

/** How far the last shot should have gone: as far as its target, or as its club goes if that is less. */
function goesM({ from, target, clubId }: Shot, clubs: Club[]): number | null {
  const club = clubs.find((c) => c.id === clubId);
  const far = club?.carry ? (club.total ?? club.carry.metres * 1.05) : null;
  const to = target && distanceM(from, target);
  return to === null || far === null ? (to ?? far) : Math.min(to, far);
}

export interface Calm {
  /** Metres they have to have gone before the board and the map follow. */
  stepM: number;
  /** The same before the smart caddie is asked again. It hits thousands of shots each time. Four metres is three seconds' walk. */
  strideM: number;
  /** Nobody has touched the screen for a while, and the battery is to be saved. */
  dim: boolean;
}
interface Now {
  /** Never in practice. */
  on: boolean;
  saving: boolean;
  gps: Gps;
  course: Course | null;
  state: RoundState;
  shots: Shot[];
  tee: LngLat | null;
  clubs: Club[];
}
export function useCalm({ on, saving, gps, course, state, shots, tee, clubs }: Now): Calm {
  const { round } = state;
  const room = useMemo(() => course && roomToRest(course, round.holes), [course, round.holes]);
  const now = useMemo(() => {
    const done = round.holes.filter((h) => isDone(state, h.key)).map((h) => h.key);
    const last = shots.findLast((s) => !s.dead && !s.provisional);
    // Someone who doesn't mark their shots has hit one from the tee, and after that they could be anywhere.
    const shot: ShotAhead | null = last?.end ? { from: last.end, goesM: 0 } : last ? { from: last.from, goesM: goesM(last, clubs) } : tee && { from: tee, goesM: reach(clubs, 'tee') };
    return { hole: state.hole, done, shot };
  }, [state, shots, tee, clubs]);
  /** How far they can go before they are near a ball, a green or a tee again. */
  const of = (at: LngLat): number => (room ? room(at, now) : 0);
  const rule = useRef(of);
  rule.current = of;
  useEffect(() => (on && saving ? restGps((p) => rule.current(p.at)) : undefined), [on, saving]);

  const looking = useLooking();
  if (!on || gps.still || gps.old || !gps.fix) return { stepM: gps.still ? 0.5 : 1.5, strideM: 0, dim: on && saving && !looking };
  const open = !looking && of(gps.fix.at) > 0;
  return { stepM: open && saving ? 5 : 1.5, strideM: looking ? 0 : !open ? 3 : saving ? 8 : 4, dim: saving && !looking };
}

/** Whether the screen was touched, or came on, a moment ago. */
function useLooking(): boolean {
  const [looking, setLooking] = useState(true);
  useEffect(() => {
    let timer = 0;
    const touch = () => {
      window.clearTimeout(timer);
      setLooking(true);
      timer = window.setTimeout(setLooking, LOOKING_MS, false);
    };
    const back = () => void (document.hidden || touch());
    touch();
    for (const e of ['pointerdown', 'keydown'] as const) window.addEventListener(e, touch, true);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearTimeout(timer);
      for (const e of ['pointerdown', 'keydown'] as const) window.removeEventListener(e, touch, true);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);
  return looking;
}
