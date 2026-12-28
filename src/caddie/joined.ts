/** Puts the smart caddie's answer together with the plain one for the screen, and says how long one holds. Pure. */
import { distanceM, localFrame, type LngLat } from '../geo/geo.ts';
import type { Option } from './calculator.ts';
import type { CaddieAnswer, CaddieQuestion, Choice } from './caddie.ts';
import type { ShotAdvice } from './shot.ts';

/** Metres they can walk before an answer from where they were is no good any more. A new one takes about a second, and that is two steps. */
const STEPS_M = 12;
/** And metres the target can be moved from where it was, over and above that. */
const NUDGE_M = 5;

/** What only the player changes. A new forecast can wait a second for its answer, but a tap has to show at once. */
const rest = ({ setup: s, flag, scene, strategy, strokes, favouriteM, picked }: CaddieQuestion): string =>
  JSON.stringify([s.lie, s.effect, s.laserM, s.firmness, s.windGrowsWithHeight, s.competition, s.wind?.source === 'player' ? s.wind : null, flag, scene, strategy, strokes, favouriteM, picked ?? false]);
/**
 * Whether an answer to `was` can stay up until the one to `now` comes: the same shot, give or take a few steps. Without this
 * the club would change to the plain one and back at every step someone takes towards their ball.
 */
export function stillHolds(was: CaddieQuestion, now: CaddieQuestion): boolean {
  const walked = distanceM(was.setup.from, now.setup.from);
  const moved = distanceM(was.setup.target, now.setup.target);
  return walked <= Math.max(STEPS_M, now.setup.accuracyM ?? 0) && moved <= walked + NUDGE_M && rest(was) === rest(now);
}

/** Leaving further than this, or sent this far off the line, a shot isn't at the flag, whatever the club is called. */
const LEAVES_M = 40;
const ASIDE_DEG = 20;
/**
 * Where the smart caddie would put the ball, when that isn't by the target it was asked about: on a hole out of reach, short of
 * trouble or back out from trees. Null for a shot at the flag, and for a target the player chose.
 */
export function goesTo({ best }: CaddieAnswer, { flag, picked }: CaddieQuestion, onTheWay: boolean): LngLat | null {
  if (picked) return null;
  return onTheWay || best.layUp || Math.abs(best.aimDeg) > ASIDE_DEG || distanceM(best.lands.at, flag) > LEAVES_M ? best.lands.at : null;
}

/** The clubs either side of the best one, by where they finish. */
export function eitherSide({ best, others }: CaddieAnswer): { shorter: Choice | null; longer: Choice | null } {
  const past = (c: Choice) => c.option.past;
  const by = others.filter((c) => c.option.clubId !== best.option.clubId).sort((a, b) => past(a) - past(b));
  return { shorter: by.findLast((c) => past(c) < past(best)) ?? null, longer: by.find((c) => past(c) >= past(best)) ?? null };
}

/** How far to the right (+) or left (−) of the target the ball is sent, measured level with the target. */
export function offLineM(from: LngLat, target: LngLat, aim: LngLat): number {
  const f = localFrame(from);
  const [t, a] = [f.toXY(target), f.toXY(aim)];
  const far = Math.hypot(...t);
  if (far < 1 || Math.hypot(...a) < 1) return 0;
  return far * Math.tan(Math.atan2(t[1], t[0]) - Math.atan2(a[1], a[0])) || 0;
}

/** Nobody can aim finer than this, and it would only change at every step. */
const LEAST_OFF = { m: 2, share: 0.012 };
/**
 * The plain advice with the smart caddie's club in it. How far it is and what it plays like still hold: they are about the
 * target and not the club. `drift` becomes where the smart one aims, with the wind already in it. `asked` is what it was worked
 * out from, and `goes` is where it would put the ball, when that and not the target it was asked about is what the screen shows.
 * The clubs are then compared by the middle of where their shots finish, as `goes` is.
 */
export function withSmart(plain: Extract<ShotAdvice, { kind: 'advice' }>, smart: CaddieAnswer, { setup: { from, target } }: CaddieQuestion, goes: LngLat | null): Extract<ShotAdvice, { kind: 'advice' }> {
  const { shorter, longer } = eitherSide(smart);
  const there = goes && distanceM(from, goes);
  const drift = (c: Choice) => {
    const off = offLineM(from, goes ?? target, c.aim);
    return Math.abs(off) < Math.max(LEAST_OFF.m, LEAST_OFF.share * distanceM(from, goes ?? target)) ? 0 : -off;
  };
  const as = (c: Choice): Option => ({ ...c.option, drift: drift(c), past: there === null ? c.option.past : distanceM(from, c.lands.at) - there });
  const { lands } = smart.best;
  return {
    ...plain,
    answer: { ...plain.answer, best: as(smart.best), shorter: shorter && as(shorter), longer: longer && as(longer), spread: { depth: lands.alongM, side: lands.acrossM } },
  };
}
