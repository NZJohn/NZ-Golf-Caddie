/**
 * Aerial photo of one course in one file, so it downloads and stores as one thing.
 *
 * "GCP1", the length of the header (4 bytes, little end first), the header as JSON, then every
 * tile's WebP one after another in the header's order. Tiles are 512 px in the usual web map grid.
 * Close-up tiles may exist only around greens and tees: the map stretches the level above elsewhere.
 */
export interface PhotoMeta {
  minZoom: number;
  maxZoom: number;
  tileSize: 512;
  /** Every tile as [zoom, x, y, bytes]. */
  tiles: [z: number, x: number, y: number, bytes: number][];
  /** When the photo was taken, as LINZ gives it: "2025" or "2023-2024". */
  year: string;
  /** LINZ's name for the photo set. */
  sets: string[];
  /** Finest detail to be seen, in metres: a pixel of the sharpest tiles, or of the photo itself when that is coarser. */
  detailM: number;
  attribution: string;
}
export interface PhotoPack {
  meta: PhotoMeta;
  tile(z: number, x: number, y: number): Uint8Array | null;
}

const MAGIC = 'GCP1';

export function writePhoto(meta: Omit<PhotoMeta, 'tiles' | 'tileSize'>, tiles: { z: number; x: number; y: number; webp: Uint8Array }[]): Uint8Array {
  const full: PhotoMeta = { ...meta, tileSize: 512, tiles: tiles.map((t) => [t.z, t.x, t.y, t.webp.length]) };
  const header = new TextEncoder().encode(JSON.stringify(full));
  const out = new Uint8Array(8 + header.length + tiles.reduce((s, t) => s + t.webp.length, 0));
  out.set(new TextEncoder().encode(MAGIC));
  new DataView(out.buffer).setUint32(4, header.length, true);
  out.set(header, 8);
  let at = 8 + header.length;
  for (const t of tiles) {
    out.set(t.webp, at);
    at += t.webp.length;
  }
  return out;
}

export function readPhoto(bytes: Uint8Array): PhotoPack {
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== MAGIC) throw new Error('That isn’t a course photo file');
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLength))) as PhotoMeta;
  const where = new Map<string, [start: number, end: number]>();
  let at = 8 + headerLength;
  for (const [z, x, y, size] of meta.tiles) {
    where.set(`${z}/${x}/${y}`, [at, at + size]);
    at += size;
  }
  if (at !== bytes.length) throw new Error('That course photo file is incomplete');
  return {
    meta,
    tile(z, x, y) {
      const w = where.get(`${z}/${x}/${y}`);
      return w ? bytes.subarray(...w) : null;
    },
  };
}
