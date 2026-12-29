/** What a round leaves undone between shots, to save the battery. */
import { useEffect, useMemo, useRef } from 'react';
import type { Club } from '../../bag/model.ts';
import type { Position } from '../../course/fix.ts';
import type { Course } from '../../course/mine.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import { reach } from '../../round/aim.ts';
import { isDone } from '../../round/holes.ts';
import { roomToRest, SAVING, USUAL, type ShotAhead } from '../../round/rest.ts';
import type { RoundState, Shot } from '../../round/types.ts';
import { restGps } from '../gps.ts';

/** How far the last shot should have gone: as far as its target, or as its club goes if that is less. */
function goesM({ from, target, clubId }: Shot, clubs: Club[]): number | null {
  const club = clubs.find((c) => c.id === clubId);
  const far = club?.carry ? (club.total ?? club.carry.metres * 1.05) : null;
  const to = target && distanceM(from, target);
  return to === null || far === null ? (to ?? far) : Math.min(to, far);
}

/**
 * Lets the GPS rest between shots while `on`, which is never in practice. Gives how far they can go before they are near a
 * ball, a green or a tee again: 0 when they are, or when it can't tell.
 */
export function useCalm(on: boolean, course: Course | null, state: RoundState, shots: Shot[], tee: LngLat | null, clubs: Club[], saving: boolean): (at: LngLat) => number {
  const { round } = state;
  const room = useMemo(() => course && roomToRest(course, round.holes), [course, round.holes]);
  const now = useMemo(() => {
    const done = round.holes.filter((h) => isDone(state, h.key)).map((h) => h.key);
    const last = shots.findLast((s) => !s.dead && !s.provisional);
    // Someone who doesn't mark their shots has hit one from the tee, and after that they could be anywhere.
    const shot: ShotAhead | null = last?.end ? { from: last.end, goesM: 0 } : last ? { from: last.from, goesM: goesM(last, clubs) } : tee && { from: tee, goesM: reach(clubs, 'tee') };
    return { hole: state.hole, done, shot };
  }, [state, shots, tee, clubs]);
  const of = (at: LngLat): number => (room ? room(at, now) : 0);
  const rule = useRef((_: Position) => ({ roomM: 0, care: USUAL }));
  rule.current = (p) => ({ roomM: of(p.at), care: saving ? SAVING : USUAL });
  useEffect(() => (on ? restGps((p) => rule.current(p)) : undefined), [on]);
  return of;
}

/** Metres walked before the smart caddie is asked again. It hits thousands of shots each time, and nobody swings on the move. */
export const strideOf = (still: boolean, roomM: number): number => (still ? 0 : roomM > 0 ? 8 : 3);
