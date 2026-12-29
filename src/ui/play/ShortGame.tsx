/** Around the green, on the green board: the club, where to land it, how far it runs and why. All of it is estimated. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bag, Club, Settings } from '../../bag/model.ts';
import { greenside } from '../../caddie/greenside.ts';
import { isShort, shortGame, type ShortAnswer, type ShortKind, type ShortShot } from '../../caddie/short.ts';
import type { Course } from '../../course/mine.ts';
import type { Terrain } from '../../course/terrain.ts';
import type { Hole } from '../../course/types.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import type { Lie, Wind } from '../../round/types.ts';
import { announce } from '../announce.tsx';
import { Estimate, Icon } from '../controls.tsx';
import type { Units } from '../units.ts';
import './short.css';

export const KIND_WORDS: Record<ShortKind, string> = { chip: 'Chip', pitch: 'Pitch', bump: 'Bump and run', sand: 'Bunker shot', putt: 'Putt from here' };

/** "Land it 3 m onto the green, 2 m left". From the edge, because the player can see that and the GPS is a few metres out. */
export function landWords(s: ShortShot, u: Units): string {
  const on = s.ontoM === null ? null : u.show(s.ontoM);
  const where = on === null ? `${u.say(s.carryM)} away` : on > 0 ? `${on}\u00a0${u.short} onto the green` : on === 0 ? 'on the edge of the green' : `${-on}\u00a0${u.short} short of the green`;
  return `Land it ${where}${s.sideM ? `, ${u.say(Math.abs(s.sideM))} ${s.sideM < 0 ? 'left' : 'right'}` : ''}`;
}
/** Beyond this, saying where it finishes is fairer than letting them think it stops by the flag. */
const WORTH_SAYING_M = 3;
export function runWords(s: ShortShot, u: Units): string {
  if (s.kind === 'putt') return ` ${s.why}`;
  const past = Math.abs(s.pastM) >= WORTH_SAYING_M ? ` Finishes about ${u.say(Math.abs(s.pastM))} ${s.pastM > 0 ? 'past' : 'short'}.` : '';
  return `, about ${u.show(s.carryM)} in the air and ${u.show(s.runM)} along the ground. ${s.why}${past}`;
}

export interface ShortArgs {
  course: Course;
  /** Undefined while the heights are being opened. */
  terrain: Terrain | null | undefined;
  hole?: Hole | null | undefined;
  from: LngLat;
  /** The flag, or wherever the player wants it to finish. */
  target: LngLat;
  lie: Lie;
  bag: Bag | null;
  clubs: Club[];
  settings: Settings;
  laserM?: number | null;
  accuracyM?: number | null | undefined;
  /** The wind now, the forecast's or the player's own. */
  wind: Wind | null;
  competition: boolean;
}
export interface ShortNow {
  answer: ShortAnswer;
  /** The one on the board. */
  shot: ShortShot;
  /** Shows the other way to play it. Null when there is only one worth saying. */
  swap: (() => void) | null;
}
/** Looking at a green for the first time is the slow part, so it is done while the player is still walking up to it, and not on the tee with everything else. */
const [AHEAD_M, AHEAD_MS] = [180, 3000];

/** Null when it isn't a short shot, in a competition, and when there is nothing sensible to say. Then the usual advice stands. */
export function useShortGame({ course, terrain, hole, from, target, lie, bag, clubs, settings, laserM = null, accuracyM, wind, competition }: ShortArgs): ShortNow | null {
  const firmness = settings.firmness ?? 'normal';
  const last = useRef<{ hole: string; lie: Lie; shot: ShortShot } | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const near = lie !== 'tee' && distanceM(from, target) < AHEAD_M;
  useEffect(() => {
    if (competition || !hole || terrain === undefined || !near) return;
    const t = window.setTimeout(() => void greenside(course, terrain, hole, firmness), AHEAD_MS);
    return () => window.clearTimeout(t);
  }, [course, terrain, hole, firmness, competition, near]);

  const answer = useMemo(() => {
    const was = last.current?.hole === hole?.id && last.current?.lie === lie ? last.current!.shot : null;
    last.current = null;
    if (competition || !hole || !bag || terrain === undefined || !isShort(laserM ?? distanceM(from, target), lie, !!was)) return null;
    const got = shortGame(course, terrain, hole, {
      from, flag: target, lie, clubs, handicap: bag.handicap, firmness, competition, laserM, lies: settings.lies, strokes: settings.strokes,
      accuracyM, wind, last: was,
    });
    last.current = got && { hole: hole.id, lie, shot: got.best };
    return got;
  }, [course, terrain, hole, from[0], from[1], target[0], target[1], lie, bag, clubs, firmness, settings.lies, settings.strokes, laserM, accuracyM, wind?.kmh, wind?.fromDeg, competition]);

  // The other way stays up while it is still the other way. A new club to choose from starts again with the best.
  const pair = answer && answer.other ? `${answer.best.kind}/${answer.best.clubId}/${answer.other.kind}/${answer.other.clubId}` : null;
  const shot = answer && (pair && other === pair ? answer.other! : answer.best);
  const said = useRef<string | null>(null);
  const name = shot && `${shot.clubName}. ${KIND_WORDS[shot.kind]}.`;
  useEffect(() => {
    if (name && said.current !== name) announce(name);
    said.current = name;
  }, [name]);
  return answer && shot && { answer, shot, swap: pair ? () => setOther(other === pair ? null : pair) : null };
}

/** Everything under the club's name. */
export function ShortGame({ now: { answer, shot, swap }, distanceM: far, units: u }: { now: ShortNow; distanceM: number; units: Units }) {
  const other = shot === answer.best ? answer.other : answer.best;
  return (
    <>
      <p className="sign-swing">
        {KIND_WORDS[shot.kind]}. {shot.kind !== 'putt' && <b>{landWords(shot, u)}.</b>} <Estimate>est.</Estimate>
      </p>
      {shot.kind !== 'putt' && <Side shot={shot} green={answer.green} far={far} />}
      <p className="short-run">
        <b>{u.say(far)}</b>
        {shot.kind === 'putt' && '.'}
        {runWords(shot, u)}
      </p>
      {answer.missing.length > 0 && (
        <p className="advice-missing">
          <Icon name="warn" />
          <span>{answer.missing.join('. ')}.</span>
        </p>
      )}
      {swap && other && (
        <button className="advice-chance short-other" onClick={swap}>
          <span>
            Or: {KIND_WORDS[other.kind].toLowerCase()}, {other.clubName}
          </span>
          <Icon name="next" />
        </button>
      )}
    </>
  );
}

const [W, H, FLOOR] = [320, 38, 32];
/** How high it goes compared with how far, near enough. */
const HEIGHT: Record<ShortKind, number> = { chip: 0.15, bump: 0.11, pitch: 0.24, sand: 0.24, putt: 0 };
/** The shot from the side: through the air, then along the ground. The words say all of it as well. */
function Side({ shot, green, far }: { shot: ShortShot; green: ShortAnswer['green']; far: number }) {
  const end = shot.carryM + shot.runM;
  const all = Math.max(far, end, Math.min(green?.[1] ?? 0, far + 6)) * 1.04;
  const x = (m: number) => 8 + (Math.min(m, all) / all) * (W - 22);
  const up = Math.min(FLOOR - 5, HEIGHT[shot.kind] * (x(shot.carryM) - x(0)));
  return (
    <svg className="short-side" viewBox={`0 0 ${W} ${H}`} aria-hidden>
      <path className="land" d={`M0 ${FLOOR}H${W}`} />
      {green && <path className="green" d={`M${x(green[0])} ${FLOOR}H${x(green[1])}`} />}
      <path className="air" d={`M${x(0)} ${FLOOR - 4}Q${(x(0) + x(shot.carryM)) / 2} ${FLOOR - 4 - 2 * up} ${x(shot.carryM)} ${FLOOR - 4}`} />
      <path className="roll" d={`M${x(shot.carryM)} ${FLOOR - 4}H${x(end)}`} />
      <path className="stick" d={`M${x(far)} ${FLOOR - 2}V5`} />
      <path className="cloth" d={`M${x(far)} 4l11 4.500-11 4.500z`} />
      <circle className="ball" cx={x(0)} cy={FLOOR - 4} r="4" />
      <circle className="spot" cx={x(shot.carryM)} cy={FLOOR - 4} r="4.500" />
    </svg>
  );
}
