/**
 * What the player's finished rounds say about their game. Worked out in the background when a round ends or a screen asks, kept on the
 * phone, and made again when a round, its course or the way it is worked out changes. Practice rounds aren't in it.
 */
import { liveQuery } from 'dexie';
import { useEffect, useSyncExternalStore } from 'react';
import type { RoundFacts } from '../stats/types.ts';
import type { Word } from '../worker/stats.worker.ts';
import { isLocked, useCompetition } from './competition.ts';
import { db, type KeptFacts } from './db.ts';
import { makeFacts, takeStock, type Source } from './makeFacts.ts';

export interface Facts {
  /** Latest first. While one is made again, it stays here as it was. */
  rounds: RoundFacts[];
  /** Rounds still being worked out. */
  working: number;
}

/** What has been read, so that each is read once and not every time another is ready. */
const read = new Map<string, KeptFacts>();
/** Made, with no room on the phone to keep them. */
const unkept = new Map<string, KeptFacts>();
/** Couldn't be made, or not in full. Not tried again until the app is next opened. */
const failed = new Set<string>();
const nameOf = (s: Source): string => `${s.id} ${s.madeFrom}`;

async function look(): Promise<Facts & { left: Source[] }> {
  const { rounds, have } = await takeStock();
  const unread = rounds.filter((r) => have.has(r.id) && read.get(r.id)?.madeFrom !== have.get(r.id)).map((r) => r.id);
  for (const row of unread.length ? await db.roundFacts.bulkGet(unread) : []) if (row) read.set(row.id, row);
  const now = (id: string): KeptFacts | undefined => (have.has(id) ? read.get(id) : unkept.get(id));
  const left = rounds.filter((r) => now(r.id)?.madeFrom !== r.madeFrom && !failed.has(nameOf(r)));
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
      await inWorker(left);
      const after = await look();
      const still = new Set(after.left.map(nameOf));
      for (const s of left) if (still.has(nameOf(s))) failed.add(nameOf(s));
    }
  })()
    .catch(() => undefined)
    .finally(() => (making = null));
  return making;
}
function inWorker(list: Source[]): Promise<void> {
  const hear = (rows: KeptFacts[]): void => {
    for (const row of rows) unkept.set(row.id, row);
    if (rows.length) void again();
  };
  if (typeof Worker === 'undefined') return makeFacts(list, (_, noRoom) => hear(noRoom));
  const w = new Worker(new URL('../worker/stats.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<void>((done) => {
    let quiet = setTimeout(done, QUIET_MS);
    w.onmessage = ({ data }: MessageEvent<Word>) => {
      clearTimeout(quiet);
      if ('done' in data) return done();
      quiet = setTimeout(done, QUIET_MS);
      hear(data.noRoom);
    };
    w.onerror = () => done();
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
function show({ left, ...facts }: Awaited<ReturnType<typeof look>>): void {
  latest = facts;
  for (const f of listeners) f();
  if (left.length) void makeAll();
}
const again = async (): Promise<void> => {
  if (listeners.size) show(await look());
};
let stop: (() => void) | null = null;
function listen(f: () => void): () => void {
  listeners.add(f);
  if (!stop) {
    const s = liveQuery(look).subscribe({ next: show, error: () => undefined });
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
