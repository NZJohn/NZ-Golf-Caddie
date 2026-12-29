/** What the player's finished rounds say about their game: made in the background, kept on the phone, and made again when a round or its course changes. */
import { liveQuery } from 'dexie';
import { useSyncExternalStore } from 'react';
import type { RoundFacts } from '../stats/types.ts';
import { isLocked, useCompetition } from './competition.ts';
import { db } from './db.ts';
import { makeFacts, takeStock, type ToMake } from './makeFacts.ts';

export interface Facts {
  /** Latest first. */
  rounds: RoundFacts[];
  /** Rounds still being worked out. */
  working: number;
}

/** What has been read, so that a round is read once and not again whenever another one is made. */
const read = new Map<string, { madeFrom: string; facts: RoundFacts | null }>();

async function readFacts(): Promise<Facts & { left: ToMake[] }> {
  const { rounds, have } = await takeStock();
  const wanted = rounds.filter((r) => have.has(r.id) && read.get(r.id)?.madeFrom !== have.get(r.id)).map((r) => r.id);
  for (const row of await db.roundFacts.bulkGet(wanted)) if (row) read.set(row.id, { madeFrom: row.madeFrom, facts: row.facts });
  const left = rounds.filter((r) => have.get(r.id) !== r.madeFrom && !failed.has(r.madeFrom + r.id));
  // One that is being made again stays up as it was until the new one is ready.
  return { rounds: rounds.flatMap((r) => (have.has(r.id) ? (read.get(r.id)?.facts ?? []) : [])), working: left.length, left };
}

/** Not tried again until the app is next opened. */
const failed = new Set<string>();
let making: Promise<void> | null = null;

/** Brings every round's facts up to date, in a worker. Does nothing while a competition is being played. */
export function makeAll(): Promise<void> {
  making ??= (async () => {
    if (await isLocked()) return;
    const { left } = await readFacts();
    if (!left.length) return;
    const list = [...left].sort((a, b) => a.courseId.localeCompare(b.courseId));
    await run(list);
    const { have } = await takeStock();
    for (const r of list) if (have.get(r.id) !== r.madeFrom) failed.add(r.madeFrom + r.id);
  })().finally(() => (making = null));
  return making;
}
function run(list: ToMake[]): Promise<void> {
  if (typeof Worker === 'undefined') return makeFacts(list, () => undefined);
  const w = new Worker(new URL('../worker/stats.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<void>((done) => {
    w.onmessage = ({ data }: MessageEvent<{ id?: string; done?: true }>) => data.done && done();
    w.onerror = () => done();
    w.postMessage(list);
  }).finally(() => w.terminate());
}

/** Up to date facts for code outside a screen. Empty while a competition is being played. */
export async function loadFacts(): Promise<RoundFacts[]> {
  if (await isLocked()) return [];
  await makeAll();
  return (await readFacts()).rounds;
}

let latest: Facts | null = null;
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;
function listen(f: () => void): () => void {
  listeners.add(f);
  stop ??= (() => {
    const s = liveQuery(readFacts).subscribe({
      next: ({ left, ...facts }) => {
        latest = facts;
        for (const g of listeners) g();
        if (left.length) void makeAll();
      },
      error: () => undefined,
    });
    return () => s.unsubscribe();
  })();
  return () => {
    listeners.delete(f);
    if (listeners.size) return;
    stop?.();
    stop = null;
  };
}
/** Null while loading, and all through a competition, when none of this may be shown. Rounds come in as they are worked out. */
export function useFacts(): Facts | null {
  const locked = useCompetition();
  const facts = useSyncExternalStore(listen, () => latest);
  return locked ? null : facts;
}
