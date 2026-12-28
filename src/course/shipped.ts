/** Courses published next to the app: one JSON file, one terrain file and one photo each. */
import index from '../../data/courses/index.json';
import photos from '../../data/courses/photos.json';
import type { CourseFiles, CourseProvider, CourseSummary, FetchOptions, PhotoSummary } from './provider.ts';
import type { CoursePack } from './types.ts';

const LIST: CourseSummary[] = (index as unknown as Omit<CourseSummary, 'photo'>[]).map((c) => ({
  ...c,
  photo: (photos as unknown as Record<string, PhotoSummary>)[c.id] ?? null,
}));

/** `base` is where the app's own files are, ending in a slash. */
export const shippedCourses = (base: string): CourseProvider => ({
  name: 'OpenStreetMap and LINZ',
  list: () => LIST,
  async fetch(id, { onProgress, signal }: FetchOptions = {}): Promise<CourseFiles> {
    const c = LIST.find((x) => x.id === id);
    if (!c) throw new Error(`No course called ${id}`);
    const total = c.bytes + (c.photo?.bytes ?? 0);
    let done = 0;
    const get = async (path: string): Promise<Uint8Array> => {
      const res = await fetch(new URL(path, base), { signal: signal ?? null, cache: 'no-cache' });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${path}`);
      const parts: Uint8Array[] = [];
      let size = 0;
      const reader = res.body.getReader();
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        parts.push(r.value);
        size += r.value.length;
        done += r.value.length;
        onProgress?.(Math.min(done, total), total);
      }
      const out = new Uint8Array(size);
      let at = 0;
      for (const p of parts) {
        out.set(p, at);
        at += p.length;
      }
      return out;
    };
    const pack = JSON.parse(new TextDecoder().decode(await get(`courses/${id}.json`))) as CoursePack;
    return {
      pack,
      terrain: pack.terrain ? await get(`courses/${pack.terrain.file}`) : null,
      photo: c.photo ? await get(`photos/${id}.photo`) : null,
    };
  },
});
