/** Which rounds "Your game" is about. Pure. */
import type { RoundFacts } from '../../stats/types.ts';

export const PERIODS = [
  ['year', 'Last 12 months'],
  ['quarter', 'Last 3 months'],
  ['all', 'All rounds'],
] as const;
export type Period = (typeof PERIODS)[number][0];
export interface Filter {
  period: Period;
  /** Null is every course. */
  courseId: string | null;
  /** Only rounds played in a competition. */
  competition: boolean;
}
export const EVERYTHING: Filter = { period: 'all', courseId: null, competition: false };
export const AT_FIRST: Filter = { ...EVERYTHING, period: 'year' };

const MONTHS: Record<Period, number | null> = { year: 12, quarter: 3, all: null };
/** The same day of the month, so many months ago. */
export function since(period: Period, now: number): number {
  const months = MONTHS[period];
  if (months === null) return -Infinity;
  const d = new Date(now);
  const day = d.getDate();
  d.setHours(0, 0, 0, 0);
  d.setMonth(d.getMonth() - months, 1);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}
export function pick(rounds: RoundFacts[], f: Filter, now: number): RoundFacts[] {
  const from = since(f.period, now);
  return rounds.filter((r) => r.startedAt >= from && (f.courseId === null || r.courseId === f.courseId) && (!f.competition || r.competition)).sort((a, b) => b.startedAt - a.startedAt);
}
