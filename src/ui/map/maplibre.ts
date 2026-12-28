/** The map library is big, so only the map screens load it. */
import { addProtocol, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { PhotoPack } from '../../course/photo.ts';

setWorkerUrl(workerUrl);

/** To the map this means "nothing here", so it stretches the level above and says nothing. */
const missing = () => Object.assign(new Error('No tile here'), { status: 404 });

/** Photos open on screen now, by the name used in their tile addresses. */
const photos = new Map<string, PhotoPack>();
addProtocol('photo', ({ url }) => {
  const [id = '', z, x, y] = url.replace('photo://', '').split('/');
  const tile = photos.get(id)?.tile(Number(z), Number(x), Number(y));
  if (!tile) return Promise.reject(missing());
  // A copy, because the map hands the bytes over to its worker.
  return Promise.resolve({ data: tile.slice().buffer });
});
export const showPhoto = (id: string, p: PhotoPack | null): void => {
  if (p) photos.set(id, p);
  else photos.delete(id);
};

/** Sharper photos straight from LINZ, with the player's own key, while there is signal. */
let sharper: { url: string; failed: number } | null = null;
export const setSharper = (url: string | null): void => {
  if (sharper?.url !== url) sharper = url ? { url, failed: 0 } : null;
};
addProtocol('sharper', async ({ url }, abort) => {
  const s = sharper;
  // A key that has run out or a dead connection fails every time, so stop asking after a few.
  if (!s || s.failed > 5 || !navigator.onLine) throw missing();
  const [z = '', x = '', y = ''] = url.replace('sharper://', '').split('/');
  try {
    const res = await fetch(s.url.replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: abort.signal, referrerPolicy: 'no-referrer', credentials: 'omit' });
    if (!res.ok) throw missing();
    s.failed = 0;
    return { data: await res.arrayBuffer() };
  } catch {
    if (!abort.signal.aborted) s.failed++;
    throw missing();
  }
});
export * from 'maplibre-gl';
