/** Rounds on this phone. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import { allowed, HIDDEN } from '../round/competition.ts';
import { replay } from '../round/replay.ts';
import type { EventBody, Round, RoundEvent, RoundState } from '../round/types.ts';
import { isLocked, lockAgain, useCompetition } from './competition.ts';
import { db, eventsOf, newId, unfinished } from './db.ts';
import { outOfRoom } from './downloads.ts';
import { asEvent, held, hold, isStuck, letGo, sameTap, stuckChanges, tidy, withStuck, type Tap } from './held.ts';
import { makeSoon } from './stats.ts';

export interface OpenRound {
  events: RoundEvent[];
  state: RoundState;
}

/** Gives the id of the round to open: the first one, if Start was tapped twice. */
export async function startRound(round: Round): Promise<string> {
  const id = await db.transaction('rw', db.rounds, async () => {
    const going = await unfinished();
    const twin = going.find((r) => r.courseId === round.courseId && Math.abs(r.startedAt - round.startedAt) < 1500);
    if (twin) return twin.id;
    if (going.some((r) => r.competition)) throw new Error('Finish your competition round first.');
    await db.rounds.add(round.competition ? { ...round, hidden: [...HIDDEN] } : round);
    return round.id;
  });
  await lockAgain();
  return id;
}

/** What can end a round, or start it again. */
const ends = (e: RoundEvent): boolean => e.kind === 'finish' || e.kind === 'resume' || e.kind === 'undo';

class RoundGone extends Error {}

/** Everything waiting for this round goes in together, in the order it was tapped. Gives what became of each. */
async function saveTaps(roundId: string, own?: Tap): Promise<Map<string, RoundEvent>> {
  const taps = held(roundId);
  if (own && !taps.some((t) => t.id === own.id)) taps.push(own);
  const became = new Map<string, RoundEvent>();
  if (!taps.length) return became;
  let over = false;
  await db.transaction('rw', db.rounds, db.roundEvents, async () => {
    became.clear();
    const round = await db.rounds.get(roundId);
    if (!round) throw new RoundGone('That round has been deleted.');
    let last = await db.roundEvents.where('[roundId+n]').between([roundId, 0], [roundId, Infinity]).last();
    const added: RoundEvent[] = [];
    for (const t of taps) {
      const there = await db.roundEvents.get(t.id); // saved already, and only the tidying up was cut short
      // One that bounced can turn up again in the same way, with more saved since.
      const before = last && (t.at < last.at || last.kind === 'battery') ? (await eventsOf(roundId)).findLast((e) => e.at <= t.at && e.kind !== 'battery') : undefined;
      const twin = there ?? [last, before].find((e) => e && sameTap(e, t, round.practice));
      if (twin) {
        became.set(t.id, twin);
        continue;
      }
      last = asEvent(t, round, (last?.n ?? 0) + 1);
      await db.roundEvents.add(last);
      added.push(last);
      became.set(t.id, last);
    }
    if (!added.length) return;
    let { finishedAt } = round;
    if (added.some(ends)) {
      finishedAt = replay(round, await eventsOf(roundId)).round.finishedAt;
      over = finishedAt !== null;
    }
    await db.rounds.update(roundId, { updatedAt: last!.at, finishedAt });
  });
  letGo([...became.keys()]);
  if ([...became.values()].some(ends)) {
    await lockAgain();
    // Not at an undo in the middle of a round, when the caddie is working out the next shot.
    if (over) makeSoon();
  }
  return became;
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
let seq = 0;

/** Saves what just happened before the screen shows it. Resolves with the event once it is safely on the phone. */
export async function record(roundId: string, body: EventBody): Promise<RoundEvent> {
  const tap: Tap = { id: newId(), roundId, at: Date.now(), seq: seq++, body };
  const safe = hold(tap);
  for (let go = 1; ; go++) {
    try {
      return (await saveTaps(roundId, tap)).get(tap.id)!;
    } catch (e) {
      if (e instanceof RoundGone) {
        letGo(held(roundId).map((t) => t.id));
        throw e;
      }
      // Safari can lose its link to the database while the app is in the background. Asking again brings it back.
      if (go < 4 && !outOfRoom(e)) {
        await wait(go * 100);
        if (!db.isOpen()) await db.open().catch(() => undefined);
        continue;
      }
      if (!safe) throw e;
      isStuck([tap.id]);
      const round = await openRound(roundId).catch(() => null);
      return round?.events.find((x) => x.id === tap.id) ?? ({ ...body, id: tap.id, roundId, n: 0, at: tap.at } as RoundEvent);
    }
  }
}

/** Puts away what was tapped just before the app was closed, or while the phone was full. Run when the app opens. */
export async function saveHeld(): Promise<void> {
  for (const roundId of new Set(held().map((t) => t.roundId))) {
    const ids = held(roundId).map((t) => t.id);
    await saveTaps(roundId).catch((e: unknown) => (e instanceof RoundGone ? letGo(ids) : isStuck(ids)));
  }
  tidy();
}
/** How many taps are waiting for room in the database. They are safe, but the phone needs space. */
export const useWaiting = (): number => useSyncExternalStore(stuckChanges.subscribe, stuckChanges.count);

export async function openRound(id: string): Promise<OpenRound | null> {
  const round = await db.rounds.get(id);
  if (!round) return null;
  const events = await eventsOf(id);
  const all = withStuck(round, events);
  // During a competition the advice in every other round is out of bounds too.
  const shown = (await isLocked()) ? all.map(allowed) : all;
  return { events: shown, state: replay(round, shown) };
}
/** Undefined while loading, null when there is no such round. */
export function useRound(id: string): OpenRound | null | undefined {
  const waiting = useSyncExternalStore(stuckChanges.subscribe, stuckChanges.version);
  const locked = useCompetition();
  return useLiveQuery(() => openRound(id), [id, waiting, locked]);
}

/** What the player wrote about the holes of a course in earlier rounds: the newest for each, by the hole's map id. */
export async function oldNotes(courseId: string, except: string): Promise<Record<string, string>> {
  const before = (await db.rounds.filter((r) => r.courseId === courseId && r.id !== except).toArray()).sort((a, b) => a.startedAt - b.startedAt);
  const out: Record<string, string> = {};
  for (const r of before) {
    const notes = (await openRound(r.id))?.state.notes ?? {};
    for (const h of r.holes) if (notes[h.key] !== undefined) out[h.holeId] = notes[h.key]!;
  }
  return out;
}

/** The round being played, if there is one. The app opens on it. */
export const currentRound = async (): Promise<Round | null> => (await unfinished()).sort((a, b) => b.startedAt - a.startedAt)[0] ?? null;
export const useCurrentRound = (): Round | null | undefined => useLiveQuery(currentRound, []);
export const useRounds = (): Round[] | undefined => useLiveQuery(() => db.rounds.orderBy('startedAt').reverse().toArray(), []);

export interface DeletedRound {
  round: Round;
  events: RoundEvent[];
  /** What was still waiting for room. */
  taps: Tap[];
}
/** Gives back what `undeleteRound` needs. A competition has to be finished first, or this would be a way round the lock. */
export async function deleteRound(id: string): Promise<DeletedRound | null> {
  const gone = await db.transaction('rw', db.rounds, db.roundEvents, db.roundFacts, db.deleted, async () => {
    const round = await db.rounds.get(id);
    if (!round) return null;
    if (round.competition && round.finishedAt === null) throw new Error('Finish the competition round first, then delete it.');
    const events = await eventsOf(id);
    await db.roundEvents.bulkDelete(events.map((e) => e.id));
    await db.rounds.delete(id);
    await db.roundFacts.delete(id);
    await db.deleted.put({ id, table: 'rounds', at: Date.now() });
    return { round, events };
  });
  if (!gone) return null;
  const taps = held(id);
  letGo(taps.map((t) => t.id));
  return { ...gone, taps };
}
export const undeleteRound = async ({ round, events, taps }: DeletedRound): Promise<void> => {
  await db.transaction('rw', db.rounds, db.roundEvents, db.deleted, async () => {
    await db.rounds.put(round);
    await db.roundEvents.bulkPut(events);
    await db.deleted.delete(round.id);
  });
  if (!taps.length) return;
  taps.forEach(hold);
  await saveHeld();
};
