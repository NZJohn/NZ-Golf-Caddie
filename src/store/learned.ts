/**
 * What the player's own shots say about their clubs, for the caddie, My bag and the club's own page. Worked out in the background
 * when a round, a range session or the bag changes, and never while a round is on the screen or a competition is being played.
 * The last answer is kept in localStorage, so that the caddie has it from the first moment. It is in no backup: it can be made again.
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Bag, Club, Settings } from '../bag/model.ts';
import type { SwingSize } from '../caddie/calibrate.ts';
import { withDistance } from '../range/numbers.ts';
import { FEW, swingKey, type Learned, type Suggestion } from '../stats/learn.ts';
import type { LearnAsk } from '../worker/learn.worker.ts';
import { isLocked, useCompetition } from './competition.ts';
import { DATABASE, bagClubs, db, getSettings, saveClubs, saveSettings } from './db.ts';
import { learnFrom } from './learnFrom.ts';
import { takeStock } from './makeFacts.ts';
import { makeAll, onlyHere } from './stats.ts';

/** Goes up when the same shots would give a different answer. */
const VERSION = 1;
const NAME = 'learned';

interface Kept {
  /** Everything it was made from, in short. */
  key: string;
  learned: Learned;
}
let kept: Kept | null | undefined;
const listeners = new Set<() => void>();
/** The last answer. */
export function showing(): Learned | null {
  if (kept === undefined) {
    try {
      const got = JSON.parse(localStorage.getItem(NAME) ?? 'null') as Kept | null;
      kept = got && Array.isArray(got.learned?.records) && Array.isArray(got.learned.suggestions) && Array.isArray(got.learned.spreads) ? got : null;
    } catch {
      kept = null;
    }
  }
  return kept?.learned ?? null;
}
function keep(k: Kept): void {
  kept = k;
  try {
    localStorage.setItem(NAME, JSON.stringify(k));
  } catch {
    // No room. It is still here until the app closes, and is made again next time.
  }
  for (const f of listeners) f();
}

function forget(): void {
  if (!showing()) return;
  kept = null;
  localStorage.removeItem(NAME);
  for (const f of listeners) f();
}

/** The parts of a club that change what its shots say. Not its place in the list. */
const mattersOf = (clubs: Club[]) => clubs.map(partsOf).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
const partsOf = ({ id, kind, loft, carry, total, trajectory, shape, miss, threeQuarter, half, monitor, setAt }: Club) => [id, kind, loft, carry, total, trajectory, shape, miss, threeQuarter, half, monitor, setAt];
/** Short, because it is kept. */
function hash(text: string): string {
  let [a, b] = [0x811c9dc5, 0x1000193];
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(i), 0x85ebca6b) ^ (b >>> 13);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${text.length}`;
}

/** Looks whether anything has changed, and works it out again if so. */
async function bringUpToDate(bagId: string): Promise<void> {
  if (await isLocked()) return;
  const [bag, clubs, settings, sessions] = await Promise.all([db.bags.get(bagId), bagClubs(bagId), getSettings(), db.ranges.toArray()]);
  if (!bag) return;
  const range = sessions.filter((s) => s.finishedAt !== null && s.shots.length > 0);
  let stock = await takeStock();
  if (!stock.rounds.length && !range.length) return forget(); // nothing to go by, so no worker is started for it
  const more: LearnAsk[5] = { lies: settings.lies, windGrowsWithHeight: settings.windGrowsWithHeight, no: settings.noChange };
  // By what is kept of each round as well as what should be, so that one that couldn't be made this time counts once it is.
  const keyNow = (): string => hash(JSON.stringify([
    VERSION, bag.id, bag.handicap, bag.measuredTempC, bag.measuredAltitudeM, mattersOf(clubs), more,
    stock.rounds.map((r) => [r.id, r.madeFrom, stock.have.get(r.id)]), range.map((s) => [s.id, s.updatedAt, s.shots.length]),
  ]));
  showing();
  if (kept?.key === keyNow()) return;
  await makeAll();
  stock = await takeStock();
  if (await isLocked()) return;
  const ids = stock.rounds.map((r) => r.id);
  keep({ key: keyNow(), learned: await inWorker([bag, clubs, ids, onlyHere(ids), range, more]) });
}
/** A phone can shut a worker down without a word. */
const QUIET_MS = 60_000;
function inWorker(ask: LearnAsk): Promise<Learned> {
  if (typeof Worker === 'undefined') return learnFrom(...ask);
  const w = new Worker(new URL('../worker/learn.worker.ts', import.meta.url), { type: 'module', name: DATABASE });
  return new Promise<Learned>((done, fail) => {
    setTimeout(() => fail(new Error('Learning took too long.')), QUIET_MS);
    w.onmessage = ({ data }: MessageEvent<Learned>) => done(data);
    w.onerror = (e) => fail(new Error(e.message));
    w.postMessage(ask);
  }).finally(() => w.terminate());
}

let going: Promise<void> | null = null;
let next: string | null = null;
/** One at a time. Whatever changes meanwhile is looked at once more at the end. */
export function learnAgain(bagId: string): Promise<void> {
  next = bagId;
  going ??= (async () => {
    while (next !== null) {
      const id = next;
      next = null;
      await bringUpToDate(id).catch(() => undefined); // the last answer stays, and the next look tries again
    }
  })().finally(() => (going = null));
  return going;
}

const listen = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/**
 * What is known about the clubs in this bag. Null when nothing is, and all through a competition. `quiet` while a round is on the
 * screen: then what is known stays as it is. `at` is where the player is in the app, so that going somewhere looks again.
 */
export function useLearned(bag: Bag | undefined, clubs: Club[], settings: Settings | undefined, { quiet, at }: { quiet: boolean; at: string }): Learned | null {
  const locked = useCompetition();
  const latest = useSyncExternalStore(listen, showing);
  // What was being worked out as the round opened mustn't change the club in the middle of a hole.
  const before = useRef(latest);
  if (!quiet) before.current = latest;
  const learned = before.current;
  const about = JSON.stringify([mattersOf(clubs), bag, settings?.lies, settings?.noChange, settings?.windGrowsWithHeight]);
  useEffect(() => {
    if (!bag || quiet || locked) return;
    // Not in the way of a screen that has only just opened.
    const soon = setTimeout(() => void learnAgain(bag.id), 400);
    return () => clearTimeout(soon);
  }, [about, quiet, locked, at]);
  return !locked && learned && learned.bagId === bag?.id ? learned : null;
}
/** The clubs as the caddie wants them, each with the player's own scatter where there are enough shots to know it. */
export function useWithScatter(clubs: Club[], learned: Learned | null): Club[] {
  return useMemo(() => withScatter(clubs, learned), [clubs, learned]);
}
export function withScatter(clubs: Club[], learned: Learned | null): Club[] {
  const own = new Map(learned?.spreads.filter((s) => s.shots >= FEW).map((s) => [s.clubId, s]));
  if (!own.size) return clubs;
  return clubs.map((c) => (own.has(c.id) ? { ...c, scatter: own.get(c.id) } : c));
}

// ---- Their answer ----

/** Puts these in the bag. The clubs are read again first, so nothing changed since is lost. */
export async function takeSuggestions(bagId: string, list: Suggestion[]): Promise<void> {
  const before = await bagClubs(bagId);
  const after = list.reduce((all, s) => all.map((c) => (c.id === s.clubId ? withDistance(c, s.size, Math.round(s.toM)) : c)), before);
  await saveClubs(bagId, after.filter((c, i) => c !== before[i]));
}
/** Gives one swing back the distance it had. Anything else changed since stays. */
export async function putBack(was: Club, size: SwingSize): Promise<void> {
  const club = await db.clubs.get(was.id);
  if (!club) return;
  await saveClubs(club.bagId, [{ ...club, ...(size === 'full' ? { carry: was.carry, total: was.total, monitor: was.monitor } : { [size]: was[size] }), setAt: { ...club.setAt, [size]: was.setAt?.[size] } }]);
}
/** Quiet about this one until the shots after this moment say the same by themselves. Null takes that back. */
export async function sayNo(clubId: string, size: SwingSize, at: number | null): Promise<void> {
  const { [swingKey(clubId, size)]: _, ...rest } = (await getSettings()).noChange ?? {};
  await saveSettings({ noChange: at === null ? rest : { ...rest, [swingKey(clubId, size)]: at } });
}
