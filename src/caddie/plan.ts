/**
 * A plan for the whole hole, tee to green: a club and a place to put it for each shot.
 *
 * It is the caddie asked again from where each shot finishes, so the plan never says one club and the board another once the
 * player gets there. What makes a lay-up a good one (short of the water, at the distance they like) is the caddie's to know.
 */
import { shortName, type Bag } from '../bag/model.ts';
import { distanceM, localFrame, nearestOnLine, type LngLat } from '../geo/geo.ts';
import type { Lie } from '../round/types.ts';
import { UNITS, type Units } from '../ui/units.ts';
import { chooseShot, type CaddieAnswer, type CaddieQuestion } from './caddie.ts';
import type { TunedBag } from './calculator.ts';
import type { SwingSize } from './calibrate.ts';
import { stillHolds } from './joined.ts';
import { surfaceAt, type Scene, type Surface } from './scene.ts';
import { unmappedWords } from './words.ts';

/** A shot that is settled already. */
export interface FirstShot {
  clubId: string;
  clubName: string;
  size: SwingSize;
  /** The middle of where it finishes. */
  to: LngLat;
  /** To finish the hole, this one included. */
  strokes: number;
  /** Why it isn't a longer club, when there is one. */
  why: string | null;
}
export interface PlanQuestion extends CaddieQuestion {
  /** The shot on the screen now, so that the plan starts with the same one. Without it the caddie is asked again. */
  first?: FirstShot | null;
  /** What the notes are in. Metres if it isn't said. */
  units?: Units['long'];
}

export interface PlannedShot {
  from: LngLat;
  /** Where it finishes. For the last one, the flag. */
  to: LngLat;
  /** Null for a chip or a pitch shorter than any swing in the bag. */
  clubId: string | null;
  clubName: string;
  size: SwingSize;
  distanceM: number;
  /** Such as "Short of the water, leaves 120 m" or "Leaves 95 m, your favourite". For the last one, only if it doesn't quite get there. */
  note: string | null;
}
export interface HolePlan {
  shots: PlannedShot[];
  /** Average strokes to finish, putts included. */
  strokes: number;
  /** Such as "Driver brings the bunkers on the left into play". */
  warnings: string[];
  /** What isn't on the map here and might matter. */
  missing: string[];
}

/** A ball this near the flag has got there, and the rest is putting or a chip. */
const THERE = 18;
/** And one that stops further short of the flag than this, and not on the green, doesn't really reach. */
const SHORT = 6;
/** Nearer than this with no swing for it, it is a chip or a pitch. */
const CHIP = 65;
/** A shot has to get somewhere to be worth planning. */
const LEAST = 20;
const MOST_SHOTS = 6;
/** This near their favourite distance counts as it. */
const LIKED_WITHIN = 8;
/** With no fairway drawn, this near the middle of the hole is the likeliest place for one. */
const MIDDLE = 25;

/** Where trees catch most of them, the middle one stops this far short of the shot that was meant. The plan is for one that got through. */
const CAUGHT = 0.75;
export function firstOf({ best, others, why }: CaddieAnswer, from: LngLat): FirstShot {
  const { option, lands } = best;
  const a = (lands.bearing * Math.PI) / 180;
  return {
    clubId: option.clubId,
    clubName: option.name,
    size: option.size,
    to: distanceM(from, lands.at) >= CAUGHT * option.finish ? lands.at : localFrame(from).toLngLat([option.finish * Math.sin(a), option.finish * Math.cos(a)]),
    strokes: best.strokes,
    why: others.some((o) => o.option.finish > option.finish + 5) ? why : null,
  };
}

/** Metres where the first shot finishes can move before the rest needs planning again. */
const SAME_SPOT = 8;
/** Whether a plan made for `was` still does: the same first club, to about the same place, from about the same tee. */
export const planHolds = (was: PlanQuestion, now: PlanQuestion): boolean =>
  stillHolds(was, now) &&
  was.units === now.units &&
  (was.first && now.first ? was.first.clubId === now.first.clubId && was.first.size === now.first.size && distanceM(was.first.to, now.first.to) < SAME_SPOT : was.first === now.first);

/** Null when there is no getting to the green from here with what is in the bag. */
export function planHole(...of: Parameters<typeof planSteps>): HolePlan | null {
  const steps = planSteps(...of);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}
/** The same, a shot at a time. The worker looks for something more pressing in between: a plan can wait, and a player who has just said they are in the rough can't. */
export function* planSteps(q: PlanQuestion, scene: Scene, bag: Bag, tuned: TunedBag): Generator<undefined, HolePlan | null, undefined> {
  const { setup, flag } = q;
  if (setup.competition || setup.lie === 'green') return null;
  const u = UNITS[q.units ?? 'metres'];
  const f = localFrame(scene.origin);
  const shots: PlannedShot[] = [];
  const warnings: string[] = [];
  let from = setup.from;
  let lie: Lie = setup.lie;
  let strokes = 0;
  for (let n = 0; n < MOST_SHOTS; n++) {
    const toFlag = distanceM(from, flag);
    if (n && (toFlag <= THERE || surfaceAt(scene, from) === 'green')) return done(shots.at(-1)!);
    if (n) yield;
    const shot = (!n && q.first) || ask(n);
    if (!shot) {
      if (!n || toFlag > CHIP) return null;
      shots.push({ from, to: flag, clubId: null, clubName: 'Chip or pitch', size: 'half', distanceM: toFlag, note: null });
      return done();
    }
    const { clubId, clubName, size, to } = shot;
    const left = distanceM(to, flag);
    if (!n) strokes = shot.strokes;
    if (left <= THERE || surfaceAt(scene, to) === 'green') {
      const short = surfaceAt(scene, to) === 'green' ? 0 : toFlag - distanceM(from, to);
      shots.push({ from, to: flag, clubId, clubName, size, distanceM: toFlag, note: short > SHORT ? `To the flag, usually about ${u.say(short)} short` : null });
      return done();
    }
    if (distanceM(from, to) < LEAST) return null;
    if (!n && shot.why && !q.picked) warnings.push(shot.why);
    const stopsAt = shot.why || n ? justPast(from, to) : null;
    const leaves = `leaves ${u.say(left)}${q.favouriteM !== null && Math.abs(left - q.favouriteM) <= LIKED_WITHIN ? ', your favourite' : ''}`;
    shots.push({ from, to, clubId, clubName, size, distanceM: distanceM(from, to), note: upper(stopsAt ? `short of the ${stopsAt}, ${leaves}` : leaves) });
    from = to;
    lie = lieAt(to);
  }
  return null;

  function done(last?: PlannedShot): HolePlan {
    if (last) Object.assign(last, { to: flag, note: null });
    return { shots, strokes, warnings, missing: notKnown(q, scene) };
  }
  /** What the caddie would say there, from a ball that is where the plan has it. */
  function ask(n: number): FirstShot | null {
    const { was: _, picked, ...rest } = q;
    const answer = chooseShot({ ...rest, picked: !n && !!picked, setup: { ...setup, from, lie, target: n ? flag : setup.target, ...(n && { laserM: null, accuracyM: null }) } }, scene, bag, tuned);
    return answer && firstOf(answer, from);
  }
  /** A planned shot finishes where it was meant to, so a step or two off the fairway is still taken to be on it. */
  function lieAt(at: LngLat): Lie {
    const on = surfaceAt(scene, at);
    if (on === 'bunker') return 'fairwayBunker';
    const [x, y] = f.toXY(at);
    const near = (...kinds: Surface[]) => [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].some(([dx, dy]) => kinds.includes(surfaceAt(scene, f.toLngLat([x + dx!, y + dy!]))!));
    if (near('fairway', 'tee')) return 'fairway';
    return !scene.known.fairways && nearestOnLine([x, y], scene.line).distance < MIDDLE ? 'fairway' : 'lightRough';
  }
  /** The first water or sand further on in the same line, within a club or so. */
  function justPast(a: LngLat, b: LngLat): string | null {
    const [[ax, ay], [bx, by]] = [f.toXY(a), f.toXY(b)];
    const d = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / d, (by - ay) / d];
    for (let m = 4; m <= 40; m += 2)
      for (const side of [0, -6, 6]) {
        const on = surfaceAt(scene, f.toLngLat([bx + ux * m + uy * side, by + uy * m - ux * side]));
        if (on === 'water' || on === 'bunker') return on;
      }
    return null;
  }
}

/** In the words the board uses. */
const notKnown = ({ setup }: PlanQuestion, { known, ground }: Scene): string[] =>
  [unmappedWords(known), !ground && 'No laser heights here, so hills aren’t counted', !setup.wind && 'No forecast, so wind isn’t counted'].filter((x) => !!x) as string[];

const upper = (s: string): string => `${s[0]!.toUpperCase()}${s.slice(1)}`;
/** "D, 3w, SW", for where there is no room for more. */
export const planShort = ({ shots }: HolePlan): string => shots.map((s) => (s.clubId === null ? 'chip' : `${s.size === 'full' ? '' : s.size === 'half' ? '½ ' : '¾ '}${shortName({ name: s.clubName })}`)).join(', ');
/** "Driver, then 8-iron", or "Driver, 3-wood, half sand wedge". */
export function planLine({ shots }: HolePlan): string {
  const names = shots.map((s, i) => {
    const name = s.clubId === null ? 'chip or pitch' : `${{ full: '', half: 'half ', threeQuarter: '¾ ' }[s.size]}${s.clubName[0]!.toLowerCase()}${s.clubName.slice(1)}`;
    return i ? name : upper(name);
  });
  return names.join(names.length === 2 ? ', then ' : ', ');
}
