/**
 * What was just tapped, kept in the browser's small store until the database has it.
 *
 * Writing here happens at once, where the database takes a moment, so a tap survives the app being killed right after it.
 * It is also separate room: with a full phone the database turns a save away, and this still takes it.
 */
import { allowed } from '../round/competition.ts';
import type { EventBody, Round, RoundEvent } from '../round/types.ts';

export interface Tap {
  id: string;
  roundId: string;
  at: number;
  /** Tells apart two in the same millisecond. */
  seq: number;
  body: EventBody;
}
/** What a tap becomes. */
export function asEvent(t: Tap, round: Round, n: number): RoundEvent {
  // In a competition nothing the Rules keep from the player is written down either.
  const body = round.competition ? allowed(t.body) : t.body;
  // A penalty is the one event with a place in `at`, which is where every event keeps its time.
  return { ...body, ...(body.kind === 'penalty' && { place: body.at }), id: t.id, roundId: round.id, n, at: t.at } as RoundEvent;
}

/** One entry for each tap, so two tabs never overwrite each other's. */
const KEY = 'golf-caddie-tap-';

/** False when there is no room here either. */
export function hold(t: Tap): boolean {
  try {
    localStorage.setItem(KEY + t.id, JSON.stringify(t));
    return true;
  } catch {
    return false;
  }
}
export function letGo(ids: string[]): void {
  try {
    for (const id of ids) localStorage.removeItem(KEY + id);
  } catch {
    // Storage is blocked, so there was nothing here.
  }
  if (ids.some((id) => stuck.delete(id))) tell();
}
/** Oldest first. */
export function held(roundId?: string): Tap[] {
  const taps: Tap[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (!key.startsWith(KEY)) continue;
      try {
        const t = JSON.parse(localStorage.getItem(key)!) as Tap;
        if (!roundId || t.roundId === roundId) taps.push(t);
      } catch {
        // Cut short as the phone died. There is nothing in it to save.
      }
    }
  } catch {
    // Storage is blocked.
  }
  return taps.sort((a, b) => a.at - b.at || a.seq - b.seq);
}

// ---- The ones the database wouldn't take ----

const stuck = new Set<string>();
const listeners = new Set<() => void>();
let changes = 0;
function tell(): void {
  changes++;
  for (const f of listeners) f();
}
/** These stay here until there is room. Screens count them in all the same. */
export function isStuck(ids: string[]): void {
  for (const id of ids) stuck.add(id);
  tell();
}
/** A round's events with those added on the end. */
export function withStuck(round: Round, events: RoundEvent[]): RoundEvent[] {
  if (!stuck.size) return events;
  const have = new Set(events.map((e) => e.id));
  const more = held(round.id).filter((t) => stuck.has(t.id) && !have.has(t.id));
  return [...events, ...more.map((t, i) => asEvent(t, round, (events.at(-1)?.n ?? 0) + 1 + i))];
}
export const stuckChanges = {
  subscribe: (f: () => void) => {
    listeners.add(f);
    return () => void listeners.delete(f);
  },
  count: () => stuck.size,
  version: () => changes,
};
