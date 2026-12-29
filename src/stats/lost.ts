/**
 * Where the player loses shots, and how the caddie's club compares with their own. Pure. Uses the caddie's own strokes
 * table, so everything is approximate.
 *
 * What luck alone would do is worked out from the player's own ups and downs, and a part of the game is only called a
 * weakness when it costs more than luck and more than our table could be out by.
 */
import { UNITS, type Units } from '../ui/units.ts';
import { costOf, own, partCost, playerOff, toldOf, type Hit, type Told } from './cost.ts';
import { practise } from './practise.ts';
import { PARTS, type HoleFact, type Part, type RoundFacts } from './types.ts';

export interface PartLoss {
  part: Part;
  /** Strokes lost (+) or gained (−) for 18 holes, against the target handicap. */
  lost: number;
  /** Nine times in ten, luck moves that by no more than this either way. More where a phone that is out could be what moved it. */
  luck: number;
  /** It costs more than luck, and more than our table could be out by. */
  stands: boolean;
  /** Lately against the player's own rounds before that, for 18 holes. More lost is +. Null with too few holes marked. */
  againstSelf: number | null;
  /** Whether that is more than luck. */
  changed: 'worse' | 'better' | null;
  shots: number;
}
export interface Practise {
  part: Part;
  title: string;
  /** Why, with the player's own numbers in it. */
  why: string;
  /** What to do about it, in a line. */
  how: string;
}
export interface WhereLost {
  /** The handicap it is held against. */
  target: number;
  /** In the order of `PARTS`. */
  parts: PartLoss[];
  /** Those that stand out and can't be told apart, worst first. The tee comes before the shots to the green, because it makes them harder, and so do chips before putts. */
  worst: Part[];
  /** The first of `worst` costs more than each part that isn't in `worst`, and not by luck. Only then is it "most". */
  most: boolean;
  practise: Practise[];
  /** Holes that had every shot marked, out of those played. Few of them means a rough answer. */
  holesUsed: number;
  holesPlayed: number;
  /** Played to the green with every shot marked, but no first putt: they would count with one more tap. */
  noPutt: number;
  /** Holes still needed before anything is said. */
  holesNeeded: number;
  /**
   * How many shots a round better (+) or worse the holes that count went than all of them. 0 unless that is too much to be luck. Someone who
   * never marks their chips is left with the holes that needed none, and those would say that they hit every green.
   */
  unlike: number;
  /** About how many shots a round a part would have to cost to stand out, over these holes: the part that needs least, and the one that needs most. */
  needsToBe: { least: number; most: number };
  /** Rounds on each side of `againstSelf`. */
  self: { lately: number; before: number } | null;
}

/** Holes with every shot marked before anything is said. Three rounds: with fewer, luck alone moves a part by three shots or more. */
export const FEWEST_HOLES = 54;
/**
 * How much one course differs from another in what it costs the same golfer, for 18 holes: tight fairways and small greens cost
 * shots without anyone being weak at anything. A standard deviation, from the practice engine on 53 of our courses.
 */
const COURSE: Record<Part, number> = { driving: 1.2, approach: 3, short: 0.8, putting: 0.7 };
/** Less than this a round isn't worth anyone's practice. */
const LEAST = 0.5;
/** Normal scores: one time in 20 any of the four parts would be called weak by luck, and the range that holds nine times in ten. */
const [SURE, NINE_IN_TEN] = [2.24, 1.645];
/** The same for a change either way in any of the four, and for the caddie’s club against theirs. */
const SURE_OF_CHANGE = 2.5;
const LEAST_CHANGE = 0.75;
/** The newest rounds held against the ones before: ten full ones at most. */
const LATELY = 180;

/**
 * How much of that is left. 1 for holes all on one course, and less when they are shared out over several. Given two lots of holes,
 * it is for the difference between them, and nothing when both are the same mix of courses.
 */
function courseShare(told: Told[], against: Told[] = []): number {
  const share = new Map<string, number>();
  for (const t of told) share.set(t.course, (share.get(t.course) ?? 0) + 1 / told.length);
  for (const t of against) share.set(t.course, (share.get(t.course) ?? 0) - 1 / against.length);
  return Math.hypot(...share.values());
}

/** More than this a round, and by more than luck, and the holes that count aren't like the rest. */
const [UNLIKE, SURE_UNLIKE] = [2, 2.5];
function unlikeRest(rounds: RoundFacts[], told: Told[]): number {
  const over = (list: HoleFact[]) => list.flatMap((h) => (h.strokes === null || h.par === null ? [] : [h.strokes - h.par]));
  const used = new Set(told.map((t) => t.hole));
  const all = rounds.flatMap((r) => r.holes);
  const [a, b] = [over(all.filter((h) => used.has(h))), over(all.filter((h) => !used.has(h)))];
  if (a.length < 2 || b.length < 2) return 0;
  const mean = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;
  const about = (v: number[]) => v.reduce((x, y) => x + (y - mean(v)) ** 2, 0) / (v.length - 1) / v.length;
  const gap = mean(b) - mean(a);
  const better = (18 * gap * b.length) / (a.length + b.length);
  return Math.abs(better) > UNLIKE && Math.abs(gap) > SURE_UNLIKE * Math.sqrt(about(a) + about(b)) ? better : 0;
}

const isPart = (part: Part) => (h: Hit) => h.part === part;

/** `target` is the handicap to be held against. What that takes is ours to estimate, whatever strokes table the player typed for themselves. */
export function whereLost(rounds: RoundFacts[], target: number, units: Units = UNITS.metres): WhereLost | null {
  const mine = own(rounds);
  const holesPlayed = mine.reduce((n, r) => n + r.holes.filter((h) => h.strokes !== null || h.pickedUp).length, 0);
  if (!holesPlayed) return null;
  const told = toldOf(mine, playerOff(target));
  const holesUsed = told.length;
  const share = courseShare(told);
  const holesNeeded = Math.max(0, FEWEST_HOLES - holesUsed);
  const costs = new Map(PARTS.map((p) => [p, partCost(told, p)]));
  /** What a part has to cost for 18 holes to stand out from luck and from the courses played. */
  const enough = (part: Part): number => Math.max(LEAST, SURE * Math.hypot(costs.get(part)!.se, COURSE[part] * share));
  /**
   * What a chip costs and what the putt after it saves both go by how long that putt was, and a phone that is further out than it says makes
   * short putts look long. So where chips look poor and putts look better than luck makes them, that much of both could be the phone and
   * not the player.
   */
  const putts = costs.get('putting')!;
  const phone = Math.max(0, Math.min(costs.get('short')!.lost, -putts.lost - NINE_IN_TEN * putts.se));
  const blurred = (part: Part): number => (part === 'short' || part === 'putting' ? phone : 0);
  const unlike = holesNeeded ? 0 : unlikeRest(mine, told);
  const silent = holesNeeded > 0 || unlike !== 0;
  const lately = silent ? null : againstSelf(mine, told);
  const parts = PARTS.map((part): PartLoss => {
    const { lost, se, shots } = costs.get(part)!;
    const { by = null, changed = null } = lately?.parts.get(part) ?? {};
    return { part, lost, luck: Math.max(NINE_IN_TEN * se, blurred(part)), stands: !silent && lost - blurred(part) > enough(part), againstSelf: by, changed, shots };
  });
  const standing = parts.filter((p) => p.stands).sort((a, b) => b.lost - a.lost);
  const top = standing[0];
  /** What one part costs over another, hole by hole, so that luck is counted once. */
  const over = (a: Part, b: Part): boolean => {
    const d = costOf(told, (t) => t.cost[a] - t.cost[b], 0);
    return d.lost > 1.28 * Math.hypot(d.se, COURSE[a] * share, COURSE[b] * share);
  };
  let worst = standing.filter((p) => p === top || !over(top!.part, p.part)).map((p) => p.part);
  // From the trees every shot to the green is harder, so with a weak tee shot the two can't be told apart, and the tee comes first.
  const tee = standing.some((p) => p.part === 'driving') && worst.includes('approach');
  if (tee) worst = ['driving', ...worst.filter((p) => p !== 'driving')];
  // A poor chip leaves a longer putt, and no phone measures either to the metre. So putting only takes the blame alone when it clearly costs more.
  const chips = top?.part === 'putting' && costs.get('short')!.lost > LEAST && !over('putting', 'short');
  if (chips) worst = ['short', ...worst.filter((p) => p !== 'short')];
  const w: Omit<WhereLost, 'practise'> = {
    target,
    parts,
    worst,
    most: !!top && !tee && !chips && parts.every((p) => worst.includes(p.part) || over(top.part, p.part)),
    holesUsed,
    holesPlayed,
    noPutt: mine.reduce((n, r) => n + r.holes.filter((h) => h.toGreen && !h.whole && !h.shots.some((x) => x.part === 'putting')).length, 0),
    holesNeeded,
    unlike,
    needsToBe: { least: Math.min(...PARTS.map(enough)), most: Math.max(...PARTS.map(enough)) },
    self: lately && { lately: lately.lately, before: lately.before },
  };
  let toDo: Practise[] | null = null;
  return {
    ...w,
    // Worked out when it is asked for, because "Your game" only wants to know which part it is.
    get practise() {
      return (toDo ??= silent ? [] : practise(w, told, (part) => COURSE[part] * share, blurred, units));
    },
  };
}

/** The newest rounds against the ones before them. Our figures are out by the same for both, so only luck and a change of courses count here. */
function againstSelf(rounds: RoundFacts[], told: Told[]): { lately: number; before: number; parts: Map<Part, { by: number; changed: PartLoss['changed'] }> } | null {
  const order = [...rounds].sort((a, b) => b.startedAt - a.startedAt).map((r) => r.id);
  const wanted = Math.min(LATELY, told.length / 2);
  const recent = new Set<string>();
  let n = 0;
  for (const id of order) {
    if (n >= wanted) break;
    recent.add(id);
    n += told.filter((t) => t.round === id).length;
  }
  const [now, then] = [told.filter((t) => recent.has(t.round)), told.filter((t) => !recent.has(t.round))];
  if (Math.min(now.length, then.length) < FEWEST_HOLES) return null;
  const share = courseShare(now, then);
  const count = (list: Told[]) => new Set(list.map((t) => t.round)).size;
  return {
    lately: count(now),
    before: count(then),
    parts: new Map(PARTS.map((p) => {
      const [a, b] = [partCost(now, p), partCost(then, p)];
      const by = a.lost - b.lost;
      const sure = Math.abs(by) > Math.max(LEAST_CHANGE, SURE_OF_CHANGE * Math.hypot(a.se, b.se, COURSE[p] * share));
      return [p, { by, changed: sure ? (by > 0 ? 'worse' : 'better') : null }];
    })),
  };
}

// ---- The caddie's club or theirs ----

export interface Side {
  shots: number;
  /** Shots that did at least as well as usual from there. */
  well: number;
  /** Strokes lost a shot, on average. */
  lost: number;
}
/** Shots where the player hit the caddie's club against those where they chose another, by strokes lost on average. */
export interface CaddieCheck {
  /** Drives, shots to the green and short shots, where there are any. Added together they would mislead: a chip goes well more often than a drive. */
  parts: { part: Part; followed: Side; own: Side }[];
  /** All of them, in number. */
  followed: number;
  own: number;
  /** Strokes a shot saved by the caddie's club (+) or by their own (−), like against like: drives with drives. Null when no kind of shot has both. */
  saves: number | null;
  /** 'few' until both sides have enough shots, and 'close' when luck could explain it. */
  says: 'few' | 'close' | 'caddie' | 'own';
  /** Shots still needed on the smaller side. */
  needed: number;
}
const FEWEST_SHOTS = 30;
/** Less than this a shot isn't worth telling anyone. */
const LEAST_SAVED = 0.05;

/** Null when there is no shot to go by. `handicap` is the player's own. */
export function caddieCheck(rounds: RoundFacts[], handicap: number): CaddieCheck | null {
  const hits = toldOf(own(rounds), playerOff(handicap)).flatMap((t) => t.hits).filter(({ shot, part }) => part !== 'putting' && shot.advised && shot.clubId);
  if (!hits.length) return null;
  // Another size of swing is another choice. One that wasn't noted is taken to be the one advised.
  const took = ({ shot }: Hit) => shot.clubId === shot.advised!.clubId && (shot.size === null || shot.size === shot.advised!.size);
  const [with_, without] = [hits.filter(took), hits.filter((h) => !took(h))];
  const mean = (list: Hit[]) => (list.length ? list.reduce((a, h) => a + h.lost, 0) / list.length : 0);
  const side = (list: Hit[]): Side => ({ shots: list.length, well: list.filter((h) => h.lost <= 0).length, lost: mean(list) });
  let [sum, weight, variance] = [0, 0, 0];
  const parts: CaddieCheck['parts'] = [];
  for (const part of PARTS) {
    const [a, b] = [with_.filter(isPart(part)), without.filter(isPart(part))];
    if (a.length + b.length) parts.push({ part, followed: side(a), own: side(b) });
    if (!a.length || !b.length) continue;
    const w = (a.length * b.length) / (a.length + b.length);
    const [ma, mb] = [mean(a), mean(b)];
    sum += w * (mb - ma);
    weight += w;
    // Both sides go by one spread, so three shots that happen to match don't look certain.
    const spread = [...a.map((h) => h.lost - ma), ...b.map((h) => h.lost - mb)].reduce((x, v) => x + v * v, 0) / Math.max(1, a.length + b.length - 2);
    variance += w * spread;
  }
  const saves = weight ? sum / weight : null;
  const needed = Math.max(0, FEWEST_SHOTS - Math.min(with_.length, without.length));
  const clear = saves !== null && Math.abs(saves) > Math.max(LEAST_SAVED, SURE_OF_CHANGE * (Math.sqrt(variance) / weight));
  return { parts, followed: with_.length, own: without.length, saves, says: needed || saves === null ? 'few' : !clear ? 'close' : saves > 0 ? 'caddie' : 'own', needed };
}
