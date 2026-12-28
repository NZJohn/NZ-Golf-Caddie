/**
 * A plan for the whole hole, tee to green: a club and a place to put it for each shot.
 *
 * `ahead.ts` works out what every place on the hole is worth, from the green back. Each shot of the plan is then the one that
 * leaves the fewest strokes, played on from where the one before it finishes. So a lay-up is short of the water, and at a
 * distance the player has a club for, because everywhere else costs more and not by a rule of its own.
 */
import { shortName, type Bag } from '../bag/model.ts';
import { dist, distanceM, localFrame, type LngLat, type XY } from '../geo/geo.ts';
import type { Lie } from '../round/types.ts';
import { UNITS, type Units } from '../ui/units.ts';
import { least, lookAhead, MANY, type Tally, type Tried } from './ahead.ts';
import { chooseShot, LIKED, type CaddieAnswer, type CaddieQuestion } from './caddie.ts';
import type { TunedBag } from './calculator.ts';
import type { SwingSize } from './calibrate.ts';
import { stillHolds } from './joined.ts';
import { ON, type Scene, type Surface } from './scene.ts';
import { unmappedWords } from './words.ts';

/** A shot that is settled already. */
export interface FirstShot {
  clubId: string;
  size: SwingSize;
  /** The middle of where it finishes. */
  to: LngLat;
  /** To finish the hole, this one included. */
  strokes: number;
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
  /** Such as "Short of the water" or "Leaves 95 m, your favourite". */
  note: string | null;
}
export interface HolePlan {
  shots: PlannedShot[];
  /** Average strokes to finish, putts included. */
  strokes: number;
  /** Such as "Driver risks the bunkers on the left". */
  warnings: string[];
  /** What isn't on the map here and might matter. */
  missing: string[];
}

/** A ball this near the flag has got there, and the rest is putting or a chip. */
const THERE = 18;
/** With this little in it, the longer club: hitting less than the longest needs a reason. */
const LONGER = 0.08;
/** And with another long one to come after it, this little. What that one leaves is soon enough to be fussy about. */
const FAR_OFF = 0.16;
/** Nearer than this and closer than any swing in the bag, it is a chip or a pitch. */
const CHIP = 65;
const MOST_SHOTS = 6;
/** How many metres from their favourite distance still count for something. */
const LIKED_WITHIN = 12;
/** A shot that goes this share of its usual distance has come off. */
const SOUND = 0.75;
/** Metres each side of the usual way that a shot is tried. */
const ASIDES = Array.from({ length: 15 }, (_, i) => (i - 7) * 4);

export const firstOf = ({ best }: CaddieAnswer): FirstShot => ({ clubId: best.option.clubId, size: best.option.size, to: best.lands.at, strokes: best.strokes });

/** Metres where the first shot finishes can move before the rest needs planning again. */
const SAME_SPOT = 8;
/** Whether a plan made for `was` still does: the same first club, to about the same place, from about the same tee. */
export const planHolds = (was: PlanQuestion, now: PlanQuestion): boolean =>
  stillHolds(was, now) &&
  was.units === now.units &&
  (was.first && now.first ? was.first.clubId === now.first.clubId && was.first.size === now.first.size && distanceM(was.first.to, now.first.to) < SAME_SPOT : was.first === now.first);

export function planHole(q: PlanQuestion, scene: Scene, bag: Bag, tuned: TunedBag): HolePlan | null {
  if (q.setup.competition || q.setup.lie === 'green' || scene.line.length < 2) return null;
  const { setup } = q;
  const u = UNITS[q.units ?? 'metres'];
  const f = localFrame(scene.origin);
  const { flag, swingsFor, placeOn, surfaceOn, mown, allFrom, arcFor, tryShot } = lookAhead(q, scene, bag, tuned);
  const shots: PlannedShot[] = [];
  const warnings: string[] = [];
  let at = f.toXY(setup.from);
  let lie = setup.lie;
  let strokes = 0;
  const answer = q.first === undefined ? chooseShot(q, scene, bag, tuned) : null;
  const first = q.first ?? (answer && firstOf(answer));
  for (let n = 0; n < MOST_SHOTS; n++) {
    const toFlag = dist(at, flag);
    if (n && (toFlag <= THERE || surfaceOn(at[0], at[1]) === ON.green)) break;
    const swings = swingsFor(lie);
    const settled = n ? null : asSettled(swings);
    const all = settled || !n && q.picked ? [] : allFrom(at, swings, lie, ASIDES, MANY);
    const best = settled ?? (n || !q.picked ? choose(all, toFlag) : towards(f.toXY(setup.target), swings));
    if (!best && (!n || toFlag > CHIP)) return null;
    if (!n) strokes = first?.strokes ?? best!.strokes;
    const from = f.toLngLat(at);
    const gets = best ? dist(at, best.end) : Infinity;
    if (!best || (toFlag <= CHIP && gets > toFlag + 12)) {
      shots.push({ from, to: q.flag, clubId: null, clubName: 'Chip or pitch', size: 'half', distanceM: toFlag, note: null });
      break;
    }
    if (gets < 20 || best.blocked) return null;
    const d = dist(best.end, flag);
    const last = d <= THERE || surfaceOn(best.end[0], best.end[1]) === ON.green;
    const club = { clubId: best.arc.club.id, clubName: best.arc.club.name, size: best.arc.t.size };
    if (last) {
      shots.push({ from, to: q.flag, ...club, distanceM: toFlag, note: null });
      break;
    }
    const lastEnd: XY = best.end;
    const why = n || q.picked ? null : notLonger(best, settled ? allFrom(at, swings, lie, ASIDES, MANY) : all);
    if (why) warnings.push(why);
    shots.push({ from, to: f.toLngLat(lastEnd), ...club, distanceM: gets, note: noteOn(best, d, toFlag) });
    at = lastEnd;
    lie = lieAt(lastEnd);
  }
  // One that stops half way isn't a plan.
  return shots.at(-1)?.to === q.flag ? { shots, strokes, warnings, missing: notKnown(q, scene) } : null;

  /** The shot the caddie has already given for here. */
  function asSettled(swings: TunedBag): Tried | null {
    const swing = first && swings.find((x) => x.club.id === first.clubId && x.t.size === first.size);
    if (!swing) return null;
    const end = f.toXY(first!.to);
    const d = dist(at, end) || 1;
    const [ux, uy] = [(end[0] - at[0]) / d, (end[1] - at[1]) / d];
    const arc = arcFor(swing, lie, ux, uy);
    if (!arc) return null;
    const t = tryShot(arc, at, lie, ux, uy, 0, MANY);
    // Where most of them hit a tree, the middle one hasn't gone anywhere, and the plan is for one that got through.
    return { ...t, end: d > SOUND * arc.level || t.blocked ? end : t.end, blocked: false };
  }
  /** Straight at a place the player picked, with whatever finishes nearest to it. */
  function towards(to: XY, swings: TunedBag): Tried | null {
    const d = dist(at, to) || 1;
    const [ux, uy] = [(to[0] - at[0]) / d, (to[1] - at[1]) / d];
    return least(
      swings.flatMap((s) => {
        const arc = arcFor(s, lie, ux, uy);
        const t = arc && tryShot(arc, at, lie, ux, uy, 0, MANY);
        return t ? [{ ...t, cost: Math.abs(dist(at, t.end) - d) + (arc.t.size === 'full' ? 0 : 3) }] : [];
      }),
    );
  }
  function choose(all: Tried[], toFlag: number): Tried | null {
    const reach = Math.max(0, ...all.map((t) => t.arc.level));
    // What they like to leave is only a lay-up's business.
    const liked = (t: Tried): number => (q.favouriteM === null || reach > toFlag - 15 ? 0 : LIKED * Math.exp(-(((dist(t.end, flag) - q.favouriteM) / LIKED_WITHIN) ** 2)));
    const best = least(all.map((t) => ({ ...t, cost: t.cost - liked(t) })));
    if (!best || dist(best.end, flag) <= THERE || liked(best) > LIKED / 2) return best;
    const close = all.filter((t) => {
      const d = dist(t.end, flag);
      return !t.blocked && t.arc.t.size === 'full' && d < toFlag && t.cost <= best.cost + (d > reach ? FAR_OFF : LONGER);
    });
    const far = Math.max(...close.map((t) => t.arc.level));
    return least(close.filter((t) => t.arc.level === far)) ?? best;
  }
  /** A planned shot finishes where it was meant to, so a step or two off the fairway is still taken to be on it. */
  function lieAt([x, y]: XY): Lie {
    const on = surfaceOn(x, y);
    if (on === ON.bunker) return 'fairwayBunker';
    const [, right] = placeOn(x, y);
    const close = [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].some(([dx, dy]) => mown(surfaceOn(x + dx!, y + dy!), right));
    return close ? 'fairway' : 'lightRough';
  }
  /** What the shot is for: what it stops short of, and what it leaves. */
  function noteOn({ end, ux, uy, arc }: Tried, d: number, toFlag: number): string {
    const leaves = `leaves ${u.say(d)}${q.favouriteM !== null && Math.abs(d - q.favouriteM) <= LIKED_WITHIN * 0.7 ? ', your favourite' : ''}`;
    const longest = Math.max(...swingsFor(lie).map((x) => arcFor(x, lie, ux, uy)?.level ?? 0));
    const short = arc.level < longest - 8 && arc.level < toFlag - 30 ? justPast(end, ux, uy) : null;
    const text = short ? `short of the ${short}, ${leaves}` : leaves;
    return `${text[0]!.toUpperCase()}${text.slice(1)}`;
  }
  /** The first water or sand on the same line, within a club or so. */
  function justPast([x, y]: XY, ux: number, uy: number): string | null {
    for (let m = 2; m <= 40; m += 2)
      for (const side of [0, -6, 6]) {
        const on = surfaceOn(x + ux * m + uy * side, y + uy * m - ux * side);
        if (on === ON.water) return 'water';
        if (on === ON.bunker) return 'bunker';
      }
    return null;
  }
  /** Why not the longest club, when it isn't. */
  function notLonger(best: Tried, all: Tried[]): string | null {
    const longest = Math.max(...all.map((t) => (t.arc.t.size === 'full' ? t.arc.level : 0)));
    if (best.arc.level >= longest - 1 || dist(best.end, flag) <= THERE) return null;
    const long = least(all.filter((t) => t.arc.level === longest))!;
    const name = long.arc.club.name;
    if (long.blocked) return `Trees are in the way of the ${low(name)}`;
    const tally = (t: Tried): Tally => {
      const got: Tally = new Map();
      tryShot(t.arc, at, lie, t.ux, t.uy, 0, MANY, got);
      return got;
    };
    const [more, less] = [tally(long), tally(best)];
    let worst: { kind: Surface; cost: number; sides: Set<string> } | null = null;
    for (const [kind, each] of TROUBLE) {
      let cost = 0;
      const sides = new Set<string>();
      for (const side of ['left', 'middle', 'right']) {
        const extra = (more.get(`${kind}/${side}`) ?? 0) - (less.get(`${kind}/${side}`) ?? 0);
        cost += extra * each;
        if (extra > 0.02) sides.add(side);
      }
      if (cost > 0.02 && (!worst || cost > worst.cost)) worst = { kind, cost, sides };
    }
    if (!worst) {
      const left = dist(long.end, flag);
      return left < CHIP ? `${name} leaves an awkward ${u.say(left)}` : `${name} gains too little to risk`;
    }
    if (worst.kind === 'rough') {
      const end = runsOut(long);
      return end ? `${name} runs out of fairway at ${u.say(end)}` : `The fairway is narrow for the ${low(name)}`;
    }
    const side = worst.sides.size === 1 && !worst.sides.has('middle') ? ` on the ${[...worst.sides][0]!}` : '';
    return `${name} risks ${{ water: 'the water', bunker: 'the bunkers', trees: 'the trees', out: 'out of bounds' }[worst.kind as 'water' | 'bunker' | 'trees' | 'out']}${side}`;
  }
  /** Where the fairway ends on the way there, if that is before the ball stops. */
  function runsOut({ ux, uy, end }: Tried): number | null {
    const far = dist(at, end);
    let last = 0;
    for (let m = 40; m <= far; m += 2) if (surfaceOn(at[0] + ux * m, at[1] + uy * m) === ON.fairway) last = m;
    return last && last < far - 4 ? last : null;
  }
}
const low = (name: string): string => `${name[0]!.toLowerCase()}${name.slice(1)}`;
/** About what each costs, in strokes, to tell which matters most. */
const TROUBLE: [Surface, number][] = [['water', 1.2], ['out', 2], ['trees', 0.7], ['bunker', 0.5], ['rough', 0.2]];

/** In the words the board uses. */
const notKnown = ({ setup }: PlanQuestion, { known, ground }: Scene): string[] =>
  [unmappedWords(known), !ground && 'No laser heights here, so hills aren’t counted', !setup.wind && 'No forecast, so wind isn’t counted'].filter((x) => !!x) as string[];

/** "D, 3w, SW", for where there is no room for more. */
export const planShort = ({ shots }: HolePlan): string => shots.map((s) => (s.clubId === null ? 'chip' : `${s.size === 'full' ? '' : s.size === 'half' ? '½ ' : '¾ '}${shortName({ name: s.clubName })}`)).join(', ');
/** "Driver, 3-wood, then half sand wedge". */
export function planLine({ shots }: HolePlan): string {
  const names = shots.map((s, i) => {
    const name = i ? low(s.clubName) : s.clubName;
    return s.clubId === null ? 'a chip or pitch' : s.size === 'full' ? name : `${s.size === 'half' ? (i ? 'half' : 'Half') : '¾'} ${low(s.clubName)}`;
  });
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')}, then ${names.at(-1)!}`;
}
