import { decodeTerrain, type Terrain } from '../course/terrain.ts';
import type { TerrainMeta } from '../course/types.ts';
import { gunzip } from '../course/unzip.ts';

/**
 * Unpacks a course's heights off the main thread, so opening a big course doesn't freeze the
 * screen. The worker goes as soon as it has answered, and takes its memory with it.
 */
export async function unpackTerrain(bytes: Uint8Array, meta: TerrainMeta): Promise<Terrain> {
  if (typeof Worker === 'undefined') return decodeTerrain(await gunzip(bytes), meta);
  const w = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      w.onmessage = (e: MessageEvent<{ terrain?: Terrain; error?: string }>) =>
        e.data.terrain ? resolve(e.data.terrain) : reject(new Error(e.data.error));
      w.onerror = (e) => reject(new Error(e.message || 'The heights couldn’t be read.'));
      w.postMessage({ bytes, meta });
    });
  } finally {
    w.terminate();
  }
}
