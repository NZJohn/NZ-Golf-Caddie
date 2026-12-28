/** Puts the smart caddie's answer together with the plain one for the screen, and says how long one holds. Pure. */
import { distanceM, localFrame, type LngLat } from '../geo/geo.ts';
import type { Option } from './calculator.ts';
import type { CaddieAnswer, CaddieQuestion, Choice } from './caddie.ts';
import type { ShotAdvice } from './shot.ts';

/** Metres they can walk before an answer from where they were is no good any more. A new one takes about a second, and that is two steps. */
const STEPS_M = 12;
/** And metres the target can be moved from where it was, over and above that. */
const NUDGE_M = 5;

/** Everything about a question but where the ball and the target are, what the ground is like in between, and what was said before. */
const rest = ({ setup: { from: _, target: __, accuracyM: ___, ...setup }, flag, scene, strategy, strokes, favouriteM, picked }: CaddieQuestion): string =>
  JSON.stringify([setup, flag, scene, strategy, strokes, favouriteM, picked ?? false]);
/**
 * Whether an answer to `was` still does for `now`: the same shot, give or take a few steps. While someone walks to their
 * ball the last answer stays up until the next one comes, or the club would change to the plain one and back at every step.
 */
export function stillHolds(was: CaddieQuestion, now: CaddieQuestion): boolean {
  const walked = distanceM(was.setup.from, now.setup.from);
  const moved = distanceM(was.setup.target, now.setup.target);
  return walked <= Math.max(STEPS_M, now.setup.accuracyM ?? 0) && moved <= walked + NUDGE_M && rest(was) === rest(now);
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

/**
 * The plain advice with the smart caddie's club in it. How far it is and what it plays like still hold: they are about the
 * target and not the club. `drift` becomes where the smart one aims, with the wind already in it. `asked` is what it was worked
 * out from, and `goes` is where it would put the ball, when that and not the target it was asked about is what the screen shows.
 * The clubs are then compared by the middle of where their shots finish, as `goes` is.
 */
export function withSmart(plain: Extract<ShotAdvice, { kind: 'advice' }>, smart: CaddieAnswer, { setup: { from, target } }: CaddieQuestion, goes: LngLat | null): Extract<ShotAdvice, { kind: 'advice' }> {
  const { shorter, longer } = eitherSide(smart);
  const there = goes && distanceM(from, goes);
  const as = (c: Choice): Option => ({ ...c.option, drift: -offLineM(from, goes ?? target, c.aim), past: there === null ? c.option.past : distanceM(from, c.lands.at) - there });
  const { lands } = smart.best;
  return {
    ...plain,
    answer: { ...plain.answer, best: as(smart.best), shorter: shorter && as(shorter), longer: longer && as(longer), spread: { depth: lands.alongM, side: lands.acrossM } },
    missing: [...new Set([...plain.missing, ...smart.missing])],
  };
}
