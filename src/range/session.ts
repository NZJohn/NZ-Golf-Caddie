/** A range session and what each tap does to it. Pure. */
import type { RangeSession, RangeShot, Side } from './types.ts';

/** Everything about a session but its shots. */
export type Details = Pick<RangeSession, 'finishedAt' | 'ballShare' | 'tempC' | 'altitudeM' | 'wind' | 'note'>;
export type Change = { add: RangeShot } | { remove: string } | { swap: string; for: RangeShot } | { set: Partial<Details> };
export interface RangeTap {
  id: string;
  sessionId: string;
  at: number;
  /** Tells apart two in the same millisecond. */
  seq: number;
  change: Change;
}

/** How much shorter range balls fly, until the player says. Published tests found 2 to 6% for ordinary ones. */
export const BALL_SHARE = 0.05;
/** Limited-flight balls lose more than this only at a few places. */
export const MAX_BALL_SHARE = 0.3;

export const newSession = (id: string, bagId: string, now: number, like?: Pick<RangeSession, 'ballShare'>): RangeSession => ({
  id, bagId, startedAt: now, finishedAt: null, ballShare: like?.ballShare ?? BALL_SHARE, tempC: null, altitudeM: null, wind: null, note: '', shots: [], updatedAt: now,
});

const inOrder = (a: RangeShot, b: RangeShot): number => a.at - b.at || (a.id < b.id ? -1 : 1);

/** Nobody hits two balls this close together, so a second one just like the first is the tap bouncing. */
const DOUBLE_MS = 700;
const sameBall = (a: RangeShot, b: RangeShot): boolean => Math.abs(a.at - b.at) < DOUBLE_MS && a.clubId === b.clubId && a.size === b.size && a.carryM === b.carryM && a.mishit === b.mishit;

/** Doing it twice is the same as once, so a tap that was saved just as the app died can safely be done again. */
export function applyTap(s: RangeSession, t: RangeTap): RangeSession {
  const updatedAt = Math.max(s.updatedAt, t.at);
  const { change } = t;
  if ('set' in change) return t.at < (s.detailsAt ?? 0) ? s : { ...s, ...change.set, updatedAt, detailsAt: t.at };
  if ('add' in change && s.shots.some((x) => x.id !== change.add.id && sameBall(x, change.add))) return s;
  const out = 'remove' in change ? change.remove : 'swap' in change ? change.swap : null;
  const add = 'add' in change ? change.add : 'swap' in change ? change.for : null;
  const removed = out === null || s.removed?.includes(out) ? s.removed : [...(s.removed ?? []), out];
  const shots = s.shots.filter((x) => x.id !== out);
  if (add && !removed?.includes(add.id) && !shots.some((x) => x.id === add.id)) shots.push(add);
  return { ...s, shots: shots.sort(inOrder), updatedAt, ...(removed && { removed }) };
}

/**
 * Two copies of one session. Every ball on either is kept, unless either took it out, and the rest comes from the one that
 * was changed last. Each phone comes to the same answer, whichever loads the other's.
 */
export function mergeSession(a: RangeSession, b: RangeSession): RangeSession {
  const removed = [...new Set([...(a.removed ?? []), ...(b.removed ?? [])])];
  const all = new Map([...b.shots, ...a.shots].map((s) => [s.id, s]));
  for (const id of removed) all.delete(id);
  const details = ({ finishedAt, ballShare, tempC, altitudeM, wind, note, detailsAt }: RangeSession) => ({ finishedAt, ballShare, tempC, altitudeM, wind, note, ...(detailsAt !== undefined && { detailsAt }) });
  const [mine, theirs] = [details(a), details(b)];
  const [x, y] = [mine.detailsAt ?? 0, theirs.detailsAt ?? 0];
  const newer = y > x || (y === x && JSON.stringify(theirs) > JSON.stringify(mine)) ? theirs : mine;
  return { ...a, ...newer, shots: [...all.values()].sort(inOrder), updatedAt: Math.max(a.updatedAt, b.updatedAt), ...(removed.length && { removed }) };
}

/** Which side, however they said it. Null when they didn't. */
export const sideOf = (s: RangeShot): Side | null => (s.rightM === null ? (s.side ?? null) : s.rightM > 0 ? 'right' : s.rightM < 0 ? 'left' : 'straight');
