/** Range sessions on this phone. Every tap is safe on it before the screen shows it, as in a round. */
import { useLiveQuery } from 'dexie-react-hooks';
import { applyTap, newSession, type Change, type RangeTap } from '../range/session.ts';
import type { RangeSession, RangeShot } from '../range/types.ts';
import { db, newId } from './db.ts';
import { outOfRoom } from './downloads.ts';
import { heldRange, holdRange, letGoRange, rangeStuck, tidyRange, useRangeChanges, withHeld } from './heldRange.ts';

/** Every session, the newest first. Undefined while loading. */
export function useRanges(): RangeSession[] | undefined {
  const waiting = useRangeChanges();
  return useLiveQuery(async () => (await db.ranges.orderBy('startedAt').reverse().toArray()).map(withHeld), [waiting]);
}
/** Undefined while loading, null when there is no such session. */
export function useRange(id: string): RangeSession | null | undefined {
  const waiting = useRangeChanges();
  return useLiveQuery(async () => {
    const s = await db.ranges.get(id);
    return s ? withHeld(s) : null;
  }, [id, waiting]);
}

class SessionGone extends Error {}

/** Everything waiting for this session goes in together, in the order it was tapped. */
async function saveTaps(sessionId: string, own?: RangeTap): Promise<void> {
  const taps = heldRange(sessionId);
  if (own && !taps.some((t) => t.id === own.id)) taps.push(own);
  if (!taps.length) return;
  await db.transaction('rw', db.ranges, async () => {
    const before = await db.ranges.get(sessionId);
    if (!before) throw new SessionGone('That session has been deleted.');
    // The one just tapped is the latest word, even if the phone's clock has been put back since the last.
    await db.ranges.put(taps.reduce((s, t) => applyTap(s, t.id === own?.id ? { ...t, at: Math.max(t.at, s.detailsAt ?? 0) } : t), before));
  });
  letGoRange(taps.map((t) => t.id));
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
let seq = 0;

/** Resolves once it is safely on the phone. */
export async function changeRange(sessionId: string, change: Change): Promise<void> {
  const tap: RangeTap = { id: newId(), sessionId, at: Date.now(), seq: seq++, change };
  const safe = holdRange(tap);
  for (let go = 1; ; go++) {
    try {
      return await saveTaps(sessionId, tap);
    } catch (e) {
      if (e instanceof SessionGone) {
        letGoRange(heldRange(sessionId).map((t) => t.id));
        throw e;
      }
      // Safari can lose its link to the database while the app is in the background. Asking again brings it back.
      if (go < 4 && !outOfRoom(e)) {
        await wait(go * 100);
        if (!db.isOpen()) await db.open().catch(() => undefined);
        continue;
      }
      if (!safe) throw e;
      rangeStuck([tap.id]);
      return;
    }
  }
}
let lastAt = 0;
/** Balls are kept in order of their times, so no two get the same one. */
function ballTime(): number {
  const now = Date.now();
  return (lastAt = now <= lastAt && lastAt - now < 5 ? lastAt + 1 : now);
}
export const addBall = (sessionId: string, ball: Omit<RangeShot, 'id' | 'at'>): Promise<void> => changeRange(sessionId, { add: { ...ball, id: newId(), at: ballTime() } });

/** Takes out the last ball and gives it back, or null if there was none. */
export async function takeLast(sessionId: string): Promise<RangeShot | null> {
  const s = await db.ranges.get(sessionId);
  const last = s && withHeld(s).shots.at(-1);
  if (!last) return null;
  await changeRange(sessionId, { remove: last.id });
  return last;
}
/** Puts one ball right. Gives back how to undo it. */
export async function changeBall(sessionId: string, was: RangeShot, change: Partial<RangeShot>): Promise<() => Promise<void>> {
  const next = { ...was, ...change, id: newId(), at: was.at };
  await changeRange(sessionId, { swap: was.id, for: next });
  return () => changeRange(sessionId, { swap: next.id, for: { ...was, id: newId() } });
}
export async function takeOut(sessionId: string, ball: RangeShot): Promise<() => Promise<void>> {
  await changeRange(sessionId, { remove: ball.id });
  return () => changeRange(sessionId, { add: { ...ball, id: newId() } });
}

/** Puts away what was tapped just before the app was closed, or while the phone was full. Run when the app opens. */
export async function saveHeldRange(): Promise<void> {
  for (const id of new Set(heldRange().map((t) => t.sessionId))) {
    const ids = heldRange(id).map((t) => t.id);
    await saveTaps(id).catch((e: unknown) => (e instanceof SessionGone ? letGoRange(ids) : rangeStuck(ids)));
  }
  tidyRange();
}

/**
 * Gives the id of the session to open. Any other still going is finished, and one with nothing in it goes, so that Start
 * tapped twice makes one session.
 */
export async function startSession(bagId: string): Promise<string> {
  return db.transaction('rw', db.ranges, async () => {
    const now = Date.now();
    const all = (await db.ranges.orderBy('startedAt').reverse().toArray()).map(withHeld);
    const going = all.filter((s) => s.finishedAt === null);
    const empty = going.find((s) => !s.shots.length && s.bagId === bagId);
    for (const s of going) {
      if (s === empty) continue;
      if (!s.shots.length && !s.note) await db.ranges.delete(s.id);
      else await db.ranges.put(applyTap(s, { id: '', sessionId: s.id, at: now, seq: 0, change: { set: { finishedAt: s.shots.at(-1)?.at ?? s.startedAt } } }));
    }
    if (empty) {
      // It may be days old.
      if (!empty.note) await db.ranges.put({ ...empty, startedAt: now, updatedAt: now });
      return empty.id;
    }
    const next = newSession(newId(), bagId, now, all.find((s) => s.shots.length));
    await db.ranges.add(next);
    return next.id;
  });
}

/** Gives back what `undeleteSession` needs. */
export async function deleteSession(id: string): Promise<RangeSession | null> {
  const gone = await db.transaction('rw', db.ranges, db.deleted, async () => {
    const s = await db.ranges.get(id);
    if (!s) return null;
    await db.ranges.delete(id);
    await db.deleted.put({ id, table: 'ranges', at: Date.now() });
    return withHeld(s);
  });
  letGoRange(heldRange(id).map((t) => t.id));
  return gone;
}
export const undeleteSession = async (s: RangeSession): Promise<void> => {
  await db.transaction('rw', db.ranges, db.deleted, async () => {
    await db.ranges.put(s);
    await db.deleted.delete(s.id);
  });
};
