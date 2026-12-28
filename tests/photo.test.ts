import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readPhoto, writePhoto } from '../src/course/photo.ts';
import type { CoursePack } from '../src/course/types.ts';
import { distanceM, type LngLat } from '../src/geo/geo.ts';
import { fromNZTM, toNZTM } from '../src/geo/nztm.ts';
import { photoVersion } from '../scripts/lib/photo-files.ts';
import { draw, evenOut, fromTile, half, photoArea, photoFile, photoProblems, pixelM, toTile, type Picture } from '../scripts/lib/photos.ts';

const WANAKA: LngLat = [169.127, -44.702];

describe('photo file', () => {
  const tiles = [
    { z: 17, x: 1, y: 2, webp: new Uint8Array([1, 2, 3]) },
    { z: 18, x: 3, y: 4, webp: new Uint8Array([9]) },
  ];
  const file = writePhoto({ minZoom: 17, maxZoom: 18, year: '2025', sets: ['Wānaka'], detailM: 0.21, attribution: 'LINZ' }, tiles);

  it('gives back the tiles that went in, and nothing for the rest', () => {
    const p = readPhoto(file);
    expect([...p.tile(17, 1, 2)!]).toEqual([1, 2, 3]);
    expect([...p.tile(18, 3, 4)!]).toEqual([9]);
    expect(p.tile(18, 4, 3)).toBeNull();
    expect(p.meta).toMatchObject({ sets: ['Wānaka'], year: '2025', tileSize: 512 });
  });
  it('reads from the middle of a bigger buffer', () => {
    const big = new Uint8Array(file.length + 7);
    big.set(file, 7);
    expect([...readPhoto(big.subarray(7)).tile(18, 3, 4)!]).toEqual([9]);
  });
  it('refuses something else, half a file, or a file with extra on the end', () => {
    expect(() => readPhoto(new TextEncoder().encode('<!doctype html>'))).toThrow(/isn’t a course photo/);
    expect(() => readPhoto(file.subarray(0, file.length - 1))).toThrow(/incomplete/);
    expect(() => readPhoto(new Uint8Array([...file, 0]))).toThrow(/incomplete/);
    expect(() => readPhoto(new Uint8Array(0))).toThrow();
  });
});

describe('finding the photo files', () => {
  // Corners as written inside real files in the storage, read on 28 December 2026.
  it.each([
    ['CB11_5000_0906', 5000, 1264000, 5017200],
    ['BX24_500_023018', 500, 1568080, 5182080],
    ['BU18_5000_0309', 5000, 1439200, 5290800],
    ['CA18_500_096095', 500, 1442560, 5047800],
  ])('%s', (name, scale, e, n) => {
    const f = photoFile(scale, [e + 1, n - 1])!;
    expect(f).toMatchObject({ name, e, n });
    expect(photoFile(scale, [e + f.width - 1, n - f.height + 1])!.name).toBe(name);
    expect(photoFile(scale, [e - 1, n - 1])?.name).not.toBe(name);
    expect(photoFile(scale, [e + 1, n + 1])?.name).not.toBe(name);
  });
  it('has nothing off the edge of the map', () => expect(photoFile(500, [0, 0])).toBeNull());
});

describe('web map tiles', () => {
  it('agrees with a known tile and goes there and back', () => {
    // The usual web map formula puts (0, 0) at the middle and 85.05°N at the top.
    expect(toTile([0, 0], 1)).toEqual([1, 1]);
    expect(toTile([-180, 85.0511287798066], 4)[1]).toBeCloseTo(0, 9);
    const back = fromTile(toTile(WANAKA, 18), 18);
    expect(distanceM(back, WANAKA)).toBeLessThan(1e-6);
  });
  it('knows how big a pixel is', () => {
    const [x, y] = toTile(WANAKA, 18);
    const across = distanceM(fromTile([x, y], 18), fromTile([x + 1 / 512, y], 18));
    expect(pixelM(18, WANAKA[1])).toBeCloseTo(across, 3);
  });
});

/** A made-up photo whose red and green say where each pixel is, in EPSG:2193. */
function ramp(res: number, size: number, blank: (i: number, j: number) => boolean = () => false): Picture {
  const [e, n] = toNZTM(WANAKA).map(Math.round) as [number, number];
  const p: Picture = { e: e - (size * res) / 2, n: n + (size * res) / 2, res, width: size, height: size, data: new Uint8Array(size * size * 4) };
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      if (blank(i, j)) continue;
      p.data.set([Math.round((i / size) * 255), Math.round((j / size) * 255), 77, 255], (j * size + i) * 4);
    }
  return p;
}
const SIZE = 1024;

describe('drawing a photo into web map pixels', () => {
  // 300 m across, over a 215 m tile, so a step of one in 255 is 1.2 m and the average of many pixels is far finer.
  const photo = ramp(0.2, 1500);
  const [x, y] = toTile(WANAKA, 17).map(Math.floor) as [number, number];

  it('puts everything where it belongs, to a few centimetres', () => {
    const out = new Uint8Array(SIZE * SIZE * 4);
    draw(out, SIZE, 17, x, y, photo);
    let [east, north, count] = [0, 0, 0];
    for (let j = 100; j < SIZE - 100; j += 3)
      for (let i = 100; i < SIZE - 100; i += 3) {
        const at = (j * SIZE + i) * 4;
        if (!out[at + 3]) continue;
        const [e, n] = toNZTM(fromTile([x + (i + 0.5) / SIZE, y + (j + 0.5) / SIZE], 17));
        // Where the colour says this pixel came from. A photo pixel's middle is half a pixel in from its corner.
        const fromE = photo.e + ((out[at]! / 255) * photo.width + 0.5) * photo.res;
        const fromN = photo.n - ((out[at + 1]! / 255) * photo.height + 0.5) * photo.res;
        expect(Math.hypot(fromE - e, fromN - n)).toBeLessThan(1.2);
        east += fromE - e;
        north += fromN - n;
        count++;
      }
    expect(count).toBeGreaterThan(30000);
    expect(Math.abs(east / count)).toBeLessThan(0.03);
    expect(Math.abs(north / count)).toBeLessThan(0.03);
  });

  it('leaves no seam between neighbouring tiles', () => {
    const one = new Uint8Array(SIZE * SIZE * 4);
    draw(one, SIZE, 17, x, y, photo);
    // The same ground drawn as the four tiles of the next zoom.
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const part = new Uint8Array(512 * 512 * 4);
      draw(part, 512, 18, x * 2 + dx, y * 2 + dy, photo);
      let worst = 0;
      for (let j = 0; j < 512; j++) for (let i = 0; i < 512 * 4; i++) worst = Math.max(worst, Math.abs(part[j * 2048 + i]! - one[((j + dy * 512) * SIZE + dx * 512) * 4 + i]!));
      expect(worst).toBeLessThanOrEqual(1);
    }
  });

  it('leaves gaps see-through, never black, and fills them from the next photo only', () => {
    const out = new Uint8Array(SIZE * SIZE * 4);
    const holed = ramp(0.2, 1500, (i) => i > 750);
    const first = draw(out, SIZE, 17, x, y, holed);
    let blackish = 0;
    for (let i = 0; i < out.length; i += 4) if (out[i + 3] && out[i + 2]! < 70) blackish++;
    expect(blackish).toBe(0);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(SIZE * SIZE);
    const before = out.slice();
    const second = draw(out, SIZE, 17, x, y, photo);
    expect(second).toBeGreaterThan(0);
    for (let i = 0; i < out.length; i += 4) if (before[i + 3]) expect(out[i]).toBe(before[i]);
  });

  it('halves without mixing in the gaps', () => {
    const px = new Uint8Array(4 * 4 * 4);
    for (let i = 0; i < 8; i++) px.set([200, 100, 50, 255], i * 4);
    expect([...half(px, 4)]).toEqual([200, 100, 50, 255, 200, 100, 50, 255, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('evening out the brightness', () => {
  /** A photo with this many pixels spread evenly from `low` to `high`. */
  const spread = (low: number, high: number) => Uint32Array.from({ length: 256 }, (_, v) => (v >= low && v <= high ? 100 : 0));

  it('lifts a dark photo and clears a hazy one, to about the same middle', () => {
    const dark = evenOut(spread(5, 130));
    const hazy = evenOut(spread(70, 235));
    expect(dark[67]).toBeGreaterThan(85);
    expect(hazy[75]).toBeLessThan(40);
    expect(Math.abs(dark[67]! - hazy[152]!)).toBeLessThan(35);
  });
  it('never swaps light and dark, and keeps pure black and white', () => {
    for (const [low, high] of [[0, 255], [5, 130], [70, 235], [90, 110]] as const) {
      const light = evenOut(spread(low, high));
      for (let v = 1; v < 256; v++) expect(light[v]).toBeGreaterThanOrEqual(light[v - 1]!);
      expect(light[0]).toBe(0);
      expect(light[255]).toBe(255);
    }
  });
  it('leaves a photo alone when there is hardly any of it on the course', () => expect([...evenOut(new Uint32Array(256))]).toEqual(Array.from({ length: 256 }, (_, v) => v)));
});

describe('what to photograph', () => {
  const at = (e: number, n: number): LngLat => {
    const c = toNZTM(WANAKA);
    return fromNZTM([c[0] + e, c[1] + n]);
  };
  const square = (r: number) => [[at(-r, -r), at(r, -r), at(r, r), at(-r, r), at(-r, -r)]];
  const hole = (n: number) => ({ number: n, line: [at(-300, n * 10), at(300, n * 10)], green: { centre: at(300, n * 10) } });
  const pack = (holes: number) => ({ id: 'x', boundary: [square(500)], features: [], holes: Array.from({ length: holes }, (_, i) => hole(i)) }) as unknown as CoursePack;
  const has = (list: [number, number][], p: LngLat, z: number) => {
    const [tx, ty] = toTile(p, z).map(Math.floor);
    return list.some(([a, b]) => a === tx && b === ty);
  };

  it('covers the course and its margin, with close-ups at both ends of a hole', () => {
    const a = photoArea(pack(9));
    for (const p of [at(0, 0), at(545, 545), at(-550, 0)]) expect(has(a.whole, p, 17)).toBe(true);
    for (const p of [at(-300, 0), at(-320, 0), at(300, 20), at(320, 40)]) expect(has(a.close, p, 18)).toBe(true);
    expect(has(a.close, at(0, 0), 18)).toBe(false);
    for (const [x, y] of a.close) expect(a.whole).toContainEqual([x >> 1, y >> 1]);
  });
  it('is close up everywhere when the holes still have to be drawn', () => {
    const a = photoArea(pack(0));
    expect(has(a.close, at(0, 0), 18)).toBe(true);
    expect(has(a.close, at(-450, 450), 18)).toBe(true);
  });
});

describe('the real photos kept for the browser tests', () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url));
  const index = JSON.parse(read('data/courses/photos.json').toString()) as Record<string, { bytes: number; version: string }>;

  it.each(readdirSync(new URL('../e2e/photos', import.meta.url)).map((f) => f.replace('.photo', '')))('%s is whole, covers every green and tee, and is the one the app expects', async (id) => {
    const bytes = new Uint8Array(read(`e2e/photos/${id}.photo`));
    expect({ bytes: bytes.length, version: photoVersion(bytes) }).toEqual({ bytes: index[id]!.bytes, version: index[id]!.version });
    const pack = JSON.parse(read(`data/courses/${id}.json`).toString()) as CoursePack;
    expect((await photoProblems(pack, bytes)).problems).toEqual([]);
    // Take away the close-up level and one square of the course, and it says what is missing.
    const whole = readPhoto(bytes);
    const [x, y] = toTile(pack.holes[0]!.green.centre, 17).map(Math.floor);
    const tiles = whole.meta.tiles.filter((t) => t[0] === 17 && !(t[1] === x && t[2] === y)).map((t) => ({ z: t[0], x: t[1], y: t[2], webp: whole.tile(t[0], t[1], t[2])! }));
    expect((await photoProblems(pack, writePhoto(whole.meta, tiles))).problems.join()).toMatch(new RegExp(`no photo at .*hole ${pack.holes[0]!.number} green`));
  }, 30_000);
});
