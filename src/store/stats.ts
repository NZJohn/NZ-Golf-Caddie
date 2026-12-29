/**
 * What the player's finished rounds say about their game. Worked out in the background when a round ends or a screen asks, kept on the
 * phone, and made again when a round, its course or the way it is worked out changes. Practice rounds aren't in it.
 */
import { liveQuery } from 'dexie';
import { useEffect, useSyncExternalStore } from 'react';
import type { RoundFacts } from '../stats/types.ts';
import type { Word } from '../worker/stats.worker.ts';
import { isLocked, useCompetition } from './competition.ts';
import { db, unpack, type KeptFacts } from './db.ts';
import { makeFacts, takeStock, type Source } from './makeFacts.ts';

export interface Facts {
  /** Latest first. While one is made again, it stays here as it was. */
  rounds: RoundFacts[];
  /** Rounds still being worked out. */
  working: number;
}

interface Known {
  madeFrom: string;
  facts: RoundFacts | null;
}
/** What has been read, so that each is read once and not every time another is ready. */
const read = new Map<string, Known>();
/** Made, with no room on the phone to keep them. */
const unkept = new Map<string, Known>();
const known = (row: KeptFacts): Known => ({ madeFrom: row.madeFrom, facts: unpack(row) });
/** How often each couldn't be made, or not in full. After `TRIES` it is left until the app is next opened. */
const failed = new Map<string, number>();
const TRIES = 3;
const nameOf = (s: Source): string => `${s.id} ${s.madeFrom}`;

async function look(): Promise<Facts & { left: Source[] }> {
  const { rounds, have } = await takeStock();
  // Deleted, or changed by a backup without a new time on it. What is made next can be marked just the same and say something else.
  for (const id of read.keys()) if (!have.has(id)) read.delete(id);
  const unread = rounds.filter((r) => have.has(r.id) && read.get(r.id)?.madeFrom !== have.get(r.id)).map((r) => r.id);
  for (const row of unread.length ? await db.roundFacts.bulkGet(unread) : []) if (row) read.set(row.id, known(row));
  const now = (id: string): Known | undefined => (have.has(id) ? read.get(id) : unkept.get(id));
  const left = rounds.filter((r) => now(r.id)?.madeFrom !== r.madeFrom && (failed.get(nameOf(r)) ?? 0) < TRIES);
  return { rounds: rounds.flatMap((r) => now(r.id)?.facts ?? []), working: left.length, left };
}

// ---- Making them ----

/** A phone can shut a worker down without a word. One round takes well under a second. */
const QUIET_MS = 20_000;

let making: Promise<void> | null = null;
/** Brings every round up to date. Does nothing while a competition is being played. */
export function makeAll(): Promise<void> {
  making ??= (async () => {
    for (;;) {
      if (await isLocked()) return;
      const { left } = await look();
      if (!left.length) return;
      const done = await inWorker(left);
      const still = new Set((await look()).left.map(nameOf));
      // One that the worker went through and couldn't do won't go better next time. One it never got to might.
      for (const s of left.map(nameOf)) if (still.has(s)) failed.set(s, done ? TRIES : (failed.get(s) ?? 0) + 1);
    }
  })()
    .catch(() => undefined)
    .finally(() => {
      making = null;
      void again(); // in case the browser doesn't pass on what a worker has written
    });
  return making;
}
/** Whether it went through them all. */
function inWorker(list: Source[]): Promise<boolean> {
  const hear = (rows: KeptFacts[]): void => {
    for (const row of rows) unkept.set(row.id, known(row));
    if (rows.length) void again();
  };
  if (typeof Worker === 'undefined') return makeFacts(list, (_, noRoom) => hear(noRoom)).then(() => true);
  const w = new Worker(new URL('../worker/stats.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<boolean>((done) => {
    const wait = () => setTimeout(() => done(false), QUIET_MS);
    let quiet = wait();
    w.onmessage = ({ data }: MessageEvent<Word>) => {
      clearTimeout(quiet);
      if ('done' in data) return done(data.done);
      quiet = wait();
      hear(data.noRoom);
    };
    w.onerror = () => done(false);
    w.postMessage(list);
  }).finally(() => w.terminate());
}
/** A moment after a round ends, so that they are ready before anyone looks. Not before the screen with the score has settled. */
export function makeSoon(): void {
  if (typeof Worker !== 'undefined') setTimeout(() => void makeAll(), 1500);
}

// ---- Reading them ----

/** For code outside a screen: every round's facts, up to date. Empty while a competition is being played. */
export async function loadFacts(): Promise<RoundFacts[]> {
  await makeAll();
  return (await isLocked()) ? [] : (await look()).rounds;
}

let latest: Facts | null = null;
const listeners = new Set<() => void>();
function show({ rounds, working }: Facts): void {
  latest = { rounds, working };
  for (const f of listeners) f();
}
const again = async (): Promise<void> => {
  if (listeners.size) await look().then(show, () => undefined);
};
let stop: (() => void) | null = null;
function listen(f: () => void): () => void {
  listeners.add(f);
  if (!stop) {
    const next = (now: Facts): void => {
      show(now);
      if (now.working) void makeAll();
    };
    const s = liveQuery(look).subscribe({ next, error: () => undefined });
    stop = () => s.unsubscribe();
  }
  return () => {
    listeners.delete(f);
    if (listeners.size) return;
    stop?.();
    stop = null;
  };
}
/** Null while they are being read, and all through a competition, when none of this may be shown. Rounds come in as they are worked out. */
export function useFacts(): Facts | null {
  const locked = useCompetition();
  const facts = useSyncExternalStore(listen, () => latest);
  useEffect(() => {
    if (!locked && facts?.working) void makeAll();
  }, [locked]);
  return locked ? null : facts;
}
