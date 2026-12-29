/** Downloaded courses, and what the player adds to them. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { buildCourse } from '../course/edits.ts';
import { editId, type Change, type Course, type MyCourse, type Scorecard } from '../course/mine.ts';
import { readPhoto, type PhotoPack } from '../course/photo.ts';
import { checkLinzKey, keyAge, linzTileUrl, type KeyCheck } from '../course/linz.ts';
import type { Terrain } from '../course/terrain.ts';
import type { CoursePack } from '../course/types.ts';
import { stamp } from '../course/update.ts';
import { withoutHeights } from '../round/competition.ts';
import { unpackTerrain } from '../worker/terrain.ts';
import { isLocked, useCompetition } from './competition.ts';
import { db, getSettings, saveSettings } from './db.ts';

export {
  cancelDownload, downloadCourse, downloadMany, needsUpdate, outOfRoom, photoMissing, provider, removeDownload, sayBytes, startDownload, useDownload, useFailed, useRunning, useSavedCourses,
  type Download,
} from './downloads.ts';

/** The map data on the screen, which is what a change made now is a change to. */
let shown: CoursePack | null = null;

export async function getCourse(id: string): Promise<Course | null> {
  const saved = await db.packs.get(id);
  if (!saved) return null;
  shown = saved.pack;
  const edits = await db.courseEdits.where('courseId').equals(id).toArray();
  const cards = await db.scorecards.where('courseId').equals(id).toArray();
  const course = buildCourse(saved.pack, edits, cards);
  return (await isLocked()) ? withoutHeights(course) : course;
}
/**
 * Undefined while loading, null when the course isn't on this phone. Updates itself after every change. With no id yet it is still
 * loading: an answer to that would stay up until the real one, and a round would open as if its course had gone.
 */
export function useCourse(id: string): Course | null | undefined {
  const locked = useCompetition();
  const course = useLiveQuery(() => (id ? getCourse(id) : undefined), [id, locked]);
  // The last one stays up until the next is read, and mustn't show heights for that moment.
  return useMemo(() => (course && locked && !course.heightsHidden ? withoutHeights(course) : course), [course, locked]);
}

/** Only the newest course is kept in memory: a big one is tens of megabytes unpacked. */
let open: { id: string; terrain?: [version: string, Promise<Terrain | null>]; photo?: [version: string, Promise<PhotoPack | null>] } = { id: '' };
async function once<K extends 'terrain' | 'photo'>(id: string, kind: K, version: string, load: () => Promise<unknown>): Promise<never> {
  if (open.id !== id) open = { id };
  const mine = open;
  if (mine[kind]?.[0] !== version) {
    const loading = load();
    mine[kind] = [version, loading] as never;
    // Don't remember a failure, so that looking again can work.
    loading.catch(() => mine[kind]?.[1] === loading && delete mine[kind]);
  }
  return mine[kind]![1] as Promise<never>;
}

/** Null when there are no heights for this course, or it isn't on this phone, or a competition is on. */
export async function loadTerrain(id: string): Promise<Terrain | null> {
  if (await isLocked()) return null;
  const saved = await db.downloads.get(id);
  return once(id, 'terrain', saved?.version ?? '', async () => {
    // Read together: an update between the two would put new heights on the old scale.
    const [meta, file] = await db.transaction('r', db.packs, db.packFiles, async () => [(await db.packs.get(id))?.pack.terrain, await db.packFiles.get(`${id}/terrain`)] as const);
    return meta && file ? unpackTerrain(file.bytes, meta) : null;
  });
}
/** Null when the phone has no photo of this course. */
export async function loadPhoto(id: string): Promise<PhotoPack | null> {
  const saved = await db.downloads.get(id);
  return once(id, 'photo', saved?.photoVersion ?? '', async () => {
    const file = await db.packFiles.get(`${id}/photo`);
    return file ? readPhoto(file.bytes) : null;
  });
}
/** Undefined while loading. Changes by itself when a download finishes or the course is updated. */
function useFile<T>(id: string, version: 'version' | 'photoVersion', load: (id: string) => Promise<T | null>): T | null | undefined {
  const now = useLiveQuery(async () => (await db.downloads.get(id))?.[version] ?? '', [id]);
  const locked = useCompetition();
  const [got, setGot] = useState<{ id: string; file: T | null }>();
  useEffect(() => {
    let here = true;
    if (now !== undefined) void load(id).catch(() => null).then((file) => here && setGot({ id, file }));
    return () => void (here = false);
  }, [id, now, locked]);
  return got?.id === id ? got.file : undefined;
}
export const usePhoto = (id: string): PhotoPack | null | undefined => useFile(id, 'photoVersion', loadPhoto);
export function useTerrain(id: string): Terrain | null | undefined {
  const terrain = useFile(id, 'version', loadTerrain);
  return useCompetition() ? null : terrain;
}

/** Asks LINZ about a key and remembers what it said, if it is still the one in use. */
export async function askAboutKey(key: string): Promise<KeyCheck> {
  const says = await checkLinzKey(key);
  if (says === 'offline' || says === 'busy') return says;
  await db.transaction('rw', db.settings, async () => {
    if ((await getSettings()).linzKey === key) await saveSettings({ linzKeyState: says });
  });
  return says;
}
let asked = '';
/**
 * The player's own LINZ Basemaps key, and the tile address to give the map. Null without one, and
 * null once LINZ has turned it down, so the map doesn't ask for hundreds of photos it won't get.
 * A key that hasn't been checked, or is near its end, is checked once each time the app is opened.
 */
export function useLinz(): { key: string; url: string } | null {
  const s = useLiveQuery(getSettings, []);
  const key = s?.linzKey ?? null;
  const state = s?.linzKeyState ?? null;
  const at = s?.linzKeyAt ?? null;
  useEffect(() => {
    if (!key || asked === key || !navigator.onLine) return;
    if (state === null || (state === 'ok' && keyAge(key, at, Date.now()).state !== 'fine')) {
      asked = key;
      void askAboutKey(key);
    }
  }, [key, state, at]);
  return useMemo(() => (key && state !== 'expired' && state !== 'wrong' ? { key, url: linzTileUrl(key) } : null), [key, state]);
}

export async function saveMyCourse(id: string, change: Partial<Omit<MyCourse, 'id' | 'updatedAt'>>): Promise<void> {
  await db.transaction('rw', db.myCourses, async () => {
    const old = (await db.myCourses.get(id)) ?? { id, favourite: false, openedAt: null, updatedAt: 0 };
    await db.myCourses.put({ ...old, ...change, updatedAt: change.favourite === undefined ? old.updatedAt : Date.now() });
  });
}

/** One tap on the screen can change several things. They are saved together or not at all. */
export const saveEdits = (courseId: string, changes: Change[]): Promise<void> =>
  db.transaction('rw', db.courseEdits, db.deleted, async () => {
    const at = Date.now();
    const pack = shown?.id === courseId ? shown : null;
    const old = await db.courseEdits.bulkGet(changes.map((c) => editId(courseId, c)));
    // Saying that a change still holds isn't a new change, and mustn't look newer than what was done after it.
    const when = (c: Change, i: number): number => (old[i] && JSON.stringify(old[i].value) === JSON.stringify(c.value) ? old[i].updatedAt : at);
    const rows = changes.map((c, i) => ({ ...c, id: editId(courseId, c), courseId, updatedAt: when(c, i), ...(pack ? { was: stamp(pack, c) } : {}) }));
    await db.courseEdits.bulkPut(rows);
    await db.deleted.bulkDelete(rows.map((r) => r.id));
  });
/** Puts these things back to how the map had them. */
export const dropEdits = (ids: string[]): Promise<void> =>
  db.transaction('rw', db.courseEdits, db.deleted, async () => {
    await db.courseEdits.bulkDelete(ids);
    await db.deleted.bulkPut(ids.map((id) => ({ id, table: 'courseEdits' as const, at: Date.now() })));
  });

export async function saveCard(card: Scorecard): Promise<void> {
  await db.transaction('rw', db.scorecards, db.deleted, async () => {
    await db.scorecards.put({ ...card, updatedAt: Date.now() });
    await db.deleted.delete(card.id);
  });
}
export const deleteCard = async (id: string): Promise<void> => {
  await db.transaction('rw', db.scorecards, db.deleted, async () => {
    await db.scorecards.delete(id);
    await db.deleted.put({ id, table: 'scorecards', at: Date.now() });
  });
};
