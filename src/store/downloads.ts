/** Getting courses onto the phone, keeping them up to date, and taking them off again. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import { readPhoto } from '../course/photo.ts';
import { CourseError, type CourseSummary, type FetchOptions } from '../course/provider.ts';
import { shippedCourses } from '../course/shipped.ts';
import type { CoursePack } from '../course/types.ts';
import { gunzip } from '../course/unzip.ts';
import { db, type SavedCourse } from './db.ts';

export const provider = shippedCourses(globalThis.document?.baseURI ?? 'http://localhost/');
const find = (id: string): CourseSummary | undefined => provider.list().find((c) => c.id === id);

// ---- What is here, and what is newer ----

/** The course has newer map data or a newer photo than the phone does. */
export const needsUpdate = (saved: SavedCourse, now: CourseSummary): boolean =>
  saved.version !== now.version || (saved.photoVersion !== null && !!now.photo && saved.photoVersion !== now.photo.version);
/** There is a photo to be had, and the phone has none. */
export const photoMissing = (saved: SavedCourse, now: CourseSummary): boolean => saved.photoVersion === null && !!now.photo;

/** Every course on this phone, without opening any. Undefined while loading. */
export const useSavedCourses = (): SavedCourse[] | undefined => useLiveQuery(() => db.downloads.toArray(), []);

// ---- One download ----

export const sayBytes = (bytes: number): string => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(bytes < 9.95e6 ? 1 : 0)}\u00a0MB` : `${Math.max(1, Math.round(bytes / 1000))}\u00a0KB`);

/** Refuses before starting if the phone says there isn't room. Some browsers don't say. */
async function checkRoom(needed: number): Promise<void> {
  const { quota, usage } = (await globalThis.navigator?.storage?.estimate?.().catch(() => undefined)) ?? {};
  if (quota === undefined || usage === undefined) return;
  const free = Math.max(0, quota - usage);
  // Storing takes a little more than the files themselves.
  if (free < needed * 1.1) {
    throw new CourseError('space', `Not enough room on this phone. This needs ${sayBytes(needed * 1.1)} and there is ${sayBytes(free)} free.`);
  }
}
/** Whether a save failed because the phone is full. The database wraps the browser's error in its own, sometimes twice. */
export const outOfRoom = (e: unknown): boolean => {
  for (let x = e as { name?: string; inner?: unknown } | null | undefined, i = 0; x && i < 5; x = x.inner as typeof x, i++) if (x.name === 'QuotaExceededError') return true;
  return false;
};
async function keep(save: () => Promise<unknown>): Promise<void> {
  try {
    await save();
  } catch (e) {
    throw outOfRoom(e) ? new CourseError('space', 'This phone has run out of room. Remove a course you don’t need, then try again.') : e;
  }
}

const damaged = () => new CourseError('damaged', 'The download was damaged on the way, so it wasn’t kept. Try again.');
export function checkPack(id: string, p: CoursePack): void {
  if (typeof p !== 'object' || p === null) throw damaged();
  if (typeof p.schema === 'number' && p.schema > 1) throw new CourseError('newer', 'That course needs a newer version of the app. Update the app, then try again.');
  if (p.schema !== 1 || p.id !== id || ![p.holes, p.features, p.loops, p.boundary, p.centre].every(Array.isArray)) throw damaged();
}

/**
 * Fetches whatever the phone doesn't have, checks it, and keeps it. Each part is whole when it is
 * kept, so an old copy stays usable whatever happens. The course is kept before its photo comes,
 * and if only the photo fails, that is what this returns.
 *
 * Stopping the first download of a course leaves nothing behind. The app can be open in another tab,
 * so what is on the phone is looked at again whenever something is about to be kept or taken off.
 */
export async function downloadCourse(id: string, { onProgress, signal }: FetchOptions = {}): Promise<CourseError | null> {
  const now = find(id);
  if (!now) throw new CourseError('gone', 'That course isn’t in this version of the app.');
  const before = await db.downloads.get(id);
  const wantCourse = before?.version !== now.version;
  const photo = now.photo && now.photo.version !== before?.photoVersion ? now.photo : null;
  const courseBytes = wantCourse ? now.bytes : 0;
  const total = courseBytes + (photo?.bytes ?? 0);
  if (!total) return null;
  await checkRoom(total);
  const tell = (done: number) => onProgress?.(Math.min(done, total), total);
  const stopped = () => signal?.throwIfAborted();
  let first = false;
  try {
    if (wantCourse) {
      const old = before && (await db.packs.get(id));
      const files = await provider.fetch(id, { signal, haveTerrain: old?.pack.terrain, onProgress: (n, of) => tell((n / Math.max(1, of)) * courseBytes) });
      checkPack(id, files.pack);
      const t = files.pack.terrain;
      if (t && files.terrain) {
        const size = (await gunzip(files.terrain).catch(() => null))?.length;
        if (size !== t.width * t.height * (t.canopy ? 3 : 2)) throw damaged();
      }
      stopped();
      await keep(() =>
        db.transaction('rw', db.downloads, db.packs, db.packFiles, async () => {
          const here = await db.downloads.get(id);
          // Heights that hadn't changed weren't fetched, so without the old copy there would be none.
          if (before && !here) throw new CourseError('gone', 'This course has been taken off the phone, so it wasn’t updated.');
          await db.packs.put({ id, pack: files.pack });
          if (files.terrain) await db.packFiles.put({ id: `${id}/terrain`, courseId: id, bytes: files.terrain });
          else if (!files.sameTerrain) await db.packFiles.delete(`${id}/terrain`);
          await db.downloads.put({ id, version: now.version, photoVersion: here?.photoVersion ?? null, bytes: now.bytes, photoBytes: here?.photoBytes ?? 0, downloadedAt: Date.now() });
          first = !here;
        }),
      );
    }
    if (!photo) return null;
    try {
      const bytes = await provider.fetchPhoto(id, { signal, onProgress: (n) => tell(courseBytes + n) });
      try {
        readPhoto(bytes);
      } catch {
        throw damaged();
      }
      stopped();
      await keep(() =>
        db.transaction('rw', db.downloads, db.packFiles, async () => {
          // Nothing to go with if the course was removed in the meantime.
          if (!(await db.downloads.update(id, { photoVersion: photo.version, photoBytes: bytes.length, downloadedAt: Date.now() }))) return;
          await db.packFiles.put({ id: `${id}/photo`, courseId: id, bytes });
        }),
      );
      return null;
    } catch (e) {
      stopped();
      if (e instanceof CourseError) return e;
      throw e;
    }
  } catch (e) {
    // With a photo there too, another tab has finished what was stopped here.
    if (signal?.aborted && first) await erase(id, (here) => here.photoVersion === null);
    throw e;
  }
}

const erase = (id: string, only: (here: SavedCourse) => boolean = () => true): Promise<void> =>
  db.transaction('rw', db.downloads, db.packs, db.packFiles, async () => {
    const here = await db.downloads.get(id);
    if (here && !only(here)) return;
    await db.downloads.delete(id);
    await db.packs.delete(id);
    await db.packFiles.where('courseId').equals(id).delete();
  });
/** Frees the space. Scorecards, changes and stars stay. */
export async function removeDownload(id: string): Promise<void> {
  cancelDownload(id);
  await erase(id);
}

// ---- Downloads that carry on whatever screen is open ----

interface Job {
  /** 'done' covers the moment before the database tells the screens. */
  state: 'waiting' | 'downloading' | 'failed' | 'done';
  part: number;
  error: string | null;
  stop: AbortController;
  done: Promise<boolean>;
}
const isRunning = (j: Job): boolean => j.state === 'waiting' || j.state === 'downloading';
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
const change = (id: string, to: Partial<Job> | null): void => {
  const old = jobs.get(id);
  if (!to) jobs.delete(id);
  else if (old) jobs.set(id, { ...old, ...to });
  for (const f of listeners) f();
};
/** One at a time: on a weak signal, two at once only means that neither finishes. */
let queue: Promise<unknown> = Promise.resolve();

/** Starts it, or picks up what is missing from last time. Says whether everything came. */
export function startDownload(id: string): Promise<boolean> {
  const running = jobs.get(id);
  if (running && isRunning(running)) return running.done;
  const stop = new AbortController();
  const mine = () => jobs.get(id)?.stop === stop;
  const run = async (): Promise<boolean> => {
    if (stop.signal.aborted) return false;
    change(id, { state: 'downloading' });
    let shown = 0;
    try {
      const problem = await downloadCourse(id, {
        signal: stop.signal,
        onProgress: (done, total) => {
          // Whole percents are plenty. Bytes arrive in thousands of little pieces.
          const part = Math.floor((done / total) * 100) / 100;
          if (part === shown || !mine()) return;
          shown = part;
          change(id, { part });
        },
      });
      void askToKeep();
      if (mine()) change(id, problem ? { state: 'failed', error: `The course is on your phone, but its photo didn’t come. ${problem.message}` } : { state: 'done' });
      return !problem;
    } catch (e) {
      if (!mine()) return false;
      if (stop.signal.aborted) change(id, null);
      else change(id, { state: 'failed', error: e instanceof CourseError ? e.message : 'The phone couldn’t save the course. Try again.' });
      return false;
    }
  };
  const done = queue.then(run);
  queue = done;
  jobs.set(id, { state: 'waiting', part: 0, error: null, stop, done });
  change(id, {});
  return done;
}
/** Also clears the message left by one that failed. */
export function cancelDownload(id: string): void {
  jobs.get(id)?.stop.abort();
  if (jobs.has(id)) change(id, null);
}
/** For "download all favourites". Skips the ones that are here and up to date. */
export async function downloadMany(ids: string[]): Promise<{ failed: string[]; cancelled: string[] }> {
  const results = await Promise.all(ids.map(async (id) => [id, await startDownload(id)] as const));
  const not = results.filter(([, ok]) => !ok).map(([id]) => id);
  const failed = not.filter((id) => jobs.get(id)?.state === 'failed');
  return { failed, cancelled: not.filter((id) => !failed.includes(id)) };
}

/** Ask once that the browser doesn't clear the courses, and everything else, when space runs short. */
async function askToKeep(): Promise<void> {
  const s = globalThis.navigator?.storage;
  if (s?.persist && !(await s.persisted())) await s.persist();
}

export interface Download {
  /** 'failed' is about the last try only. The course may still be here: see `saved`. */
  state: 'none' | 'downloading' | 'ready' | 'failed';
  /** Downloading, but behind another one in the queue. */
  waiting: boolean;
  /** How much has come, 0 to 1. */
  part: number;
  /** What went wrong, fit to show the player. Only with 'failed'. */
  error: string | null;
  /** On this phone and usable, even while an update runs or after one fails. Undefined while finding out. */
  saved: SavedCourse | null | undefined;
  needsUpdate: boolean;
  photoMissing: boolean;
  /** Downloads it, updates it, or fetches just the photo: whatever is missing. */
  start(): void;
  cancel(): void;
}
export function useDownload(id: string): Download {
  const job = useSyncExternalStore(subscribe, () => jobs.get(id));
  const saved = useLiveQuery(async () => (await db.downloads.get(id)) ?? null, [id]);
  const now = find(id);
  return {
    state: job && isRunning(job) ? 'downloading' : job?.state === 'failed' ? 'failed' : job || saved ? 'ready' : 'none',
    waiting: job?.state === 'waiting',
    part: job?.part ?? 0,
    error: job?.error ?? null,
    saved,
    needsUpdate: !!saved && !!now && needsUpdate(saved, now),
    photoMissing: !!saved && !!now && photoMissing(saved, now),
    start: () => void startDownload(id),
    cancel: () => cancelDownload(id),
  };
}
/** The same list again until it changes, or React would never stop drawing. */
const listOf = (which: (j: Job) => boolean): (() => string[]) => {
  let last: string[] = [];
  return () => {
    const now = [...jobs].filter(([, j]) => which(j)).map(([id]) => id);
    if (now.join() !== last.join()) last = now;
    return last;
  };
};
const running = listOf(isRunning);
const failed = listOf((j) => j.state === 'failed');
/** The courses downloading or waiting to, in order. */
export const useRunning = (): string[] => useSyncExternalStore(subscribe, running);
/** The courses whose last try failed, until they are tried again. */
export const useFailed = (): string[] => useSyncExternalStore(subscribe, failed);
