/** The usual golf statistics, over any set of rounds: fairways, greens, putts, scoring by par, and how each changes over time. Pure. */
import type { HoleFact, RoundFacts } from './types.ts';

/** `of` is how many chances there were. Shown as "7 of 14", never as a bare percentage of nothing. */
export interface Tally {
  made: number;
  of: number;
}

export const MEASURES = ['score', 'par3', 'par4', 'par5', 'fairways', 'greens', 'putts', 'threePutts', 'upAndDowns', 'sandSaves', 'penalties'] as const;
export type Measure = (typeof MEASURES)[number];
export const isMeasure = (s: string | undefined): s is Measure => (MEASURES as readonly string[]).includes(s ?? '');

/** What one hole adds, or null when it says nothing about this. `share` counts chances taken, `round` is an average for 18 holes, `hole` for one. */
interface How {
  per: 'share' | 'round' | 'hole';
  better: 'more' | 'less';
  on: (h: HoleFact) => number | null;
}
const share = (yes: boolean | null): number | null => (yes === null ? null : Number(yes));
const overPar = (h: HoleFact): number | null => (h.strokes === null || h.par === null ? null : h.strokes - h.par);
const onPar = (par: number): How => ({ per: 'hole', better: 'less', on: (h) => (h.par === par ? overPar(h) : null) });
export const HOW: Record<Measure, How> = {
  score: { per: 'round', better: 'less', on: overPar },
  par3: onPar(3),
  par4: onPar(4),
  par5: onPar(5),
  fairways: { per: 'share', better: 'more', on: (h) => share(h.fairway && h.fairway === 'hit') },
  greens: { per: 'share', better: 'more', on: (h) => share(h.gir) },
  putts: { per: 'round', better: 'less', on: (h) => h.putts },
  threePutts: { per: 'share', better: 'less', on: (h) => share(h.putts === null ? null : h.putts > 2) },
  upAndDowns: { per: 'share', better: 'more', on: (h) => share(h.upAndDown) },
  sandSaves: { per: 'share', better: 'more', on: (h) => share(h.sandSave) },
  penalties: { per: 'round', better: 'less', on: (h) => (h.strokes === null ? null : h.penalties) },
};

/** In an Ambrose the score is the team's, so it says nothing about the player. */
export const isOwn = (r: Pick<RoundFacts, 'format'>): boolean => r.format !== 'ambrose';

/** What was added up, over how many holes, and how many of the rounds had any. */
export interface Count {
  sum: number;
  of: number;
  rounds: number;
}
export function count(measure: Measure, rounds: RoundFacts[]): Count {
  const { on } = HOW[measure];
  const total = { sum: 0, of: 0, rounds: 0 };
  for (const r of rounds) {
    let any = false;
    for (const h of r.holes) {
      const v = on(h);
      if (v === null) continue;
      total.sum += v;
      total.of++;
      any = true;
    }
    if (any) total.rounds++;
  }
  return total;
}
/** Fewer holes than this don't make an average for 18. */
export const HOLES_FOR_AVERAGE = 9;
/** A share from 0 to 1, or an average. Null when there is too little to give one. */
export function valueOf(measure: Measure, c: Pick<Count, 'sum' | 'of'>): number | null {
  const { per } = HOW[measure];
  if (!c.of || (per === 'round' && c.of < HOLES_FOR_AVERAGE)) return null;
  return (c.sum / c.of) * (per === 'round' ? 18 : 1);
}

export interface Summary {
  rounds: number;
  fairways: Tally;
  greens: Tally;
  upAndDowns: Tally;
  sandSaves: Tally;
  /** Average for 18 holes. Null when no round has it. */
  putts: number | null;
  penalties: number | null;
  /** Average against par on par 3s, 4s and 5s. */
  byPar: { par: number; average: number; holes: number }[];
  /** Average against par for 18 holes. Null when no card has a par. */
  overPar: number | null;
  /** Holes that were picked up on, which no average of scores can count. */
  pickedUp: number;
}
export function summarise(all: RoundFacts[]): Summary {
  const rounds = all.filter(isOwn);
  const of = (m: Measure) => count(m, rounds);
  const tally = (m: Measure): Tally => ({ made: of(m).sum, of: of(m).of });
  const average = (m: Measure) => valueOf(m, of(m));
  return {
    rounds: rounds.length,
    fairways: tally('fairways'),
    greens: tally('greens'),
    upAndDowns: tally('upAndDowns'),
    sandSaves: tally('sandSaves'),
    putts: average('putts'),
    penalties: average('penalties'),
    byPar: ([3, 4, 5] as const).flatMap((par) => {
      const c = of(`par${par}`);
      return c.of ? [{ par, average: par + c.sum / c.of, holes: c.of }] : [];
    }),
    overPar: average('score'),
    pickedUp: rounds.reduce((n, r) => n + r.holes.filter((h) => h.pickedUp).length, 0),
  };
}

/** Holes by how they went against par, for a drawing. */
export const KINDS = ['Birdie or better', 'Par', 'Bogey', 'Double or worse'] as const;
export function scoreKinds(rounds: RoundFacts[]): number[] {
  const out = [0, 0, 0, 0];
  for (const r of rounds) for (const h of r.holes) {
    const over = overPar(h);
    if (over !== null) out[Math.max(0, Math.min(3, over + 1))]!++;
  }
  return out;
}
/** Tee shots that missed, by side. The rest missed and nobody said which way. */
export function missedFairways(rounds: RoundFacts[]): { left: number; hit: number; right: number; missed: number } {
  const out = { left: 0, hit: 0, right: 0, missed: 0 };
  for (const r of rounds) for (const h of r.holes) if (h.fairway) out[h.fairway]++;
  return out;
}
/** Holes with none or one, two, and three or more. */
export function puttKinds(rounds: RoundFacts[]): number[] {
  const out = [0, 0, 0];
  for (const r of rounds) for (const h of r.holes) if (h.putts !== null) out[Math.max(0, Math.min(2, h.putts - 1))]!++;
  return out;
}

// ---- Over time ----

export interface Point extends Count {
  /** The round's id, or the month as "2026-11". */
  id: string;
  /** When the round started, or the first moment of the month. */
  at: number;
}
const oldestFirst = <R extends Pick<RoundFacts, 'startedAt'>>(rounds: R[]): R[] => [...rounds].sort((a, b) => a.startedAt - b.startedAt);

/** One for each round that says anything, oldest first. */
export const eachRound = (measure: Measure, rounds: RoundFacts[]): Point[] =>
  oldestFirst(rounds).flatMap((r) => {
    const c = count(measure, [r]);
    return c.of ? [{ ...c, id: r.id, at: r.startedAt }] : [];
  });
/** One for each month that says anything, oldest first. */
export function eachMonth(measure: Measure, rounds: RoundFacts[]): Point[] {
  const months = new Map<string, RoundFacts[]>();
  for (const r of oldestFirst(rounds)) {
    const d = new Date(r.startedAt);
    const id = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.set(id, [...(months.get(id) ?? []), r]);
  }
  return [...months].flatMap(([id, list]) => {
    const c = count(measure, list);
    const [y, m] = id.split('-').map(Number) as [number, number];
    return c.of ? [{ ...c, id, at: new Date(y, m - 1, 1).getTime() }] : [];
  });
}
export const addUp = (points: Count[]): Count => points.reduce((a, p) => ({ sum: a.sum + p.sum, of: a.of + p.of, rounds: a.rounds + p.rounds }), { sum: 0, of: 0, rounds: 0 });

/** How many rounds a line through the dots goes by. */
export const RUN = 5;
/** Each point together with the four before it, once there are five. */
export const running = (points: Point[]): (Count & { at: number })[] => points.slice(RUN - 1).map((p, i) => ({ ...addUp(points.slice(i, i + RUN)), at: p.at }));

export const WINDOWS = [5, 10, 20] as const;
/** The last 5, 10 and 20 rounds that say anything, as far back as there are more rounds than that. */
export const lastRounds = (points: Point[]): { last: number; count: Count }[] => WINDOWS.filter((n) => points.length > n).map((n) => ({ last: n, count: addUp(points.slice(-n)) }));

/** Whether the newest rounds are different from the ones before, or only the usual ups and downs. */
export interface Change {
  last: number;
  now: Count;
  before: Count;
  verdict: 'better' | 'worse' | 'same';
}
const LEAST = 5;
/** Rounds needed before there is anything to compare. */
export const ROUNDS_TO_COMPARE = 2 * LEAST;
/** About one time in a hundred, a game that hasn't changed will look as if it has. */
const sure = (df: number): number => 2.576 + 4.917 / df + 8.835 / df ** 2;
/**
 * The last 10 rounds against all before them, or the last 5 until there are 20. A difference counts only when it is much
 * bigger than rounds differ among themselves, because a wrong lesson is worse than none.
 */
export function changeIn(measure: Measure, points: Point[]): Change | null {
  if (points.length < ROUNDS_TO_COMPARE) return null;
  const last = points.length >= 20 ? 10 : LEAST;
  const parts = [points.slice(-last), points.slice(0, -last)] as const;
  const [now, before] = [addUp(parts[0]), addUp(parts[1])];
  const mean = (c: Count) => c.sum / c.of;
  // How far each round was from the average of its own part.
  const off = parts.flatMap((part, i) => part.map((p) => p.sum - mean([now, before][i]!) * p.of));
  const df = points.length - 2;
  const each = off.reduce((s, x) => s + x * x, 0) / df;
  const spread = Math.sqrt(each * (last / now.of ** 2 + (points.length - last) / before.of ** 2));
  const gap = mean(now) - mean(before);
  // When every round was the same there is no telling how much they differ, so nothing is claimed.
  const real = spread > 1e-9 && Math.abs(gap) > sure(df) * spread;
  return { last, now, before, verdict: !real ? 'same' : gap > 0 === (HOW[measure].better === 'more') ? 'better' : 'worse' };
}

// ---- One hole ----

/** The player's own past on one hole. Null if they haven't played it. */
export interface HoleHistory {
  /** With a score. */
  times: number;
  /** Null when they picked up every time. */
  average: number | null;
  best: number | null;
  last: { at: number; strokes: number } | null;
  par: number | null;
  pickedUp: number;
}
/** The little of a round that a hole's past needs. */
export interface Played extends Pick<RoundFacts, 'courseId' | 'format' | 'startedAt'> {
  holes: Pick<HoleFact, 'holeId' | 'par' | 'strokes' | 'pickedUp'>[];
}
export function holeHistory(rounds: Played[], courseId: string, holeId: string): HoleHistory | null {
  const played = oldestFirst(rounds)
    .filter((r) => isOwn(r) && r.courseId === courseId)
    .flatMap((r) => r.holes.filter((h) => h.holeId === holeId && (h.strokes !== null || h.pickedUp)).map((h) => ({ h, at: r.startedAt })));
  if (!played.length) return null;
  const scored = played.flatMap(({ h, at }) => (h.strokes === null ? [] : [{ at, strokes: h.strokes }]));
  const strokes = scored.map((s) => s.strokes);
  return {
    times: scored.length,
    average: strokes.length ? strokes.reduce((a, b) => a + b, 0) / strokes.length : null,
    best: strokes.length ? Math.min(...strokes) : null,
    last: scored.at(-1) ?? null,
    par: played.findLast(({ h }) => h.par !== null)?.h.par ?? null,
    pickedUp: played.length - scored.length,
  };
}
