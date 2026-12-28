import { decodeTerrain } from '../course/terrain.ts';
import type { TerrainMeta } from '../course/types.ts';
import { gunzip } from '../course/unzip.ts';

self.onmessage = async (e: MessageEvent<{ bytes: Uint8Array; meta: TerrainMeta }>) => {
  try {
    const t = decodeTerrain(await gunzip(e.data.bytes), e.data.meta);
    // Handed over, not copied: together they can be 20 MB or more.
    self.postMessage({ terrain: t }, { transfer: [t.ground.buffer, ...(t.canopy ? [t.canopy.buffer] : [])] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
