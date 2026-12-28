/** Downloaded courses, and what the player adds to them. */
import { useLiveQuery } from 'dexie-react-hooks';
import { buildCourse } from '../course/edits.ts';
import { editId, type Change, type Course, type MyCourse, type Scorecard } from '../course/mine.ts';
import { readPhoto, type PhotoPack } from '../course/photo.ts';
import type { FetchOptions } from '../course/provider.ts';
import { shippedCourses } from '../course/shipped.ts';
import { decodeTerrain, type Terrain } from '../course/terrain.ts';
import { db } from './db.ts';

export const provider = shippedCourses(document.baseURI);

export async function downloadCourse(id: string, options: FetchOptions = {}): Promise<void> {
  const c = provider.list().find((x) => x.id === id);
  const files = await provider.fetch(id, options);
  await db.transaction('rw', db.packs, db.packFiles, async () => {
    await db.packFiles.where('courseId').equals(id).delete();
    for (const kind of ['terrain', 'photo'] as const) {
      const bytes = files[kind];
      if (bytes) await db.packFiles.put({ id: `${id}/${kind}`, courseId: id, bytes });
    }
    await db.packs.put({
      id,
      pack: files.pack,
      version: c?.version ?? '',
      photoVersion: files.photo ? (c?.photo?.version ?? '') : null,
      bytes: (c?.bytes ?? 0) + (files.photo?.length ?? 0),
      downloadedAt: Date.now(),
    });
  });
}

/** Frees the space. Scorecards, changes and stars stay. */
export const removeDownload = (id: string): Promise<void> =>
  db.transaction('rw', db.packs, db.packFiles, async () => {
    await db.packs.delete(id);
    await db.packFiles.where('courseId').equals(id).delete();
  });

export async function getCourse(id: string): Promise<Course | null> {
  const saved = await db.packs.get(id);
  if (!saved) return null;
  const edits = await db.courseEdits.where('courseId').equals(id).toArray();
  const cards = await db.scorecards.where('courseId').equals(id).toArray();
  return buildCourse(saved.pack, edits, cards);
}
/** Undefined while loading, null when the course isn't on this phone. Updates itself after every change. */
export const useCourse = (id: string): Course | null | undefined => useLiveQuery(() => getCourse(id), [id]);

const open = new Map<string, { version: string; terrain?: Promise<Terrain | null>; photo?: Promise<PhotoPack | null> }>();
/** Keeps only the newest course in memory: a big one is tens of megabytes unpacked. */
async function files(id: string) {
  const saved = await db.packs.get(id);
  const version = saved ? `${saved.version}/${saved.photoVersion}/${saved.downloadedAt}` : '';
  let mine = open.get(id);
  if (!mine || mine.version !== version) {
    open.clear();
    open.set(id, (mine = { version }));
  }
  return { mine, saved };
}

export async function loadTerrain(id: string): Promise<Terrain | null> {
  const { mine, saved } = await files(id);
  return (mine.terrain ??= (async () => {
    const f = await db.packFiles.get(`${id}/terrain`);
    if (!f || !saved?.pack.terrain) return null;
    return decodeTerrain(await gunzip(f.bytes), saved.pack.terrain);
  })());
}
export async function loadPhoto(id: string): Promise<PhotoPack | null> {
  const { mine } = await files(id);
  return (mine.photo ??= db.packFiles.get(`${id}/photo`).then((f) => (f ? readPhoto(f.bytes) : null)));
}

/** Some servers unzip a .gz file on the way, so look before unzipping it here. */
async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const out = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function saveMyCourse(id: string, change: Partial<Omit<MyCourse, 'id' | 'updatedAt'>>): Promise<void> {
  await db.transaction('rw', db.myCourses, async () => {
    const old = (await db.myCourses.get(id)) ?? { id, favourite: false, openedAt: null };
    await db.myCourses.put({ ...old, ...change, updatedAt: Date.now() });
  });
}

/** One tap on the screen can change several things. They are saved together or not at all. */
export const saveEdits = (courseId: string, changes: Change[]): Promise<void> =>
  db.transaction('rw', db.courseEdits, db.deleted, async () => {
    const at = Date.now();
    const rows = changes.map((c) => ({ ...c, id: editId(courseId, c), courseId, updatedAt: at }));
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
export const deleteCard = (id: string): Promise<void> =>
  db.transaction('rw', db.scorecards, db.deleted, async () => {
    await db.scorecards.delete(id);
    await db.deleted.put({ id, table: 'scorecards', at: Date.now() });
  });
