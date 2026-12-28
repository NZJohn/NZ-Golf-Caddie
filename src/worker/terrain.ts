import { decodeTerrain, type Terrain } from '../course/terrain.ts';
import type { TerrainMeta } from '../course/types.ts';
import { gunzip } from '../course/unzip.ts';

/** It takes a second or two on a slow phone. One that never answers would mean no club for the whole round. */
const GIVE_UP_MS = 15_000;

/**
 * Unpacks a course's heights off the main thread, so opening a big course doesn't freeze the
 * screen. The worker goes as soon as it has answered, and takes its memory with it. If it can't, it is done here after all.
 */
export async function unpackTerrain(bytes: Uint8Array, meta: TerrainMeta): Promise<Terrain> {
  const here = async () => decodeTerrain(await gunzip(bytes), meta);
  if (typeof Worker === 'undefined') return here();
  const w = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
  let late: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise((resolve, reject) => {
      w.onmessage = (e: MessageEvent<{ terrain?: Terrain; error?: string }>) =>
        e.data.terrain ? resolve(e.data.terrain) : reject(new Error(e.data.error));
      w.onerror = reject;
      late = setTimeout(reject, GIVE_UP_MS);
      w.postMessage({ bytes, meta });
    });
  } catch {
    return here();
  } finally {
    clearTimeout(late);
    w.terminate();
  }
}
