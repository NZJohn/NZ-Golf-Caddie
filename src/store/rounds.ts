/** Rounds on this phone. */
import { useLiveQuery } from 'dexie-react-hooks';
import { replay } from '../round/replay.ts';
import type { EventBody, Round, RoundEvent, RoundState } from '../round/types.ts';
import { db, newId } from './db.ts';

export interface OpenRound {
  events: RoundEvent[];
  state: RoundState;
}

export async function startRound(round: Round): Promise<void> {
  await db.rounds.put(round);
}

/** Saves what just happened before the screen shows it. Resolves with the event once it is safely on the phone. */
export const record = (roundId: string, body: EventBody): Promise<RoundEvent> =>
  db.transaction('rw', db.rounds, db.roundEvents, async () => {
    const last = await db.roundEvents.where('[roundId+n]').between([roundId, 0], [roundId, Infinity]).last();
    const event = { ...body, id: newId(), roundId, n: (last?.n ?? 0) + 1, at: Date.now() } as RoundEvent;
    await db.roundEvents.add(event);
    await db.rounds.update(roundId, { updatedAt: event.at, ...(body.kind === 'finish' && { finishedAt: event.at }) });
    return event;
  });

export async function openRound(id: string): Promise<OpenRound | null> {
  const round = await db.rounds.get(id);
  if (!round) return null;
  const events = await db.roundEvents.where('[roundId+n]').between([id, 0], [id, Infinity]).sortBy('n');
  return { events, state: replay(round, events) };
}
/** Undefined while loading, null when there is no such round. */
export const useRound = (id: string): OpenRound | null | undefined => useLiveQuery(() => openRound(id), [id]);

/** The round being played, if there is one. The app opens on it. */
export const currentRound = async (): Promise<Round | null> => (await db.rounds.orderBy('startedAt').reverse().filter((r) => r.finishedAt === null).first()) ?? null;
export const useCurrentRound = (): Round | null | undefined => useLiveQuery(currentRound, []);
export const useRounds = (): Round[] | undefined => useLiveQuery(() => db.rounds.orderBy('startedAt').reverse().toArray(), []);
