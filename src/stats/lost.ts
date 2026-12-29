/**
 * Where the player loses shots, and how the caddie's club compares with their own. Pure. Uses the caddie's own strokes
 * table, so everything is approximate.
 *
 * What luck alone would do is worked out from the player's own ups and downs, and a part of the game is only called a
 * weakness when it costs more than luck and more than our table could be out by.
 */
import type { StrokesTable } from '../caddie/caddie.ts';
import { UNITS, type Units } from '../ui/units.ts';
import { costOf, own, strokesOf, toldOf, type Hit, type Told } from './cost.ts';
import { practise } from './practise.ts';
import { PARTS, type Part, type RoundFacts } from './types.ts';

export interface PartLoss {
  part: Part;
  /** Strokes lost (+) or gained (−) for 18 holes, against the target handicap. */
  lost: number;
  /** Nine times in ten, luck moves that by no more than this either way. */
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
  /** Those that stand out, worst first. */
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
  /** About how many shots a round a part would have to cost to stand out, over this many holes. */
  needsToBe: number;
  /** Rounds on each side of `againstSelf`. */
  self: { lately: number; before: number } | null;
}

/** Holes with every shot marked before anything is said. Three rounds: with fewer, luck alone moves a part by three shots or more. */
export const FEWEST_HOLES = 54;
/** For 18 holes. Our table is round figures, so a part has to cost more than this before the player hears it is weak. An estimate. */
const TABLE_OUT = 0.5;
/** Normal scores: one time in 20 any of the four parts would be called weak by luck, and the range that holds nine times in ten. */
const [SURE, NINE_IN_TEN] = [2.24, 1.645];
/** The same for a change either way in any of the four. */
const SURE_OF_CHANGE = 2.5;
const LEAST_CHANGE = 0.75;
/** The newest rounds held against the ones before: ten full ones at most. */
const LATELY = 180;

const isPart = (part: Part) => (h: Hit) => h.part === part;

/**
 * `target` is the handicap to be held against, and null stands for 20, as the table has it. `table` is only for tests: what
 * another handicap takes is ours to estimate, whatever the player typed for themselves.
 */
export function whereLost(rounds: RoundFacts[], table: StrokesTable | null, target: number | null, units: Units = UNITS.metres): WhereLost | null {
  const mine = own(rounds);
  const holesPlayed = mine.reduce((n, r) => n + r.holes.filter((h) => h.strokes !== null || h.pickedUp).length, 0);
  if (!holesPlayed) return null;
  const against = target ?? 20;
  const told = toldOf(mine, strokesOf(table, against));
  const holesUsed = told.length;
  const holesNeeded = Math.max(0, FEWEST_HOLES - holesUsed);
  const costs = new Map(PARTS.map((p) => [p, costOf(told, isPart(p))]));
  const lately = holesNeeded ? null : againstSelf(mine, told);
  const parts = PARTS.map((part): PartLoss => {
    const { lost, se, shots } = costs.get(part)!;
    const { by = null, changed = null } = lately?.parts.get(part) ?? {};
    return { part, lost, luck: NINE_IN_TEN * se, stands: !holesNeeded && lost - SURE * se > TABLE_OUT, againstSelf: by, changed, shots };
  });
  const standing = parts.filter((p) => p.stands).sort((a, b) => b.lost - a.lost);
  const top = standing[0];
  /** What one part costs over another, hole by hole, so that luck is counted once. */
  const over = (a: Part, b: Part): boolean => {
    const d = costOf(told.map((t) => ({ ...t, hits: t.hits.map((h) => (h.part === b ? { ...h, lost: -h.lost } : h)) })), (h) => h.part === a || h.part === b);
    return d.lost > 1.28 * d.se;
  };
  const worst = standing.filter((p) => p === top || !over(top!.part, p.part)).map((p) => p.part);
  const w: Omit<WhereLost, 'practise'> = {
    target: against,
    parts,
    worst,
    most: !!top && parts.every((p) => worst.includes(p.part) || over(top.part, p.part)),
    holesUsed,
    holesPlayed,
    noPutt: mine.reduce((n, r) => n + r.holes.filter((h) => h.toGreen && !h.whole && !h.shots.some((x) => x.part === 'putting')).length, 0),
    holesNeeded,
    needsToBe: TABLE_OUT + SURE * Math.max(...parts.map((p) => costs.get(p.part)!.se)),
    self: lately && { lately: lately.lately, before: lately.before },
  };
  return { ...w, practise: holesNeeded ? [] : practise(w, told, units) };
}

/** The newest rounds against the ones before them. Our table is out by the same for both, so only luck counts here. */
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
  const count = (list: Told[]) => new Set(list.map((t) => t.round)).size;
  return {
    lately: count(now),
    before: count(then),
    parts: new Map(PARTS.map((p) => {
      const [a, b] = [costOf(now, isPart(p)), costOf(then, isPart(p))];
      const by = a.lost - b.lost;
      const sure = Math.abs(by) > Math.max(LEAST_CHANGE, SURE_OF_CHANGE * Math.hypot(a.se, b.se));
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
  followed: Side;
  own: Side;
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

/** `table` is the player's own if they typed one, or else goes by `handicap`. Null when there is no shot to go by. */
export function caddieCheck(rounds: RoundFacts[], table: StrokesTable | null, handicap: number | null = null): CaddieCheck | null {
  const hits = toldOf(own(rounds), strokesOf(table, handicap ?? 20)).flatMap((t) => t.hits).filter(({ shot, part }) => part !== 'putting' && shot.advised && shot.clubId);
  if (!hits.length) return null;
  // Another size of swing is another choice. One that wasn't noted is taken to be the one advised.
  const took = ({ shot }: Hit) => shot.clubId === shot.advised!.clubId && (shot.size === null || shot.size === shot.advised!.size);
  const [with_, without] = [hits.filter(took), hits.filter((h) => !took(h))];
  const mean = (list: Hit[]) => (list.length ? list.reduce((a, h) => a + h.lost, 0) / list.length : 0);
  const side = (list: Hit[]): Side => ({ shots: list.length, well: list.filter((h) => h.lost <= 0).length, lost: mean(list) });
  let [sum, weight, variance] = [0, 0, 0];
  for (const part of PARTS) {
    const [a, b] = [with_.filter(isPart(part)), without.filter(isPart(part))];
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
  const clear = saves !== null && Math.abs(saves) > Math.max(LEAST_SAVED, 2 * (Math.sqrt(variance) / weight));
  return { followed: side(with_), own: side(without), saves, says: needed || saves === null ? 'few' : !clear ? 'close' : saves > 0 ? 'caddie' : 'own', needed };
}
