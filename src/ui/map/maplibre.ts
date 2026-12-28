/** The map library is big, so only the map screens load it. */
import { addProtocol, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { PhotoPack } from '../../course/photo.ts';

setWorkerUrl(workerUrl);

/** Photos open on screen now, by the name used in their tile addresses. */
const photos = new Map<string, PhotoPack>();
addProtocol('photo', ({ url }) => {
  const [id = '', z, x, y] = url.replace('photo://', '').split('/');
  const tile = photos.get(id)?.tile(Number(z), Number(x), Number(y));
  if (!tile) return Promise.reject(Object.assign(new Error('No tile here'), { status: 404 }));
  // A copy, because the map hands the bytes over to its worker.
  return Promise.resolve({ data: tile.slice().buffer });
});
export const showPhoto = (id: string, p: PhotoPack | null): void => {
  if (p) photos.set(id, p);
  else photos.delete(id);
};
export * from 'maplibre-gl';
