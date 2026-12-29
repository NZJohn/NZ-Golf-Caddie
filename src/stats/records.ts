/** The player's best on each course: rounds, nines, holes and drives. Pure. */
import type { Gender } from '../course/mine.ts';
import { isOwn } from './summary.ts';
import type { HoleFact, RoundFacts } from './types.ts';

/** A score, the round it came from and what par was for it. */
export interface Best {
  strokes: number;
  par: number | null;
  round: { id: string; at: number };
}
export interface LayoutRecord {
  /** `RoundFacts.layout`. */
  layout: string;
  times: number;
  /** Null until every hole of a round has a score. */
  best: Best | null;
  /** Over the rounds with every hole scored. */
  average: number | null;
  scored: number;
}
export type Nine = 'front' | 'back' | 'nine';
/** The same tees on the same course. A record on the whites isn't one on the reds. */
export interface TeeRecords {
  key: string;
  /** Null when there was no card. */
  name: string | null;
  gender: Gender;
  layouts: LayoutRecord[];
  nines: (Best & { nine: Nine })[];
}
export interface HoleRecord {
  holeId: string;
  number: number;
  par: number | null;
  times: number;
  average: number;
  best: number;
  /** Average against the par of the day. Null without one. */
  over: number | null;
}
export interface Drive {
  metres: number;
  hole: number;
  round: { id: string; at: number };
  courseName: string;
}
export interface CourseRecords {
  courseId: string;
  courseName: string;
  rounds: number;
  lastAt: number;
  tees: TeeRecords[];
  /** In the order of the card. */
  holes: HoleRecord[];
  birdies: number;
  drive: Drive | null;
}

const roundOf = (r: RoundFacts) => ({ id: r.id, at: r.startedAt });
const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
const total = (holes: HoleFact[], of: 'strokes' | 'par'): number | null => {
  const all = holes.map((h) => h[of]);
  return all.length && all.every((v) => v !== null) ? sum(all as number[]) : null;
};
/** The one that got there first keeps it. */
const lowest = <T extends { strokes: number; round: { at: number } }>(all: T[]): T | null => all.reduce<T | null>((a, b) => (!a || b.strokes < a.strokes || (b.strokes === a.strokes && b.round.at < a.round.at) ? b : a), null);

/** The nines of a round that were played whole. */
function ninesOf(r: RoundFacts): (Best & { nine: Nine })[] {
  const second = (h: HoleFact) => h.key.endsWith('@2');
  const parts: [Nine, HoleFact[]][] =
    r.layout === 'nine twice'
      ? [['nine', r.holes.filter((h) => !second(h))], ['nine', r.holes.filter(second)]]
      : r.layout === '18'
        ? [['front', r.holes.filter((h) => h.number <= 9)], ['back', r.holes.filter((h) => h.number > 9)]]
        : r.layout === 'front' || r.layout === 'back' || r.layout === 'nine'
          ? [[r.layout, r.holes]]
          : [];
  return parts.flatMap(([nine, holes]) => {
    const strokes = holes.length === 9 ? total(holes, 'strokes') : null;
    return strokes === null ? [] : [{ nine, strokes, par: total(holes, 'par'), round: roundOf(r) }];
  });
}

const teeKey = ({ tees: t }: RoundFacts): string => `${t.name?.trim().toLowerCase() ?? t.cardId ?? ''}|${t.gender}`;
/** On a course with 27 holes, two different eighteens are both called "18". */
const sameHoles = (a: RoundFacts, b: RoundFacts): boolean => {
  const ids = new Set(a.holes.map((h) => h.holeId));
  return b.holes.filter((h) => ids.has(h.holeId)).length * 2 >= b.holes.length;
};
function groups<T>(all: T[], same: (a: T, b: T) => boolean): T[][] {
  const out: T[][] = [];
  for (const x of all) {
    const at = out.find((g) => same(g[0]!, x));
    if (at) at.push(x);
    else out.push([x]);
  }
  return out;
}

function teeRecords(rounds: RoundFacts[]): TeeRecords[] {
  return groups(rounds, (a, b) => teeKey(a) === teeKey(b)).map((list): TeeRecords => {
    const layouts = groups(list, (a, b) => a.layout === b.layout && sameHoles(a, b)).map((same): LayoutRecord => {
      const scored = same.flatMap((r): Best[] => (r.strokes === null ? [] : [{ strokes: r.strokes, par: r.par, round: roundOf(r) }]));
      return { layout: same[0]!.layout, times: same.length, best: lowest(scored), average: scored.length ? sum(scored.map((s) => s.strokes)) / scored.length : null, scored: scored.length };
    });
    const nines = list.flatMap(ninesOf);
    const { name, gender } = list[0]!.tees;
    return {
      key: teeKey(list[0]!), name, gender,
      layouts: layouts.sort((a, b) => b.times - a.times),
      nines: (['front', 'back', 'nine'] as const).flatMap((nine) => lowest(nines.filter((n) => n.nine === nine)) ?? []),
    };
  }).sort((a, b) => sum(b.layouts.map((l) => l.times)) - sum(a.layouts.map((l) => l.times)));
}

function holeRecords(rounds: RoundFacts[]): HoleRecord[] {
  const byHole = new Map<string, HoleFact[]>();
  // Newest first, so a hole goes by the number and par it has now.
  for (const r of rounds) for (const h of r.holes) if (h.strokes !== null) byHole.set(h.holeId, [...(byHole.get(h.holeId) ?? []), h]);
  return [...byHole]
    .map(([holeId, all]): HoleRecord => {
      const strokes = all.map((h) => h.strokes!);
      const over = all.flatMap((h) => (h.par === null ? [] : [h.strokes! - h.par]));
      return {
        holeId, number: Math.min(...all.map((h) => h.number)), par: all.find((h) => h.par !== null)?.par ?? null,
        times: strokes.length, average: sum(strokes) / strokes.length, best: Math.min(...strokes), over: over.length ? sum(over) / over.length : null,
      };
    })
    .sort((a, b) => a.number - b.number || b.times - a.times);
}

/** Times a hole has to be played before it can be called the best or the hardest. */
export const TIMES_TO_JUDGE = 3;
/** The hole that goes best and the one that goes worst, by average against par. Null when too few have been played enough, or they are all alike. */
export function bestAndHardest(holes: HoleRecord[]): { best: HoleRecord; hardest: HoleRecord } | null {
  const known = holes.filter((h) => h.over !== null && h.times >= TIMES_TO_JUDGE).sort((a, b) => a.over! - b.over!);
  const [best, hardest] = [known[0], known.at(-1)];
  return known.length > 2 && best!.over! < hardest!.over! ? { best: best!, hardest: hardest! } : null;
}
/** Best score on every hole added up. Null until each of the holes of a whole round has been scored. */
export const bestOfEach = (holes: HoleRecord[]): number | null => (holes.length === 18 || holes.length === 9 ? sum(holes.map((h) => h.best)) : null);

/** A position further out than this at either end is no measure of a drive. */
const SURE_M = 12;
/** Nobody hits it this far. Two shots marked as one can. */
const TOO_FAR_M = 380;
/** So far past the usual that a mark was more likely in the wrong place. */
const TOO_ODD = 1.45;
const DRIVES_TO_JUDGE = 5;
/** Only where every shot as far as the green was marked, because a drive and a forgotten shot together look like one long drive. */
export function longestDrive(rounds: RoundFacts[]): Drive | null {
  const drives = rounds.flatMap((r) =>
    r.holes.flatMap((h) => {
      const s = h.shots[0];
      const good = (h.whole || h.toGreen) && h.par !== 3 && s && s.part === 'driving' && s.lengthM !== null && s.unsureM !== null && s.unsureM <= SURE_M && s.lengthM < TOO_FAR_M && s.after !== 'water' && s.after !== 'lost' && s.after !== 'outOfBounds';
      return good ? [{ metres: s.lengthM!, hole: h.number, round: roundOf(r), courseName: r.courseName }] : [];
    }));
  const sorted = [...drives].sort((a, b) => b.metres - a.metres);
  if (sorted.length < DRIVES_TO_JUDGE) return sorted[0] ?? null;
  const usual = sorted[sorted.length >> 1]!.metres;
  return sorted.find((d) => d.metres <= usual * TOO_ODD) ?? null;
}

const under = (h: HoleFact): boolean => h.strokes !== null && h.par !== null && h.strokes < h.par;
export const birdiesIn = (r: RoundFacts): number => r.holes.filter(under).length;

/** Every course played, the latest first. */
export function courseRecords(all: RoundFacts[]): CourseRecords[] {
  const rounds = all.filter(isOwn).sort((a, b) => b.startedAt - a.startedAt);
  return groups(rounds, (a, b) => a.courseId === b.courseId).map((list) => ({
    courseId: list[0]!.courseId, courseName: list[0]!.courseName, rounds: list.length, lastAt: list[0]!.startedAt,
    tees: teeRecords(list), holes: holeRecords(list), birdies: sum(list.map(birdiesIn)), drive: longestDrive(list),
  }));
}

export interface TopRecords {
  /** Against par, over 18 holes. */
  round: (Best & { over: number; courseName: string }) | null;
  drive: Drive | null;
  /** Over 18 holes, with putts on every one. */
  putts: { putts: number; round: { id: string; at: number }; courseName: string } | null;
  birdies: { count: number; round: { id: string; at: number }; courseName: string } | null;
}
/** The best anywhere. */
export function topRecords(all: RoundFacts[]): TopRecords {
  const rounds = all.filter(isOwn).sort((a, b) => a.startedAt - b.startedAt);
  const least = <T>(list: T[], of: (x: T) => number): T | null => list.reduce<T | null>((a, b) => (a === null || of(b) < of(a) ? b : a), null);
  const whole = rounds.filter((r) => r.holes.length === 18);
  const round = least(whole.filter((r) => r.strokes !== null && r.par !== null), (r) => r.strokes! - r.par!);
  const putts = least(whole.filter((r) => r.holes.every((h) => h.putts !== null)), (r) => sum(r.holes.map((h) => h.putts!)));
  const birdies = least(rounds.filter((r) => birdiesIn(r) > 0), (r) => -birdiesIn(r));
  return {
    round: round && { strokes: round.strokes!, par: round.par, over: round.strokes! - round.par!, round: roundOf(round), courseName: round.courseName },
    drive: longestDrive(rounds),
    putts: putts && { putts: sum(putts.holes.map((h) => h.putts!)), round: roundOf(putts), courseName: putts.courseName },
    birdies: birdies && { count: birdiesIn(birdies), round: roundOf(birdies), courseName: birdies.courseName },
  };
}
