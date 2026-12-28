/** Courses published next to the app: one JSON file, one terrain file and one photo each. */
import index from '../../data/courses/index.json';
import photos from '../../data/courses/photos.json';
import { CourseError, type CourseProvider, type CourseSummary, type PhotoSummary } from './provider.ts';
import type { CoursePack } from './types.ts';

const LIST: CourseSummary[] = (index as unknown as Omit<CourseSummary, 'photo'>[]).map((c) => ({
  ...c,
  photo: (photos as unknown as Record<string, PhotoSummary>)[c.id] ?? null,
}));

const NO_SIGNAL = 'No signal, so the download stopped. Try again when you have some.';
/** A connection that sends nothing for this long is as good as gone. */
const STALLED_MS = 25_000;
const TRIES = 3;

const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal!.reason as Error);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });

/**
 * One file, however patchy the signal. If the connection drops partway, it carries on from there
 * when the server allows that, and starts the file again when it doesn't.
 */
async function getFile(url: URL, onBytes: (sofar: number) => void, signal?: AbortSignal, gone = 'That course isn’t there to download at the moment. Update the app, then try again.'): Promise<Uint8Array> {
  let parts: Uint8Array[] = [];
  let size = 0;
  let tag: string | null = null;
  for (let attempt = 1; ; attempt++) {
    const before = size;
    const stop = new AbortController();
    const pass = () => stop.abort();
    signal?.addEventListener('abort', pass);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(pass, STALLED_MS);
    };
    try {
      signal?.throwIfAborted();
      alive();
      const headers: Record<string, string> = size && tag ? { range: `bytes=${size}-`, 'if-range': tag } : {};
      const res = await fetch(url, { signal: stop.signal, cache: 'no-cache', headers });
      if (res.status === 404 || res.status === 410) throw new CourseError('gone', gone);
      if (!res.ok || !res.body) throw new CourseError('busy', 'The download isn’t answering. Try again in a few minutes.');
      if (res.status !== 206 || !res.headers.get('content-range')?.startsWith(`bytes ${size}-`)) {
        parts = [];
        size = 0;
      }
      // A file zipped for the journey counts its bytes differently, so it can't be picked up halfway.
      tag = res.headers.has('content-encoding') ? null : res.headers.get('etag');
      if (tag?.startsWith('W/')) tag = null;
      const reader = res.body.getReader();
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        alive();
        parts.push(r.value);
        size += r.value.length;
        onBytes(size);
      }
      const out = new Uint8Array(size);
      let at = 0;
      for (const p of parts) {
        out.set(p, at);
        at += p.length;
      }
      return out;
    } catch (e) {
      signal?.throwIfAborted();
      if (e instanceof CourseError) throw e;
      // Getting somewhere earns another go. Otherwise there is no signal to speak of.
      if (size > before) attempt = 1;
      if (attempt >= TRIES || navigator.onLine === false) throw new CourseError('offline', NO_SIGNAL);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', pass);
    }
    await wait(1000 * attempt, signal);
  }
}

/** `base` is where the app's own files are, ending in a slash. */
export const shippedCourses = (base: string): CourseProvider => ({
  name: 'OpenStreetMap and LINZ',
  list: () => LIST,
  async fetch(id, { onProgress, signal, haveTerrain } = {}) {
    let total = LIST.find((x) => x.id === id)?.bytes ?? 0;
    const text = new TextDecoder().decode(await getFile(new URL(`courses/${id}.json`, base), (n) => onProgress?.(Math.min(n, total), total), signal));
    let pack: CoursePack;
    try {
      pack = JSON.parse(text) as CoursePack;
    } catch {
      // Club Wi-Fi that wants you to sign in answers everything with its own page.
      throw new CourseError('damaged', 'What came back wasn’t the course. If you’re on Wi-Fi, it may want you to sign in first.');
    }
    if (!pack.terrain) return { pack, terrain: null };
    if (haveTerrain && JSON.stringify(haveTerrain) === JSON.stringify(pack.terrain)) return { pack, terrain: null, sameTerrain: true };
    const first = text.length;
    total = Math.max(total, first + pack.terrain.bytes);
    const terrain = await getFile(new URL(`courses/${pack.terrain.file}`, base), (n) => onProgress?.(Math.min(first + n, total), total), signal);
    return { pack, terrain };
  },
  fetchPhoto(id, { onProgress, signal } = {}) {
    const total = LIST.find((x) => x.id === id)?.photo?.bytes ?? 0;
    return getFile(new URL(`photos/${id}.photo`, base), (n) => onProgress?.(Math.min(n, total), total), signal, 'It isn’t there to download at the moment.');
  },
});
