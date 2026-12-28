import { readFileSync } from 'node:fs';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import type { CoursePack } from '../src/course/types.ts';
import { BELOW_NUMBERS, COLOURS, layers, shapes, type Theme } from '../src/ui/map/drawn.ts';

const pack = (id: string) => JSON.parse(readFileSync(`data/courses/${id}.json`, 'utf8')) as CoursePack;
const themes = Object.keys(COLOURS) as Theme[];

type RGB = [number, number, number];
const linear = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as RGB;
/** How the colours look with each kind of missing cone (Machado, Oliveira and Fernandes 2009). */
const SEEN: Record<string, number[][]> = {
  usual: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function lab([r, g, b]: RGB): RGB {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const seen = (hex: string, how: string): RGB => {
  const c = linear(hex);
  return lab(SEEN[how]!.map((row) => Math.max(0, Math.min(1, row[0]! * c[0] + row[1]! * c[1] + row[2]! * c[2]))) as RGB);
};
const apart = (a: string, b: string, how: string) => {
  const [x, y] = [seen(a, how), seen(b, how)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
const light = (hex: string) => 100 * lab(linear(hex))[0];
const contrast = (a: string, b: string) => {
  const y = (h: string) => { const [r, g, bl] = linear(h); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  return (Math.max(y(a), y(b)) + 0.05) / (Math.min(y(a), y(b)) + 0.05);
};

describe('the drawn map', () => {
  it.each(themes)('has clear steps in lightness between things that touch: %s', (t) => {
    const c = COLOURS[t];
    const touching: [string, string, number][] = [
      [c.course, c.fairway, 13],
      [c.fairway, c.green, 8],
      [c.course, c.green, 20],
      [c.course, c.wood, 10],
      [c.fairway, c.wood, 20],
      [c.fairway, c.bunker, 13],
      [c.course, c.bunker, 20],
      [c.course, c.tee, 20],
      [c.fairway, c.tee, 6],
      [c.fairway, c.water, 15],
      [c.course, c.off, 10],
      [c.course, c.building, 12],
    ];
    for (const [a, b, least] of touching) expect(Math.abs(light(a) - light(b)), `${a} beside ${b}`).toBeGreaterThan(least);
  });
  it.each(themes)('reads without full colour vision: %s', (t) => {
    const c = COLOURS[t];
    for (const how of Object.keys(SEEN)) {
      for (const [a, b] of [[c.course, c.fairway], [c.fairway, c.green], [c.course, c.wood], [c.fairway, c.bunker], [c.course, c.water], [c.fairway, c.water], [c.wood, c.water], [c.fairway, c.tee], [c.course, c.building]] as const) {
        expect(apart(a, b, how), `${a} and ${b}, ${how}`).toBeGreaterThan(6);
      }
    }
  });
  it.each(themes)('has edges and lines that stand out: %s', (t) => {
    const c = COLOURS[t];
    for (const inside of [c.green, c.tee, c.bunker]) expect(contrast(inside, c.edge)).toBeGreaterThan(7);
    for (const under of [c.course, c.fairway, c.rough]) expect(Math.max(contrast(c.line, under), contrast(c.lineEdge, under))).toBeGreaterThan(4);
    expect(contrast(c.waterEdge, c.water)).toBeGreaterThan(3);
  });
  it('is a style the map library accepts, in every theme and look', () => {
    for (const theme of themes)
      for (const look of ['photo', 'drawn'] as const)
        for (const hole of [null, 'osm:w1#3']) {
          const all = layers({ look, theme, hole });
          expect(validateStyleMin({ version: 8, sources: { course: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } }, layers: all })).toEqual([]);
          expect(all.some((l) => l.id === BELOW_NUMBERS)).toBe(true);
          // Changing look only changes values, so layers have to line up.
          expect(all.map((l) => l.id)).toEqual(layers({ look: 'drawn', theme: 'light', hole: null }).map((l) => l.id));
        }
  });
  it('holds everything on the map, with a number on every hole', () => {
    const p = pack('wanaka-golf-club');
    const all = shapes(p).features;
    const count = (kind: string) => all.filter((x) => x.properties!.kind === kind).length;
    expect(count('green')).toBe(26);
    expect(count('bunker')).toBe(12);
    expect(count('hole')).toBe(18);
    expect(all.flatMap((x) => (x.properties!.kind === 'number' ? Number(x.properties!.label) : [])).sort((a, b) => a - b)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(shapes(pack('castle-hill-golf-course-9-hole-rustic')).features.length).toBeGreaterThan(5);
  });
  it('draws no shore where a lake is cut off at the edge of the map', () => {
    const all = shapes(pack('queenstown-golf-club')).features;
    const cut = all.filter((x) => x.properties!.cut);
    const shore = all.filter((x) => x.properties!.kind === 'shore').flatMap((x) => (x.geometry as unknown as { coordinates: [number, number][][] }).coordinates);
    expect(cut.length).toBeGreaterThan(0);
    expect(shore.flat().length).toBeGreaterThan(50);
    for (const line of shore) line.forEach((p, i) => i && expect(line[i - 1]![0] === p[0] && Math.abs(line[i - 1]![1] - p[1]) > 0.0002).toBe(false));
    // Ponds that are all on the map keep their whole outline.
    expect(shapes(pack('clearwater-golf-club')).features.some((x) => x.properties!.cut)).toBe(false);
  });
});
