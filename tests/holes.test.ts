import { describe, expect, it } from 'vitest';
import { localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import { assignToFacilities, buildFacilities, golfFeatures, notARegularCourse, slugify } from '../scripts/lib/facilities.ts';
import { kindOf, toFeatures } from '../scripts/lib/features.ts';
import { buildHoles, holeNumbers, lengthFrom, perTee, teeColours } from '../scripts/lib/holes.ts';
import { assembleRings, polygonsOf } from '../scripts/lib/osm.ts';
import { parseOverpass, type OsmElement } from '../scripts/lib/overpass.ts';

const C: LngLat = [170, -45];
const f = localFrame(C);
let nextId = 1;
const geo = (pts: XY[]) => pts.map((p) => f.toLngLat(p)).map(([lon, lat]) => ({ lat, lon }));
const way = (tags: Record<string, string>, pts: XY[]): OsmElement => ({ type: 'way', id: nextId++, tags, geometry: geo(pts) });
const box = (x: number, y: number, r: number): XY[] => {
  const s: XY[] = [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
  return [...s, s[0]!];
};
const build = (els: OsmElement[]) => buildHoles(golfFeatures(els), toFeatures(els), C);

describe('linking features to holes', () => {
  const h1 = way({ golf: 'hole', ref: '1', par: '4', handicap: '7' }, [[0, 0], [0, 350]]);
  const h2 = way({ golf: 'hole', ref: '2' }, [[100, 340], [100, 20]]);
  const g1 = way({ golf: 'green' }, box(0, 352, 12));
  const g2 = way({ golf: 'green' }, box(100, 15, 12));
  const t1 = way({ golf: 'tee' }, box(0, -3, 4));
  const t1Forward = way({ golf: 'tee' }, box(6, 60, 4));
  const b1 = way({ golf: 'bunker' }, box(20, 345, 4));
  const farBunker = way({ golf: 'bunker' }, box(400, 400, 4));
  const r = build([h1, h2, g1, g2, t1, t1Forward, b1, farBunker]);
  const [a, b] = r.holes;

  it('keeps tagged values and leaves missing ones missing', () => {
    expect(a!.par).toEqual({ value: 4, source: 'osm' });
    expect(a!.strokeIndex.value).toBe(7);
    expect(b!.par).toEqual({ value: null, source: 'none' });
    expect(b!.issues).toContain('no-par');
  });
  it('links greens, tees and bunkers', () => {
    expect(a!.green.featureId).toBe(`osm:w${g1.id}`);
    expect(b!.green.featureId).toBe(`osm:w${g2.id}`);
    expect(a!.teeIds).toEqual([`osm:w${t1.id}`, `osm:w${t1Forward.id}`]);
    expect(b!.issues).toContain('no-tee-outline');
    expect(a!.bunkerIds).toEqual([`osm:w${b1.id}`]);
    expect(r.unassigned).toEqual([`osm:w${farBunker.id}`]);
  });
  it('front of the green faces the tee', () => {
    const front = f.toXY(a!.green.front!);
    const back = f.toXY(a!.green.back!);
    expect(front[1]).toBeLessThan(back[1]);
    expect(a!.green.depthM).toBeCloseTo(24, 0);
  });
  it('fixes a line drawn from green to tee', () => {
    const back = way({ golf: 'hole', ref: '3' }, [[300, 200], [300, 0]]);
    const got = build([back, way({ golf: 'green' }, box(300, 200, 10)), way({ golf: 'tee' }, box(300, 0, 4))]).holes[0]!;
    expect(got.issues).toContain('line-drawn-backwards');
    expect(f.toXY(got.line.at(-1)!)[1]).toBeCloseTo(200, 0);
  });
  it('does not invent a green when none is mapped', () => {
    const got = build([way({ golf: 'hole', ref: '1' }, [[0, 0], [0, 150]])]).holes[0]!;
    expect(got.green).toMatchObject({ featureId: null, front: null, back: null });
  });
  it('flags a green that could belong to two holes', () => {
    const got = build([
      way({ golf: 'hole', ref: '1' }, [[0, 0], [0, 300]]),
      way({ golf: 'green' }, box(0, 318, 10)),
      way({ golf: 'green' }, box(20, 310, 8)),
    ]);
    expect(got.holes[0]!.issues).toContain('ambiguous-green');
    expect(got.ambiguous).toHaveLength(1);
  });
  it('believes a hole number on a tee over which hole is closer', () => {
    const one = way({ golf: 'hole', ref: '1' }, [[0, 0], [0, 350]]);
    const two = way({ golf: 'hole', ref: '2' }, [[40, 0], [40, 350]]);
    const tee = way({ golf: 'tee', ref: '1', tee: 'White;Yellow' }, box(38, 0, 3));
    const got = build([one, two, tee]).holes;
    expect(got.map((h) => h.teeIds.length)).toEqual([1, 0]);
    expect(teeColours(toFeatures([tee])[0]!)).toEqual(['white', 'yellow']);
  });
  it('measures length from back and forward tees', () => {
    expect(lengthFrom([0, -20], [[0, 0], [0, 300]])).toBeCloseTo(320);
    expect(lengthFrom([5, 40], [[0, 0], [0, 300]])).toBeCloseTo(260);
  });
  it('counts a stream that crosses a hole, but not one far away', () => {
    const crossing = way({ waterway: 'stream' }, [[-50, 200], [50, 210]]);
    const distant = way({ waterway: 'stream' }, [[300, 0], [300, 300]]);
    const piped = way({ waterway: 'stream', tunnel: 'culvert' }, [[-50, 100], [50, 100]]);
    const got = build([way({ golf: 'hole', ref: '1' }, [[0, 0], [0, 350]]), crossing, distant, piped]);
    expect(got.holes[0]!.waterIds).toEqual([`osm:w${crossing.id}`]);
  });
  it('treats hole 19 as a spare, not part of the round', () => {
    const line = (i: number) => way({ golf: 'hole', ref: String(i) }, [[i * 60, 0], [i * 60, 150]]);
    const got = build(Array.from({ length: 19 }, (_, i) => line(i + 1)));
    expect(got.loops.map((l) => l.name)).toEqual(['18 holes', 'Spare hole 19']);
  });
  it('separates two nines that use the same numbers', () => {
    const nine = (x: number) =>
      Array.from({ length: 9 }, (_, i) => way({ golf: 'hole', ref: String(i + 1) }, [[x, i * 200], [x, i * 200 + 180]]));
    const got = build([...nine(0), ...nine(1000)]);
    expect(got.loops.map((l) => l.holeIds.length)).toEqual([9, 9]);
    expect(got.holes.every((h) => h.issues.includes('duplicate-number'))).toBe(true);
    const xs = got.loops[0]!.holeIds.map((id) => Math.round(f.toXY(got.holes.find((h) => h.id === id)!.line[0]!)[0]));
    expect(new Set(xs).size).toBe(1);
  });
});

describe('tags', () => {
  it('reads hole numbers', () => {
    expect(holeNumbers({ ref: '7' })).toEqual([7]);
    expect(holeNumbers({ name: 'Hole 12' })).toEqual([12]);
    expect(holeNumbers({ name: 'The Long One' })).toEqual([]);
    expect(holeNumbers({ ref: '99' })).toEqual([]);
    expect(holeNumbers({ ref: '6A' })).toEqual([]);
    expect(holeNumbers({ ref: '5½' })).toEqual([]);
  });
  it.each(['3;12', '3 / 12', '3,12'])('reads a line played twice: %s', (ref) => {
    const got = build([way({ golf: 'hole', ref, par: '4', handicap: '17;18' }, [[0, 0], [0, 400]])]).holes;
    expect(got.map((h) => [h.number, h.par.value, h.strokeIndex.value])).toEqual([[3, 4, 17], [12, 4, 18]]);
    expect(new Set(got.map((h) => h.id)).size).toBe(2);
  });
  it('turns nine lines numbered twice into an 18-hole round', () => {
    const nine = Array.from({ length: 9 }, (_, i) => way({ golf: 'hole', ref: `${i + 1};${i + 10}` }, [[i * 60, 0], [i * 60, 150]]));
    expect(build(nine).loops.map((l) => l.name)).toEqual(['18 holes']);
  });
  it('does not guess when one hole carries two pars', () => {
    const got = build([way({ golf: 'hole', ref: '1', par: '4;5' }, [[0, 0], [0, 400]])]).holes[0]!;
    expect(got.par.value).toBeNull();
  });
  it('accepts per-tee stroke indexes in place of a single one', () => {
    const got = build([way({ golf: 'hole', ref: '1', 'handicap:women:red': '5', 'par:women:red': '5' }, [[0, 0], [0, 400]])]).holes[0]!;
    expect(got.strokeIndex.value).toBeNull();
    expect(got.issues).not.toContain('no-stroke-index');
  });
  it('keeps courses apart when a club tags them', () => {
    const line = (i: number, c: string, x: number) => way({ golf: 'hole', ref: String(i), 'golf:course:name': c }, [[x, i * 200], [x, i * 200 + 150]]);
    const got = build([...[1, 2, 3].map((i) => line(i, 'North', 0)), ...[1, 2, 3].map((i) => line(i, 'South', 30))]);
    expect(got.loops.map((l) => l.name)).toEqual(['North: 3 mapped holes', 'South: 3 mapped holes']);
  });
  it('reads per-tee values', () => {
    expect(perTee({ 'par:red': '5', 'handicap:red': '3', 'dist:white': '412', par: '4' })).toEqual({
      red: { par: 5, strokeIndex: 3 },
      white: { dist: 412 },
    });
    expect(perTee({ 'handicap:women:white': '4', 'handicap:9:women:white': '2' })).toEqual({
      'women:white': { strokeIndex: 4, strokeIndex9: 2 },
    });
  });
  it('only calls something a bunker or water hazard when it is tagged as one', () => {
    expect(kindOf({ natural: 'sand' })).toBe('other');
    expect(kindOf({ natural: 'wetland' })).toBe('other');
    expect(kindOf({ golf: 'bunker', natural: 'sand' })).toBe('bunker');
    expect(kindOf({ natural: 'water' })).toBe('water');
  });
});

describe('facilities', () => {
  it('merges split outlines, ignores relation outlines counted twice, and keeps features with their course', () => {
    const north = way({ leisure: 'golf_course', name: 'Test Golf Club' }, box(0, 0, 200));
    const south = way({ leisure: 'golf_course', name: 'Test Golf Course' }, box(0, -500, 150));
    const other = way({ leisure: 'golf_course', name: 'Other Links' }, box(3000, 0, 200));
    const fac = buildFacilities([north, south, other]);
    expect(fac.map((x) => x.name)).toEqual(['Other Links', 'Test Golf Club']);
    const green = way({ golf: 'green' }, box(0, 230, 10));
    const lost = way({ golf: 'green' }, box(1500, 0, 10));
    const { byFacility, orphans } = assignToFacilities(fac, golfFeatures([green, lost]));
    expect(byFacility.get(fac[1]!)).toHaveLength(1);
    expect(orphans).toHaveLength(1);
  });
  it('makes safe ids from Māori names', () => {
    expect(slugify('Wānaka Golf Club')).toBe('wanaka-golf-club');
    expect(slugify("St Andrew's & District")).toBe('st-andrews-and-district');
  });
  it('spots places that are not golf courses', () => {
    const mini = buildFacilities([way({ leisure: 'golf_course', name: 'Fun Mini Golf' }, box(0, 0, 20))])[0]!;
    expect(notARegularCourse(mini)).toBe('mini golf');
  });
});

describe('OpenStreetMap parsing', () => {
  it('joins relation pieces into rings whichever way they were drawn', () => {
    const { rings, open } = assembleRings([[[0, 0], [1, 0]], [[1, 1], [1, 0]], [[1, 1], [0, 1], [0, 0]], [[9, 9], [8, 8]]]);
    expect(rings).toHaveLength(1);
    expect(open).toHaveLength(1);
  });
  it('puts islands in the right lake', () => {
    const ring = (x: number, y: number, r: number) => ({ geometry: geo(box(x, y, r)) });
    const rel: OsmElement = {
      type: 'relation',
      id: 1,
      members: [
        { type: 'way', ref: 1, role: 'outer', ...ring(0, 0, 50) },
        { type: 'way', ref: 2, role: 'outer', ...ring(500, 0, 50) },
        { type: 'way', ref: 3, role: 'inner', ...ring(500, 0, 10) },
      ],
    };
    expect(polygonsOf(rel).map((p) => p.length)).toEqual([1, 2]);
  });
  it('treats a timeout hidden in a good response as a failure', () => {
    expect(() => parseOverpass('{"elements":[],"remark":"runtime error: Query timed out"}')).toThrow(/stopped early/);
    expect(() => parseOverpass('<html>busy</html>')).toThrow(/did not return JSON/);
  });
});
