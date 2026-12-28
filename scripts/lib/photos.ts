/**
 * Aerial photos from LINZ's public `nz-imagery` storage (CC BY 4.0, no key), cut into web map tiles for one course.
 *
 * The photos are cloud-optimised GeoTIFFs in EPSG:2193, made of 512 px WebP blocks with smaller copies inside. Only the blocks
 * under the course are read, from the smallest copy that is still sharp enough.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GeoTIFF, type GeoTIFFImage } from 'geotiff';
import sharp from 'sharp';
import { readPhoto } from '../../src/course/photo.ts';
import type { CoursePack } from '../../src/course/types.ts';
import { boxOf, distToPolygon, nearestOnLine, type Box, type LngLat, type Polygon, type XY } from '../../src/geo/geo.ts';
import { fromNZTM, toNZTM } from '../../src/geo/nztm.ts';
import { sleep, USER_AGENT } from './http.ts';
import { sheetAt } from './lidar.ts';
import { CACHE } from './paths.ts';
import { pool } from './pool.ts';

export const STORAGE = 'https://nz-imagery.s3.ap-southeast-2.amazonaws.com';
/** Whole course, and close up around greens and tees. */
export const [LOWEST, WHOLE, CLOSE] = [13, 17, 18] as const;
/** Photo kept around the edge of the course. */
export const MARGIN_M = 60;
export const TILE = 512;

// ---- Reading the storage -------------------------------------------------------------------------------------------

/** Never more than this many requests at once, whatever the callers do. */
const AT_ONCE = 8;
let running = 0;
const waiting: (() => void)[] = [];
export const traffic = { requests: 0, bytes: 0 };

/** Bytes of a file, or null when it isn't there. Set KEEP_PHOTO_DOWNLOADS to keep them in `data/cache`, for trying out settings. */
export async function ask(url: string, start?: number, length?: number): Promise<Uint8Array | null> {
  const kept = process.env.KEEP_PHOTO_DOWNLOADS && path.join(CACHE, 'photo-blocks', createHash('sha1').update(`${url} ${start} ${length}`).digest('hex'));
  if (kept) {
    const old = await readFile(kept).catch(() => null);
    if (old) return new Uint8Array(old);
  }
  while (running >= AT_ONCE) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const headers: Record<string, string> = { 'User-Agent': USER_AGENT };
        if (start !== undefined) headers.Range = `bytes=${start}-${start + length! - 1}`;
        const res = await fetch(url, { headers, signal: AbortSignal.timeout(120_000) });
        // This storage answers 403 for some files that don't exist.
        if (res.status === 404 || res.status === 403) return null;
        if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        traffic.requests++;
        traffic.bytes += bytes.length;
        if (kept) {
          await mkdir(path.dirname(kept), { recursive: true });
          await writeFile(kept, bytes);
        }
        return bytes;
      } catch (e) {
        if (attempt === 5) throw e;
        await sleep(1500 * attempt ** 2);
      }
    }
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** How many files a Topo50 sheet is cut into each way, by the map scale in the file's name. */
const SPLIT: Record<number, number> = { 10000: 5, 5000: 10, 2000: 25, 1000: 50, 500: 100 };
/** The file holding an EPSG:2193 point, with its top-left corner and size. */
export function photoFile(scale: number, [e, n]: XY): { name: string; e: number; n: number; width: number; height: number } | null {
  const sheet = sheetAt(e, n);
  const split = SPLIT[scale];
  if (!split) throw new Error(`Unknown photo scale 1:${scale}`);
  if (!sheet) return null;
  const [width, height] = [24000 / split, 36000 / split];
  const [col, row] = [Math.floor((e - sheet.e) / width), Math.floor((sheet.n - n) / height)];
  const two = (v: number) => String(v + 1).padStart(split >= 100 ? 3 : 2, '0');
  return { name: `${sheet.name}_${scale}_${two(row)}${two(col)}`, e: sheet.e + col * width, n: sheet.n - row * height, width, height };
}

interface PhotoFile {
  url: string;
  /** Top-left pixel in the set's own grid of pixels, and size, at the level used. */
  px: number;
  py: number;
  width: number;
  height: number;
  across: number;
  offsets: ArrayLike<number | bigint>;
  sizes: ArrayLike<number | bigint>;
}
const HEAD = 128 * 1024;
/** Corner that every set's pixels are counted from. All file corners sit on whole pixels from here. */
const [E0, N0] = [1084000, 6234000];

/** One set of photos at one level of detail, read as if it were a single huge picture. */
export class PhotoSource {
  readonly id: string;
  private readonly scale: number;
  private readonly wanted: number;
  /** Size of one pixel at the level being read, in metres. Known once the first file has been opened. */
  res = 0;
  private readonly files = new Map<string, Promise<PhotoFile | null>>();
  private readonly raw = new Map<string, Promise<Uint8Array | null>>();
  private readonly pixels = new Map<string, Promise<Uint8Array | null>>();

  /** `wanted` is the pixel size needed. The coarsest level at least that sharp is used. */
  constructor(id: string, scale: number, wanted: number) {
    this.id = id;
    this.scale = scale;
    this.wanted = wanted;
  }

  private openAt(e: number, n: number): Promise<PhotoFile | null> {
    const f = photoFile(this.scale, [e, n]);
    if (!f) return Promise.resolve(null);
    let p = this.files.get(f.name);
    if (!p) this.files.set(f.name, (p = this.open(f)));
    return p;
  }
  private async open(f: NonNullable<ReturnType<typeof photoFile>>): Promise<PhotoFile | null> {
    const url = `${STORAGE}/${this.id}/rgb/2193/${f.name}.tiff`;
    const head = await ask(url, 0, HEAD);
    if (!head) return null;
    const source = {
      fetch: (slices: { offset: number; length: number }[]) =>
        Promise.all(slices.map(async ({ offset, length }) => {
          const b = offset + length <= head.length ? head.subarray(offset, offset + length) : (await ask(url, offset, length))!;
          return b.slice().buffer;
        })),
    };
    const tiff = await GeoTIFF.fromSource(source as never);
    const base = await tiff.getImage(0);
    const [e, n] = base.getOrigin() as [number, number];
    const full = base.getResolution()[0]!;
    if (Math.abs(e - f.e) > 0.01 || Math.abs(n - f.n) > 0.01) throw new Error(`${url} starts at ${e},${n}, expected ${f.e},${f.n}`);
    let image: GeoTIFFImage = base;
    let res = full;
    for (let i = 1; i < (await tiff.getImageCount()); i++) {
      const im = await tiff.getImage(i);
      const r = f.width / im.getWidth();
      if (r > this.wanted) break;
      [image, res] = [im, r];
    }
    if (image.getTileWidth() !== TILE || image.getTileHeight() !== TILE) throw new Error(`${url} isn’t made of ${TILE} px blocks`);
    if (this.res && Math.abs(res - this.res) > 1e-6) throw new Error(`${url} has ${res} m pixels, others in the set have ${this.res}`);
    this.res = res;
    const [px, py] = [(f.e - E0) / res, (N0 - f.n) / res];
    if (Math.abs(px - Math.round(px)) > 0.01 || Math.abs(py - Math.round(py)) > 0.01) throw new Error(`${url} isn’t on whole pixels`);
    const tags = image.fileDirectory;
    return {
      url,
      px: Math.round(px),
      py: Math.round(py),
      width: image.getWidth(),
      height: image.getHeight(),
      across: Math.ceil(image.getWidth() / TILE),
      offsets: (await tags.loadValue('TileOffsets')) as ArrayLike<number | bigint>,
      sizes: (await tags.loadValue('TileByteCounts')) as ArrayLike<number | bigint>,
    };
  }

  /** Files touching a box in EPSG:2193. */
  private async filesIn(b: Box): Promise<PhotoFile[]> {
    const split = SPLIT[this.scale]!;
    const [w, h] = [24000 / split, 36000 / split];
    const all: Promise<PhotoFile | null>[] = [];
    for (let e = Math.floor((b.minX - E0) / w); e <= Math.floor((b.maxX - E0) / w); e++)
      for (let n = Math.floor((N0 - b.maxY) / h); n <= Math.floor((N0 - b.minY) / h); n++) all.push(this.openAt(E0 + (e + 0.5) * w, N0 - (n + 0.5) * h));
    return (await Promise.all(all)).filter((f) => f !== null);
  }

  /** Fetches everything under these boxes. Blocks that sit side by side in the file come in one request. */
  async fetch(boxes: Box[]): Promise<void> {
    const need = new Map<PhotoFile, Set<number>>();
    for (const b of boxes)
      for (const f of await this.filesIn(b)) {
        const set = need.get(f) ?? need.set(f, new Set()).get(f)!;
        for (const i of blocksIn(f, this.window(b))) if (!this.raw.has(`${f.url} ${i}`)) set.add(i);
      }
    for (const [f, set] of need) {
      const list = [...set].map((i) => ({ i, at: Number(f.offsets[i]), size: Number(f.sizes[i]) })).sort((a, b) => a.at - b.at);
      let run: typeof list = [];
      const flush = () => {
        if (!run.length) return;
        const [mine, start] = [run, run[0]!.at];
        const got = ask(f.url, start, run.at(-1)!.at + run.at(-1)!.size - start);
        for (const b of mine) this.raw.set(`${f.url} ${b.i}`, got.then((x) => x!.subarray(b.at - start, b.at - start + b.size)));
        run = [];
      };
      for (const b of list) {
        if (!b.size) {
          this.raw.set(`${f.url} ${b.i}`, Promise.resolve(null));
          continue;
        }
        const last = run.at(-1);
        if (last && (b.at - (last.at + last.size) > 16384 || b.at + b.size - run[0]!.at > 8e6)) flush();
        run.push(b);
      }
      flush();
    }
    await Promise.all(this.raw.values());
  }

  /** A box in EPSG:2193 as whole pixels of this set, with room for the resampling. */
  private window(b: Box): [x0: number, y0: number, x1: number, y1: number] {
    const r = this.res;
    return [Math.floor((b.minX - E0) / r) - 3, Math.floor((N0 - b.maxY) / r) - 3, Math.ceil((b.maxX - E0) / r) + 3, Math.ceil((N0 - b.minY) / r) + 3];
  }

  private block(f: PhotoFile, i: number): Promise<Uint8Array | null> {
    const key = `${f.url} ${i}`;
    let p = this.pixels.get(key);
    if (p) this.pixels.delete(key);
    else p = (this.raw.get(key) ?? Promise.resolve(null)).then((webp) => (webp ? sharp(webp).ensureAlpha().raw().toBuffer() : null));
    this.pixels.set(key, p);
    // About 1 MB each.
    if (this.pixels.size > 160) this.pixels.delete(this.pixels.keys().next().value!);
    return p;
  }

  /** RGBA picture of a box. Nothing there is fully transparent. */
  async read(b: Box): Promise<Picture | null> {
    const files = await this.filesIn(b);
    if (!files.length) return null;
    const [x0, y0, x1, y1] = this.window(b);
    const out: Picture = { e: E0 + x0 * this.res, n: N0 - y0 * this.res, res: this.res, width: x1 - x0, height: y1 - y0, data: new Uint8Array((x1 - x0) * (y1 - y0) * 4) };
    for (const f of files)
      for (const i of blocksIn(f, [x0, y0, x1, y1])) {
        const px = await this.block(f, i);
        if (!px) continue;
        const [bx, by] = [f.px + (i % f.across) * TILE, f.py + Math.floor(i / f.across) * TILE];
        const [left, right] = [Math.max(x0, bx), Math.min(x1, bx + TILE, f.px + f.width)];
        for (let y = Math.max(y0, by); y < Math.min(y1, by + TILE, f.py + f.height); y++)
          out.data.set(px.subarray(((y - by) * TILE + left - bx) * 4, ((y - by) * TILE + right - bx) * 4), ((y - y0) * out.width + left - x0) * 4);
      }
    return out;
  }
}

function blocksIn(f: PhotoFile, [x0, y0, x1, y1]: [number, number, number, number]): number[] {
  const out: number[] = [];
  for (let y = Math.max(0, Math.floor((y0 - f.py) / TILE)); y <= Math.min(Math.ceil(f.height / TILE) - 1, Math.floor((y1 - 1 - f.py) / TILE)); y++)
    for (let x = Math.max(0, Math.floor((x0 - f.px) / TILE)); x <= Math.min(f.across - 1, Math.floor((x1 - 1 - f.px) / TILE)); x++) out.push(y * f.across + x);
  return out;
}

export interface Picture {
  /** Top-left corner in EPSG:2193. */
  e: number;
  n: number;
  res: number;
  width: number;
  height: number;
  /** Red, green, blue, and 0 where there is no photo. */
  data: Uint8Array;
}

// ---- Web map tiles --------------------------------------------------------------------------------------------------

/** Position in a zoom's grid of 512 px tiles. Whole numbers are tile corners. */
export function toTile([lng, lat]: LngLat, z: number): XY {
  const n = 2 ** z;
  return [((lng + 180) / 360) * n, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n];
}
export function fromTile([x, y]: XY, z: number): LngLat {
  const n = 2 ** z;
  return [(x / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI];
}
/** Ground size of one pixel of a 512 px tile. */
export const pixelM = (z: number, lat: number): number => (2 * Math.PI * 6378137 * Math.cos((lat * Math.PI) / 180)) / 2 ** z / TILE;

/** Corners in EPSG:2193, clockwise from the north west. */
const corners = (z: number, x: number, y: number): XY[] => ([[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]] as XY[]).map((c) => toNZTM(fromTile(c, z)));

export interface PhotoArea {
  /** A point every 25 m across everything the photo should cover. */
  points: XY[];
  /** Tiles for the whole course. */
  whole: [x: number, y: number][];
  /** Tiles around greens and tees. */
  close: [x: number, y: number][];
}

/** Kept in close-up around a green or tee, and around a bunker. */
const CLOSE_M = 35;
const CLOSE_BUNKER_M = 10;

/** What to photograph: the course and a margin, with close-ups where people tap precisely. */
export function photoArea(p: CoursePack): PhotoArea {
  const outline = p.boundary.map((poly) => poly.map((r) => r.map(toNZTM)));
  const lines = p.holes.map((h) => h.line.map(toNZTM));
  const inCourse = (q: XY) => outline.some((o) => distToPolygon(q, o) <= MARGIN_M) || lines.some((l) => nearestOnLine(q, l).distance <= MARGIN_M);

  /** Rings of points around everything people tap precisely. A dot is a ring of one. */
  const shapes: { ring: XY[]; margin: number }[] = [];
  for (const f of p.features) {
    if (f.kind !== 'green' && f.kind !== 'tee' && f.kind !== 'bunker') continue;
    const g = f.geometry;
    const points = g.type === 'Polygon' ? g.coordinates[0]! : g.type === 'Point' ? [g.coordinates] : g.coordinates;
    shapes.push({ ring: points.map(toNZTM), margin: f.kind === 'bunker' ? CLOSE_BUNKER_M : CLOSE_M });
  }
  for (const h of p.holes) for (const q of [h.line[0]!, h.green.centre]) shapes.push({ ring: [toNZTM(q)], margin: CLOSE_M });

  const everything = [...outline.flatMap((o) => o[0]!), ...lines.flat(), ...shapes.flatMap((s) => s.ring)];
  const box = boxOf(everything);
  const points: XY[] = [];
  for (let e = box.minX - MARGIN_M; e <= box.maxX + MARGIN_M; e += 25) for (let n = box.minY - MARGIN_M; n <= box.maxY + MARGIN_M; n += 25) if (inCourse([e, n])) points.push([e, n]);

  /** Tiles touching any of these points. */
  const touched = (list: XY[], z: number) => {
    const seen = new Map<string, [number, number]>();
    for (const q of list) {
      const [x, y] = toTile(fromNZTM(q), z).map(Math.floor) as XY;
      seen.set(`${x}/${y}`, [x, y]);
    }
    return [...seen.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  };
  const ring = (q: XY, m: number): XY[] => Array.from({ length: 16 }, (_, i) => [q[0] + m * Math.cos((i * Math.PI) / 8), q[1] + m * Math.sin((i * Math.PI) / 8)]);
  const nearShapes = shapes.flatMap(({ ring: r, margin }) =>
    r.flatMap((a, i) => {
      const b = r[(i + 1) % r.length]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10));
      return Array.from({ length: steps }, (_, k): XY => [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]).flatMap((q) => [q, ...ring(q, margin)]);
    }),
  );
  // With few holes mapped, the player has greens and tees to find and draw, so all of it is in close-up.
  const close = p.holes.length < 9 ? touched(points.flatMap((q) => [q, ...ring(q, 15)]), CLOSE) : touched(nearShapes, CLOSE);
  const whole = touched([...points, ...close.map(([x, y]) => toNZTM(fromTile([x + 0.5, y + 0.5], CLOSE)))], WHOLE);
  return { points, whole, close };
}

/** Exact positions are worked out this often, and filled in between. The error is under a millimetre. */
const STEP = 128;

/**
 * Draws a square of web map pixels from a photo in EPSG:2193. `x` and `y` are tile numbers at zoom `z`, `size` is pixels across.
 * Pixels already filled are left alone, so a second set only fills gaps. Returns how many it filled. `mark` is what filled pixels
 * get in place of 0 for see-through.
 */
export function draw(out: Uint8Array, size: number, z: number, x: number, y: number, photo: Picture, mark = 255): number {
  const nodes = size / STEP + 1;
  const [gridE, gridN] = [new Float64Array(nodes * nodes), new Float64Array(nodes * nodes)];
  for (let j = 0; j < nodes; j++)
    for (let i = 0; i < nodes; i++) {
      // The middle of pixel (i*STEP, j*STEP).
      const [e, n] = toNZTM(fromTile([x + (i * STEP + 0.5) / size, y + (j * STEP + 0.5) / size], z));
      gridE[j * nodes + i] = (e - photo.e) / photo.res - 0.5;
      gridN[j * nodes + i] = (photo.n - n) / photo.res - 0.5;
    }
  const { data, width, height } = photo;
  const [wx, wy] = [new Float64Array(4), new Float64Array(4)];
  let filled = 0;
  for (let j = 0; j < size; j++) {
    const gj = Math.floor(j / STEP) * nodes;
    const fj = (j % STEP) / STEP;
    for (let i = 0; i < size; i++) {
      const at = (j * size + i) * 4;
      if (out[at + 3]) continue;
      const g = gj + Math.floor(i / STEP);
      const fi = (i % STEP) / STEP;
      const [a, b1, c, d] = [(1 - fi) * (1 - fj), fi * (1 - fj), (1 - fi) * fj, fi * fj];
      const u = gridE[g]! * a + gridE[g + 1]! * b1 + gridE[g + nodes]! * c + gridE[g + nodes + 1]! * d;
      const v = gridN[g]! * a + gridN[g + 1]! * b1 + gridN[g + nodes]! * c + gridN[g + nodes + 1]! * d;
      const [u0, v0] = [Math.floor(u), Math.floor(v)];
      if (u0 < 1 || v0 < 1 || u0 + 2 >= width || v0 + 2 >= height) continue;
      cubic(wx, u - u0);
      cubic(wy, v - v0);
      let r = 0;
      let gr = 0;
      let b = 0;
      let whole = true;
      for (let q = 0; q < 4 && whole; q++)
        for (let p = 0; p < 4; p++) {
          const s = ((v0 - 1 + q) * width + u0 - 1 + p) * 4;
          if (data[s + 3]! < 255) {
            whole = false;
            break;
          }
          const w = wx[p]! * wy[q]!;
          r += w * data[s]!;
          gr += w * data[s + 1]!;
          b += w * data[s + 2]!;
        }
      // Right at the edge of the photo there aren't enough neighbours, so stop there. It is under half a metre.
      if (!whole) continue;
      out[at] = clamp(r);
      out[at + 1] = clamp(gr);
      out[at + 2] = clamp(b);
      out[at + 3] = mark;
      filled++;
    }
  }
  return filled;
}
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
/** Catmull-Rom weights: sharper than straight averaging and exact on whole pixels. */
function cubic(w: Float64Array, t: number): void {
  w[0] = t * (-0.5 + t * (1 - 0.5 * t));
  w[1] = 1 + t * t * (-2.5 + 1.5 * t);
  w[2] = t * (0.5 + t * (2 - 1.5 * t));
  w[3] = t * t * (-0.5 + 0.5 * t);
}

/** Pixels drawn from the set being worked on, until its brightness is evened out. */
const FRESH = 1;

/**
 * Brightness of one set, evened out. Some sets are very dark and some are hazy, and neither can be read in sunlight. Black, white
 * and the middle are measured on the course itself and moved to the same places for every set. Red, green and blue all move alike,
 * so colours stay honest. Given how many pixels have each brightness, returns the new value for each old one.
 */
export function evenOut(counts: ArrayLike<number>): Uint8Array {
  let total = 0;
  for (let i = 0; i < 256; i++) total += counts[i]!;
  // Too little of the course to judge by.
  if (total < 1000) return Uint8Array.from({ length: 256 }, (_, v) => v);
  const at = (share: number) => {
    let sum = 0;
    for (let i = 0; i < 256; i++) if ((sum += counts[i]!) >= share * total) return i;
    return 255;
  };
  const black = Math.min(at(0.005), 60);
  // Never stretched so far that a plain field turns into noise.
  const white = Math.min(255, Math.max(at(0.995) + 6, black + 150));
  const middle = Math.min(0.95, Math.max(0.05, (at(0.5) - black) / (white - black)));
  const bend = Math.min(1.15, Math.max(0.6, Math.log(0.42) / Math.log(middle)));
  return Uint8Array.from({ length: 256 }, (_, v) => Math.round(255 * Math.min(1, Math.max(0, (v - black) / (white - black))) ** bend));
}

/** Half the size: each pixel is the average of four. Pixels with no photo don't count. */
export function half(px: Uint8Array, size: number): Uint8Array {
  const n = size / 2;
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = (y * 2 * size + x * 2) * 4;
      let [r, g, b, count] = [0, 0, 0, 0];
      for (const s of [a, a + 4, a + size * 4, a + size * 4 + 4]) {
        if (!px[s + 3]) continue;
        r += px[s]!;
        g += px[s + 1]!;
        b += px[s + 2]!;
        count++;
      }
      // Half or more, so an edge doesn't creep outwards at each zoom.
      if (count < 2) continue;
      const o = (y * n + x) * 4;
      out[o] = Math.round(r / count);
      out[o + 1] = Math.round(g / count);
      out[o + 2] = Math.round(b / count);
      out[o + 3] = 255;
    }
  return out;
}

// ---- One course ------------------------------------------------------------------------------------------------------

export interface Look {
  /** WebP quality for close-up tiles and for the rest, 0 to 100. */
  close: number;
  whole: number;
}
/** Chosen by looking: greens, bunkers and tees stay clear, and an average course is about 2 MB. */
export const LOOK: Look = { close: 35, whole: 42 };

export interface Tile {
  z: number;
  x: number;
  y: number;
  webp: Uint8Array;
}
export interface Drawn {
  tiles: Tile[];
  /** How much of the picture came from each set, 0 to 1. Unused sets are left out. */
  used: { id: string; share: number }[];
  /** Part of the course and its margin with no photo at all, 0 to 1. */
  missing: number;
}

export async function drawCourse(p: CoursePack, sets: { id: string; scale: number }[], look: Look = LOOK): Promise<Drawn> {
  const area = photoArea(p);
  const lat = p.centre[1];
  const boxes = area.whole.map(([x, y]) => boxOf(corners(WHOLE, x, y)));
  const chunks = area.whole.map(() => new Uint8Array((TILE * 2) ** 2 * 4));
  const at = new Map(area.whole.map(([x, y], i) => [`${x}/${y}`, i]));
  /** Each point of the course as a pixel of one of the squares above. */
  const onCourse = area.points.map((q) => {
    const [tx, ty] = toTile(fromNZTM(q), WHOLE);
    return { chunk: at.get(`${Math.floor(tx)}/${Math.floor(ty)}`)!, x: Math.floor((tx % 1) * TILE * 2), y: Math.floor((ty % 1) * TILE * 2) };
  });
  const used: Drawn['used'] = [];
  let gaps = area.whole.map((_, i) => i);
  for (const s of sets) {
    if (!gaps.length) break;
    // A hair over, so a set with 0.2 m pixels isn't read at 0.1 m in the far south, where a pixel is 0.206 m.
    const source = new PhotoSource(s.id, s.scale, pixelM(CLOSE, lat) * 1.04);
    await source.fetch(gaps.map((i) => boxes[i]!));
    let filled = 0;
    const left: number[] = [];
    for (const i of gaps) {
      const photo = await source.read(boxes[i]!);
      const [x, y] = area.whole[i]!;
      if (photo) filled += draw(chunks[i]!, TILE * 2, WHOLE, x, y, photo, FRESH);
      const px = chunks[i]!;
      for (let k = 3; k < px.length; k += 4)
        if (!px[k]) {
          left.push(i);
          break;
        }
    }
    const counts = new Uint32Array(256);
    for (const at of onCourse) {
      const px = chunks[at.chunk]!;
      // A patch of pixels 64 across at each point, every fourth one.
      for (let y = Math.max(0, at.y - 32); y < Math.min(TILE * 2, at.y + 32); y += 4)
        for (let x = Math.max(0, at.x - 32); x < Math.min(TILE * 2, at.x + 32); x += 4) {
          const k = (y * TILE * 2 + x) * 4;
          if (px[k + 3] === FRESH) counts[Math.round(0.3 * px[k]! + 0.59 * px[k + 1]! + 0.11 * px[k + 2]!)]!++;
        }
    }
    const light = evenOut(counts);
    for (const i of gaps) {
      const px = chunks[i]!;
      for (let k = 0; k < px.length; k += 4) {
        if (px[k + 3] !== FRESH) continue;
        px[k] = light[px[k]!]!;
        px[k + 1] = light[px[k + 1]!]!;
        px[k + 2] = light[px[k + 2]!]!;
        px[k + 3] = 255;
      }
    }
    gaps = left;
    if (filled) used.push({ id: s.id, share: filled / (area.whole.length * (TILE * 2) ** 2) });
  }

  const missing = onCourse.filter((q) => !chunks[q.chunk]![(q.y * TILE * 2 + q.x) * 4 + 3]).length;

  const tiles: Tile[] = [];
  const jobs: { z: number; x: number; y: number; px: Uint8Array; quality: number }[] = [];
  const encode = async ({ z, x, y, px, quality }: (typeof jobs)[number]) => {
    let some = false;
    let every = true;
    for (let i = 3; i < px.length; i += 4) if (px[i]) some = true;
      else every = false;
    if (!some) return;
    let img = sharp(px, { raw: { width: TILE, height: TILE, channels: 4 } });
    if (every) img = img.removeAlpha();
    tiles.push({ z, x, y, webp: await img.webp({ quality, effort: 4 }).toBuffer() });
  };
  for (const [x, y] of area.close) {
    const chunk = chunks[at.get(`${x >> 1}/${y >> 1}`)!]!;
    const px = new Uint8Array(TILE * TILE * 4);
    const [dx, dy] = [(x & 1) * TILE, (y & 1) * TILE];
    for (let j = 0; j < TILE; j++) px.set(chunk.subarray(((dy + j) * TILE * 2 + dx) * 4, ((dy + j) * TILE * 2 + dx + TILE) * 4), j * TILE * 4);
    jobs.push({ z: CLOSE, x, y, px, quality: look.close });
  }
  let level = new Map(area.whole.map(([x, y], i) => [`${x}/${y}`, half(chunks[i]!, TILE * 2)]));
  chunks.length = 0;
  for (let z: number = WHOLE; ; z--) {
    for (const [k, px] of level) {
      const [x, y] = k.split('/').map(Number) as [number, number];
      jobs.push({ z, x, y, px, quality: look.whole });
    }
    if (z === LOWEST) break;
    // Four tiles, each half the size, make the one above.
    const up = new Map<string, Uint8Array>();
    for (const [k, px] of level) {
      const [x, y] = k.split('/').map(Number) as [number, number];
      const key = `${x >> 1}/${y >> 1}`;
      const into = up.get(key) ?? up.set(key, new Uint8Array(TILE * TILE * 4)).get(key)!;
      const small = half(px, TILE);
      const n = TILE / 2;
      for (let j = 0; j < n; j++) into.set(small.subarray(j * n * 4, (j + 1) * n * 4), (((y & 1) * n + j) * TILE + (x & 1) * n) * 4);
    }
    level = up;
  }
  await pool(jobs, 4, encode);
  tiles.sort((a, b) => a.z - b.z || a.y - b.y || a.x - b.x);
  return { tiles, used, missing: missing / area.points.length };
}

/** Everything wrong with a finished photo file, by unpacking all of it. */
export async function photoProblems(p: CoursePack, bytes: Uint8Array): Promise<{ tiles: number; problems: string[] }> {
  let photo;
  try {
    photo = readPhoto(bytes);
  } catch (e) {
    return { tiles: 0, problems: [(e as Error).message] };
  }
  const problems: string[] = [];
  const { meta } = photo;
  if (!/\d{4}/.test(meta.year) || !meta.sets.length || !/CC BY 4\.0/.test(meta.attribution)) problems.push('the photo doesn’t say when it was taken or whose it is');
  const names = new Set(meta.tiles.map(([z, x, y]) => `${z}/${x}/${y}`));
  if (names.size !== meta.tiles.length) problems.push('two tiles are in the same place');
  /** Where each whole-course tile has photo, for looking up greens and tees. */
  const seen = new Map<string, Uint8Array>();
  await pool(meta.tiles, 4, async ([z, x, y]) => {
    const name = `${z}/${x}/${y}`;
    try {
      const webp = photo.tile(z, x, y)!;
      const { data, info } = await sharp(webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      if (info.width !== TILE || info.height !== TILE || (await sharp(webp).metadata()).format !== 'webp') problems.push(`tile ${name} isn’t a ${TILE} px WebP`);
      let [n, sum, squares] = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue;
        const v = data[i]! + data[i + 1]! + data[i + 2]!;
        n++;
        sum += v;
        squares += v * v;
      }
      if (!n) problems.push(`tile ${name} is empty`);
      // A calm lake is smooth but never perfectly flat, and it isn't black or white.
      else if (squares / n - (sum / n) ** 2 < 0.5 || sum / n < 12 || sum / n > 753) problems.push(`tile ${name} is blank`);
      if (z === WHOLE) seen.set(name, data);
    } catch (e) {
      problems.push(`tile ${name} can’t be opened: ${(e as Error).message}`);
    }
  });
  const need: [string, LngLat][] = p.holes.flatMap((h) => [[`hole ${h.number ?? '?'} tee`, h.line[0]!], [`hole ${h.number ?? '?'} green`, h.green.centre]] as [string, LngLat][]);
  for (const f of p.features) if ((f.kind === 'green' || f.kind === 'tee') && f.geometry.type === 'Polygon') for (const q of f.geometry.coordinates[0]!) need.push([`${f.kind} ${f.id}`, q]);
  const uncovered = new Set<string>();
  for (const [what, at] of need) {
    const [tx, ty] = toTile(at, WHOLE);
    const px = seen.get(`${WHOLE}/${Math.floor(tx)}/${Math.floor(ty)}`);
    if (!px?.[(Math.floor((ty % 1) * TILE) * TILE + Math.floor((tx % 1) * TILE)) * 4 + 3]) uncovered.add(what);
  }
  if (uncovered.size) problems.push(`no photo at ${[...uncovered].join(', ')}`);
  return { tiles: meta.tiles.length, problems };
}
