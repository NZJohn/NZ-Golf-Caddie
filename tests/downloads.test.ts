import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writePhoto } from '../src/course/photo.ts';
import type { CourseError } from '../src/course/provider.ts';
import { decodeTerrain, encodeTerrain } from '../src/course/terrain.ts';
import { gunzip } from '../src/course/unzip.ts';
import {
  cancelDownload, downloadCourse, downloadMany, getCourse, loadPhoto, loadTerrain, needsUpdate, photoMissing, provider, removeDownload, saveCard, saveEdits,
  saveMyCourse, startDownload,
} from '../src/store/courses.ts';
import { db } from '../src/store/db.ts';

const WANAKA = 'wanaka-golf-club';
const CROMWELL = 'cromwell-golf-club';
const COURSES = new URL('../data/courses/', import.meta.url);
const about = (id: string) => provider.list().find((c) => c.id === id)!;
const webp = (n: number) => new Uint8Array(n).fill(7);
const photo = writePhoto(
  { minZoom: 14, maxZoom: 15, year: '2025', sets: ['test'], detailM: 0.3, attribution: 'LINZ' },
  [{ z: 14, x: 1, y: 2, webp: webp(3000) }, { z: 15, x: 2, y: 4, webp: webp(5000) }],
);

/** Stands in for the website: the real files, or whatever a test puts in their place. */
type Reply = (range: string | null, signal: AbortSignal) => Response | Promise<Response>;
let asked: string[] = [];
let instead: Record<string, Reply> = {};
const bytes = (path: string): Uint8Array => (path.startsWith('photos/') ? photo : new Uint8Array(readFileSync(new URL(path.replace('courses/', ''), COURSES))));
const send = (body: Uint8Array | string, init?: ResponseInit) => new Response(body as BodyInit, init);
/** Sends some of a file and then drops the connection. */
const breaksAfter = (body: Uint8Array, n: number, init?: ResponseInit) =>
  new Response(
    new ReadableStream({
      async start(c) {
        c.enqueue(body.slice(0, n));
        await new Promise((r) => setTimeout(r, 20));
        c.error(new TypeError('network error'));
      },
    }),
    init,
  );
/** Never finishes by itself. */
const hangs: Reply = (_, signal) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(signal.reason as Error)));
const noSignal: Reply = () => Promise.reject(new TypeError('Failed to fetch'));

const before = structuredClone([about(WANAKA), about(CROMWELL)]);
beforeEach(async () => {
  asked = [];
  instead = {};
  for (const [i, id] of [WANAKA, CROMWELL].entries()) Object.assign(about(id), before[i], { photo: { version: 'p1', bytes: photo.length, year: '2025', detailM: 0.3 } });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    const path = url.pathname.slice(1);
    asked.push(path);
    const range = new Headers(init.headers).get('range');
    if (instead[path]) return instead[path](range, init.signal!);
    if (path.startsWith('courses/') && !existsSync(new URL(path.replace('courses/', ''), COURSES))) return send('', { status: 404 });
    return send(bytes(path));
  });
  await Promise.all(db.tables.map((t) => t.clear()));
  for (const id of [WANAKA, CROMWELL]) cancelDownload(id);
});
afterEach(() => vi.unstubAllGlobals());

const problem = (e: unknown) => (e as CourseError).problem;
const fails = async (id = WANAKA): Promise<string | undefined> => downloadCourse(id).then((e) => e?.problem, problem);
const nothingSaved = async () => {
  for (const t of [db.downloads, db.packs, db.packFiles]) expect(await t.count(), t.name).toBe(0);
};
const files = [`courses/${WANAKA}.json`, `courses/${WANAKA}.terrain.bin.gz`, `photos/${WANAKA}.photo`];

describe('downloading a course', () => {
  it('keeps the course, its heights and its photo, and counts up to the end', async () => {
    const seen: number[] = [];
    expect(await downloadCourse(WANAKA, { onProgress: (n, of) => seen.push(n / of) })).toBeNull();
    expect(asked).toEqual(files);
    expect((await getCourse(WANAKA))!.pack.holes).toHaveLength(18);
    const t = (await loadTerrain(WANAKA))!;
    expect(t.ground).toHaveLength(t.meta.width * t.meta.height);
    expect((await loadPhoto(WANAKA))!.tile(15, 2, 4)).toHaveLength(5000);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
    expect(seen.at(-1)).toBe(1);
    const [saved] = await db.downloads.toArray();
    expect(saved).toMatchObject({ id: WANAKA, version: about(WANAKA).version, photoVersion: 'p1', bytes: about(WANAKA).bytes, photoBytes: photo.length });
    expect(needsUpdate(saved!, about(WANAKA)) || photoMissing(saved!, about(WANAKA))).toBe(false);
  });
  it('fetches nothing that is already here', async () => {
    await downloadCourse(WANAKA);
    asked = [];
    expect(await downloadCourse(WANAKA)).toBeNull();
    expect(asked).toEqual([]);
  });
  it('a course with no photo to be had is complete without one', async () => {
    about(WANAKA).photo = null;
    expect(await downloadCourse(WANAKA)).toBeNull();
    expect(asked).toEqual(files.slice(0, 2));
    expect(await loadPhoto(WANAKA)).toBeNull();
    expect(photoMissing((await db.downloads.get(WANAKA))!, about(WANAKA))).toBe(false);
  });
});

describe('when a download goes wrong', () => {
  it.each<[string, string, () => void]>([
    ['no signal', 'offline', () => void (vi.stubGlobal('navigator', { onLine: false }), (instead[files[0]!] = noSignal))],
    ['the course is missing', 'gone', () => void (instead[files[0]!] = () => send('', { status: 404 }))],
    ['the heights are missing', 'gone', () => void (instead[files[1]!] = () => send('', { status: 404 }))],
    ['the website is down', 'busy', () => void (instead[files[1]!] = () => send('', { status: 503 }))],
    ['Wi-Fi that wants a sign-in', 'damaged', () => void (instead[files[0]!] = () => send('<html>Welcome to the clubhouse</html>'))],
    ['the wrong course', 'damaged', () => void (instead[files[0]!] = () => send(bytes(`courses/${CROMWELL}.json`)))],
    ['half the course', 'damaged', () => void (instead[files[0]!] = () => send(bytes(files[0]!).slice(0, 9000)))],
    ['a course with its holes missing', 'damaged', () => void (instead[files[0]!] = () => send(JSON.stringify({ schema: 1, id: WANAKA })))],
    ['a course from a newer app', 'newer', () => void (instead[files[0]!] = () => send(JSON.stringify({ schema: 2, id: WANAKA })))],
    ['half the heights', 'damaged', () => void (instead[files[1]!] = () => send(bytes(files[1]!).slice(0, 50_000)))],
    ['another course’s heights', 'damaged', () => void (instead[files[1]!] = () => send(bytes(`courses/${CROMWELL}.terrain.bin.gz`)))],
  ])('%s: says so and keeps nothing', async (_, expected, breakIt) => {
    breakIt();
    expect(await fails()).toBe(expected);
    await nothingSaved();
  });

  it.each<[string, string, Reply]>([
    ['is missing', 'gone', () => send('', { status: 404 })],
    ['is cut short', 'damaged', () => send(photo.slice(0, 4000))],
    ['is something else', 'damaged', () => send('<html>')],
  ])('a photo that %s still leaves the course, and only the photo is fetched next time', async (_, expected, reply) => {
    instead[files[2]!] = reply;
    expect((await downloadCourse(WANAKA))?.problem).toBe(expected);
    const saved = (await db.downloads.get(WANAKA))!;
    expect(saved).toMatchObject({ photoVersion: null, photoBytes: 0 });
    expect([photoMissing(saved, about(WANAKA)), needsUpdate(saved, about(WANAKA))]).toEqual([true, false]);
    expect(await getCourse(WANAKA)).not.toBeNull();
    expect(await loadPhoto(WANAKA)).toBeNull();
    expect(await loadTerrain(WANAKA)).not.toBeNull();
    instead = {};
    asked = [];
    expect(await downloadCourse(WANAKA)).toBeNull();
    expect(asked).toEqual([files[2]]);
    expect(await loadPhoto(WANAKA)).not.toBeNull();
  });

  it('carries on from where the signal dropped', async () => {
    const whole = bytes(files[1]!);
    const ranges: (string | null)[] = [];
    instead[files[1]!] = (range) => {
      ranges.push(range);
      const from = Number(/bytes=(\d+)-/.exec(range ?? '')?.[1] ?? 0);
      const init = { status: from ? 206 : 200, headers: { etag: '"v1"', ...(from && { 'content-range': `bytes ${from}-${whole.length - 1}/${whole.length}` }) } };
      return from ? send(whole.slice(from), init) : breaksAfter(whole, 40_000, init);
    };
    expect(await downloadCourse(WANAKA)).toBeNull();
    expect(ranges).toEqual([null, 'bytes=40000-']);
    expect(await loadTerrain(WANAKA)).not.toBeNull();
  });
  it('starts the file again if the website can’t carry on, or the file has changed', async () => {
    const whole = bytes(files[1]!);
    let tries = 0;
    instead[files[1]!] = () => (tries++ ? send(whole, { headers: { etag: '"v2"' } }) : breaksAfter(whole, 40_000, { headers: { etag: '"v1"' } }));
    expect(await downloadCourse(WANAKA)).toBeNull();
    expect(await loadTerrain(WANAKA)).not.toBeNull();
  });

  it('stopping a first download leaves nothing, even with the course already here and the photo on its way', async () => {
    for (const slow of files) {
      instead = { [slow]: hangs };
      asked = [];
      const stop = new AbortController();
      const going = downloadCourse(WANAKA, { signal: stop.signal });
      await vi.waitFor(() => expect(asked).toContain(slow));
      stop.abort();
      await expect(going).rejects.toMatchObject({ name: 'AbortError' });
      await nothingSaved();
    }
  });

  it('says how much room is needed when there isn’t enough, before fetching anything', async () => {
    vi.stubGlobal('navigator', { onLine: true, storage: { estimate: async () => ({ quota: 5e6, usage: 4.8e6 }) } });
    await expect(downloadCourse(WANAKA)).rejects.toMatchObject({ problem: 'space', message: expect.stringMatching(/^Not enough room on this phone\. This needs \d\.\d\u00a0MB and there is 200\u00a0KB free\.$/) });
    expect(asked).toEqual([]);
  });
  it('says so when the phone runs out of room while saving, and the old copy stays', async () => {
    await downloadCourse(WANAKA);
    about(WANAKA).version = 'new';
    // As a browser does it: the whole save is undone, and the reason is inside the error.
    const noRoom = () => {
      throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    };
    db.packs.hook('updating', noRoom);
    expect(await fails()).toBe('space');
    db.packs.hook('updating').unsubscribe(noRoom);
    expect((await db.downloads.get(WANAKA))!.version).toBe(before[0]!.version);
    expect(await getCourse(WANAKA)).not.toBeNull();
  });
});

describe('updating', () => {
  it('fetches the course again but not heights or a photo that haven’t changed, and keeps the player’s work', async () => {
    await downloadCourse(WANAKA);
    const hole = (await getCourse(WANAKA))!.pack.holes[0]!;
    await saveMyCourse(WANAKA, { favourite: true });
    await saveEdits(WANAKA, [{ field: 'number', target: hole.id, value: 15 }]);
    await saveCard({ id: 'card', courseId: WANAKA, loopId: 'all', tee: 'White', colour: 'white', gender: 'men', holes: [], rating: null, slope: null, updatedAt: 1 });
    about(WANAKA).version = 'new';
    expect(needsUpdate((await db.downloads.get(WANAKA))!, about(WANAKA))).toBe(true);
    asked = [];
    expect(await downloadCourse(WANAKA)).toBeNull();
    expect(asked).toEqual([files[0]]);
    expect(needsUpdate((await db.downloads.get(WANAKA))!, about(WANAKA))).toBe(false);
    const course = (await getCourse(WANAKA))!;
    expect([course.edits.length, course.cards.length]).toEqual([1, 1]);
    expect((await db.myCourses.get(WANAKA))!.favourite).toBe(true);
    expect(await loadTerrain(WANAKA)).not.toBeNull();
    expect(await loadPhoto(WANAKA)).not.toBeNull();
  });
  it('a newer photo is fetched alone, and the screen gets the new one', async () => {
    await downloadCourse(WANAKA);
    const old = await loadPhoto(WANAKA);
    about(WANAKA).photo!.version = 'p2';
    expect(needsUpdate((await db.downloads.get(WANAKA))!, about(WANAKA))).toBe(true);
    asked = [];
    await downloadCourse(WANAKA);
    expect(asked).toEqual([files[2]]);
    expect(await loadPhoto(WANAKA)).not.toBe(old);
  });
  it('heights that have changed are fetched, and heights that have gone are removed', async () => {
    await downloadCourse(WANAKA);
    const pack = JSON.parse(new TextDecoder().decode(bytes(files[0]!))) as { terrain: { ground: { baseM: number } } | null };
    about(WANAKA).version = 'v2';
    pack.terrain!.ground.baseM += 1;
    instead[files[0]!] = () => send(JSON.stringify(pack));
    asked = [];
    await downloadCourse(WANAKA);
    expect(asked).toEqual(files.slice(0, 2));
    about(WANAKA).version = 'v3';
    pack.terrain = null;
    await downloadCourse(WANAKA);
    expect(await db.packFiles.get(`${WANAKA}/terrain`)).toBeUndefined();
    expect(await loadTerrain(WANAKA)).toBeNull();
  });
  it.each<[string, () => void]>([
    ['fails', () => void (instead[files[0]!] = () => send('', { status: 503 }))],
    ['brings damaged heights', () => void ((instead[files[0]!] = () => send(new TextDecoder().decode(bytes(files[0]!)).replace(/"baseM":[\d.]+/, '"baseM":1'))), (instead[files[1]!] = () => send('no')))],
  ])('an update that %s leaves the old copy as it was', async (_, breakIt) => {
    await downloadCourse(WANAKA);
    const all = async () => [await db.downloads.toArray(), await db.packs.toArray(), await db.packFiles.toArray()];
    const old = await all();
    about(WANAKA).version = 'new';
    breakIt();
    expect(await fails()).not.toBeUndefined();
    expect(await all()).toEqual(old);
  });
  it('stopping an update keeps the course and its old photo', async () => {
    await downloadCourse(WANAKA);
    about(WANAKA).version = 'new';
    about(WANAKA).photo!.version = 'p2';
    instead[files[2]!] = hangs;
    asked = [];
    const stop = new AbortController();
    const going = downloadCourse(WANAKA, { signal: stop.signal });
    await vi.waitFor(() => expect(asked).toContain(files[2]));
    stop.abort();
    await expect(going).rejects.toThrow();
    expect(await db.downloads.get(WANAKA)).toMatchObject({ version: 'new', photoVersion: 'p1' });
    expect(await loadPhoto(WANAKA)).not.toBeNull();
    expect(needsUpdate((await db.downloads.get(WANAKA))!, about(WANAKA))).toBe(true);
  });
});

describe('several at once', () => {
  it('are fetched one at a time, and one that fails doesn’t stop the rest', async () => {
    instead[files[0]!] = () => send('', { status: 503 });
    expect(await downloadMany([WANAKA, CROMWELL])).toEqual({ failed: [WANAKA], cancelled: [] });
    expect(asked.indexOf(`courses/${CROMWELL}.json`)).toBeGreaterThan(asked.lastIndexOf(files[0]!));
    expect(await db.downloads.toCollection().primaryKeys()).toEqual([CROMWELL]);
  });
  it('tells one that was cancelled from one that failed', async () => {
    instead[files[0]!] = () => send('', { status: 503 });
    const slow = `courses/${CROMWELL}.json`;
    instead[slow] = hangs;
    const both = downloadMany([WANAKA, CROMWELL]);
    await vi.waitFor(() => expect(asked).toContain(slow));
    cancelDownload(CROMWELL);
    expect(await both).toEqual({ failed: [WANAKA], cancelled: [CROMWELL] });
  });
  it('asking twice for the same course is one download', async () => {
    expect(await Promise.all([startDownload(WANAKA), startDownload(WANAKA)])).toEqual([true, true]);
    expect(asked).toEqual(files);
  });
  it('one that is cancelled while waiting is never asked for', async () => {
    instead[files[2]!] = async () => {
      await new Promise((r) => setTimeout(r, 60));
      return send(photo);
    };
    const first = startDownload(WANAKA);
    const second = startDownload(CROMWELL);
    await vi.waitFor(() => expect(asked).toContain(files[2]));
    cancelDownload(CROMWELL);
    expect(await Promise.all([first, second])).toEqual([true, false]);
    expect(asked.some((a) => a.includes(CROMWELL))).toBe(false);
  });
  it('can be started again straight after being cancelled', async () => {
    instead[files[0]!] = hangs;
    const first = startDownload(WANAKA);
    await vi.waitFor(() => expect(asked).toEqual([files[0]]));
    cancelDownload(WANAKA);
    instead = {};
    const second = startDownload(WANAKA);
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(await getCourse(WANAKA)).not.toBeNull();
  });
});

describe('removing', () => {
  it('frees the files and keeps scorecards, changes and the star', async () => {
    await downloadCourse(WANAKA);
    await downloadCourse(CROMWELL);
    await saveMyCourse(WANAKA, { favourite: true });
    await saveEdits(WANAKA, [{ field: 'number', target: 'osm:w1', value: 3 }]);
    await saveCard({ id: 'card', courseId: WANAKA, loopId: 'all', tee: 'White', colour: null, gender: 'men', holes: [], rating: null, slope: null, updatedAt: 1 });
    await removeDownload(WANAKA);
    expect(await getCourse(WANAKA)).toBeNull();
    expect((await db.packFiles.toArray()).every((f) => f.courseId === CROMWELL)).toBe(true);
    expect([await db.courseEdits.count(), await db.scorecards.count(), (await db.myCourses.get(WANAKA))!.favourite]).toEqual([1, 1, true]);
    expect(await loadTerrain(WANAKA)).toBeNull();
    await downloadCourse(WANAKA);
    expect((await getCourse(WANAKA))!.cards).toHaveLength(1);
  });
  it('while its photo is still coming leaves nothing behind', async () => {
    instead[files[2]!] = hangs;
    const going = startDownload(WANAKA);
    await vi.waitFor(() => expect(asked).toContain(files[2]));
    await removeDownload(WANAKA);
    expect(await going).toBe(false);
    await nothingSaved();
  });
});

/** What the app does in another tab reaches this one only through the database. */
describe('with the app open twice', () => {
  const inOtherTab = {
    remove: () => db.transaction('rw', db.downloads, db.packs, db.packFiles, async () => {
      await db.downloads.delete(WANAKA);
      await db.packs.delete(WANAKA);
      await db.packFiles.where('courseId').equals(WANAKA).delete();
    }),
  };
  const hold = (file: string): (() => void) => {
    let letGo = () => {};
    const gate = new Promise<void>((r) => (letGo = r));
    instead[file] = async () => {
      await gate;
      return send(bytes(file));
    };
    return letGo;
  };

  it('a course removed in one while the other updates it stays removed, and isn’t left without its heights and photo', async () => {
    await downloadCourse(WANAKA);
    about(WANAKA).version = 'new';
    const letGo = hold(files[0]!);
    const going = fails();
    await vi.waitFor(() => expect(asked.filter((f) => f === files[0])).toHaveLength(2));
    await inOtherTab.remove();
    letGo();
    expect(await going).toBe('gone');
    await nothingSaved();
  });
  it('cancelling in one keeps the course the other has finished downloading', async () => {
    for (const file of files) {
      await inOtherTab.remove();
      const letGo = hold(file);
      asked = [];
      const stop = new AbortController();
      const here = downloadCourse(WANAKA, { signal: stop.signal });
      await vi.waitFor(() => expect(asked).toContain(file));
      instead = {};
      expect(await downloadCourse(WANAKA)).toBeNull(); // the other tab
      stop.abort();
      letGo();
      await expect(here, file).rejects.toMatchObject({ name: 'AbortError' });
      expect(await db.downloads.get(WANAKA), file).toMatchObject({ photoVersion: 'p1' });
      expect(await db.packFiles.count(), file).toBe(2);
    }
  });
  it('heights being opened while the other updates them are all old or all new, never a mix', async () => {
    await downloadCourse(WANAKA);
    const { pack } = (await db.packs.get(WANAKA))!;
    const meta = pack.terrain!;
    const old = decodeTerrain(await gunzip(bytes(files[1]!)), meta);
    const higher = { ...meta, ground: { ...meta.ground, baseM: meta.ground.baseM + 100 } };
    const again = new Uint8Array(gzipSync(encodeTerrain(old.ground, old.canopy, meta.width, higher.ground.baseM, meta.ground.unitM, meta.canopy!.unitM)));
    const update = () => db.transaction('rw', db.packs, db.packFiles, async () => {
      await db.packs.put({ id: WANAKA, pack: { ...pack, terrain: higher } });
      await db.packFiles.put({ id: `${WANAKA}/terrain`, courseId: WANAKA, bytes: again });
    });
    const get = db.packs.get.bind(db.packs) as (id: string) => Promise<unknown>;
    let updating: Promise<void> | undefined;
    vi.spyOn(db.packs, 'get').mockImplementation(((id: string) => get(id).then((x) => {
      updating ??= Dexie.ignoreTransaction(update);
      return x;
    })) as never);
    const got = (await loadTerrain(WANAKA))!;
    vi.restoreAllMocks();
    await updating;
    const i = old.ground.findIndex((m) => !Number.isNaN(m));
    expect(got.ground[i]).toBeCloseTo(old.ground[i]!, 1);
  });
  it('a photo the other has fetched in the meantime isn’t forgotten', async () => {
    about(WANAKA).photo = null;
    await downloadCourse(WANAKA);
    about(WANAKA).version = 'new';
    const letGo = hold(files[0]!);
    const going = downloadCourse(WANAKA);
    await vi.waitFor(() => expect(asked.filter((f) => f === files[0])).toHaveLength(2));
    await db.packFiles.put({ id: `${WANAKA}/photo`, courseId: WANAKA, bytes: photo });
    await db.downloads.update(WANAKA, { photoVersion: 'p1', photoBytes: photo.length });
    letGo();
    expect(await going).toBeNull();
    expect(await db.downloads.get(WANAKA)).toMatchObject({ version: 'new', photoVersion: 'p1', photoBytes: photo.length });
  });
});

describe('memory', () => {
  it('keeps only the last course that was opened', async () => {
    await downloadCourse(WANAKA);
    await downloadCourse(CROMWELL);
    const first = await loadTerrain(WANAKA);
    expect(await loadTerrain(WANAKA)).toBe(first);
    await loadTerrain(CROMWELL);
    expect(await loadTerrain(WANAKA)).not.toBe(first);
  });
});
