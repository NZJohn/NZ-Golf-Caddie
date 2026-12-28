import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Club } from '../src/bag/model.ts';
import { greenside, letRoll, SAND, WET, whatIsAt } from '../src/caddie/greenside.ts';
import { hitShort, shortGame, type ShortAnswer, type ShortQuestion, type ShortShot } from '../src/caddie/short.ts';
import type { Course } from '../src/course/mine.ts';
import { decodeTerrain, type Terrain } from '../src/course/terrain.ts';
import type { CourseFeature, Hole } from '../src/course/types.ts';
import { distanceM, localFrame, type LngLat, type Polygon, type XY } from '../src/geo/geo.ts';
import { fromNZTM, toNZTM } from '../src/geo/nztm.ts';
import { flagAt } from '../src/round/aim.ts';
import { courseBag } from '../e2e/bag.ts';
import { packIds, readPack } from './packs.ts';

// A made-up 240 m square near Wānaka. The green is round, 30 m across, in the middle, and played from the south.
const [E0, N0, SIZE] = [1294000, 5043000, 240];
const C: XY = [E0 + 120, N0 - 120];
const at = (e: number, n: number): LngLat => fromNZTM([C[0] + e, C[1] + n]);
const ring = (points: XY[]): Polygon<LngLat> => [[...points, points[0]!].map(([e, n]) => at(e, n))];
const round = (r: number, e = 0, n = 0): Polygon<LngLat> => ring(Array.from({ length: 40 }, (_, i) => [e + r * Math.sin((i * Math.PI) / 20), n + r * Math.cos((i * Math.PI) / 20)]));
const box = (w: number, s: number, e: number, n: number) => ring([[w, s], [e, s], [e, n], [w, n]]);
const feature = (id: string, kind: CourseFeature['kind'], coordinates: Polygon<LngLat>): CourseFeature => ({ id, kind, geometry: { type: 'Polygon', coordinates } });
const FAIRWAY = feature('f', 'fairway', box(-60, -100, 60, 40));

/** `up` is the height at metres east and north of the middle of the green. */
function land(up: (e: number, n: number) => number): Terrain {
  return {
    meta: {
      file: '', originE: E0, originN: N0, resolutionM: 1, width: SIZE, height: SIZE, bytes: 0, canopy: null,
      ground: { source: 'lidar-1m', coverage: 1, surveys: ['Otago - Wanaka (2022–2023)'], baseM: 0, unitM: 0.02 },
    },
    ground: new Float32Array(SIZE * SIZE).map((_, i) => 300 + up((i % SIZE) + 0.5 - 120, 120 - Math.floor(i / SIZE) - 0.5)),
    canopy: null,
  };
}
const LEVEL = land(() => 0);
function place(more: CourseFeature[] = [FAIRWAY], outline = true): { course: Course; hole: Hole } {
  const hole: Hole = {
    id: 'h', number: 1, courseName: null, name: null, par: { value: 4, source: 'osm' }, strokeIndex: { value: 1, source: 'osm' }, byTee: {},
    line: [at(0, -100), at(0, 0)], lineLengthM: 100, green: { featureId: outline ? 'g' : null, centre: at(0, 0), front: null, back: null, depthM: null },
    teeIds: [], fairwayIds: more.some((f) => f.kind === 'fairway') ? ['f'] : [], bunkerIds: [], waterIds: [], teeElevationM: null, greenElevationM: null, issues: [],
  };
  const pack: Course['pack'] = {
    schema: 1, id: 'made-up', name: 'Made up', builtAt: '', osmTimestamp: '', osmIds: [], centre: at(0, 0), boundary: [], website: null, holes: [hole], loops: [],
    features: [...(outline ? [feature('g', 'green', round(15))] : []), ...more], ambiguous: [], terrain: LEVEL.meta, attribution: [],
  };
  return { course: { id: 'made-up', pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] }, hole };
}
const CLUBS = courseBag();
const only = (...ids: string[]): Club[] => CLUBS.filter((c) => ids.includes(c.id));
const question = (more: Partial<ShortQuestion> = {}): ShortQuestion => ({ from: at(0, -22), flag: at(0, 0), lie: 'fairway', clubs: CLUBS, handicap: 18, firmness: 'normal', competition: false, ...more });
const ask = (more: Partial<ShortQuestion> = {}, t: Terrain | null = LEVEL, { course, hole } = place()): ShortAnswer | null => shortGame(course, t, hole, question(more));
const north = (p: LngLat) => toNZTM(p)[1] - C[1];
const ways = (a: ShortAnswer | null): ShortShot[] => (a ? [a.best, ...(a.other ? [a.other] : [])] : []);

describe('around the green', () => {
  it('says nothing on the green, on a tee, further out, in a competition or with no club for it', () => {
    expect(ask({ lie: 'green' })).toBeNull();
    expect(ask({ lie: 'tee' })).toBeNull();
    expect(ask({ from: at(0, -52) })).toBeNull();
    expect(ask({ competition: true })).toBeNull();
    expect(ask({ clubs: [] })).toBeNull();
    expect(ask({ clubs: only('driver', '3w', 'putter') })).toBeNull();
    expect(ask({ from: at(0, -48) })).not.toBeNull();
  });

  it('lands it on the green with room, and lets it run to the flag', () => {
    const { best } = ask()!;
    expect(best.kind).toBe('chip');
    expect(best.ontoM).toBeGreaterThanOrEqual(1);
    expect(best.ontoM!).toBeCloseTo(best.carryM - 7, 0);
    expect(distanceM(at(0, -22), best.land)).toBeCloseTo(best.carryM, 1);
    expect(Math.abs(best.pastM)).toBeLessThan(2);
    expect(best.carryM + best.runM).toBeCloseTo(22 + best.pastM, 0);
    expect(best.sideM).toBe(0);
  });

  it('goes by the usual rule for how far each club runs: twice its flight with a pitching wedge, and further with less loft', () => {
    const { course, hole } = place();
    const runs = (id: string) => {
      const a = shortGame(course, LEVEL, hole, question({ clubs: only(id), from: at(0, -17), flag: at(0, 4) }))!;
      const x = ways(a).find((w) => w.kind !== 'pitch')!;
      return x.runM / x.carryM;
    };
    expect(runs('pw')).toBeGreaterThan(1.6);
    expect(runs('pw')).toBeLessThan(2.4);
    expect(runs('sw')).toBeLessThan(1.2);
    expect(runs('8i')).toBeGreaterThan(runs('pw'));
  });

  it('runs further on a green that slopes away, and less on one that climbs, so the landing spot moves', () => {
    const pw = { clubs: only('pw'), from: at(0, -20), flag: at(0, 2) };
    const [down, level, up] = [-0.03, 0, 0.04].map((k) => ways(ask(pw, land((_, n) => k * Math.max(-20, n)))).find((w) => w.kind === 'chip')!);
    expect(down!.runM / down!.carryM).toBeGreaterThan(1.3 * (level!.runM / level!.carryM));
    expect(up!.runM / up!.carryM).toBeLessThan(0.85 * (level!.runM / level!.carryM));
    expect(up!.carryM).toBeGreaterThan(level!.carryM);
    expect(down!.why).toContain('Downhill from there');
    expect(up!.why).toContain('Uphill from there');
    expect(level!.why).not.toMatch(/hill/);
  });

  it('lands it up the slope when the ground falls to one side, never far off, and not for a slope too small to trust', () => {
    const right = ask({}, land((e) => -0.04 * e))!.best;
    expect(right.sideM).toBeLessThan(-1);
    expect(right.sideM).toBeGreaterThan(-0.25 * right.carryM);
    expect(right.why).toContain('falls to the right, so land it left of the flag');
    expect(ask({}, land((e) => 0.04 * e))!.best.sideM).toBeGreaterThan(1);
    expect(ask({}, land((e) => -0.007 * e))!.best.sideM).toBe(0);
  });

  it('carries a bunker or a creek in the way, and never lands in one', () => {
    for (const kind of ['bunker', 'water'] as const) {
      const there = place([FAIRWAY, feature('x', kind, box(-10, -21, 10, -16))]);
      const a = ask({ from: at(0, -28) }, LEVEL, there)!;
      expect(a.best.kind).toBe('pitch');
      expect(a.best.why).toContain(kind === 'bunker' ? 'Sand on the way' : 'Water on the way');
      for (const w of ways(a)) expect(north(w.land)).toBeGreaterThan(-15);
    }
  });

  it('pitches to a flag tucked just over the edge, and says it won’t stop beside it', () => {
    const { best: near } = ask({ from: at(0, -45), flag: at(0, -12) }, LEVEL, place([feature('f', 'fairway', box(-60, -100, 60, -40))]))!;
    expect(near.kind).toBe('pitch');
    expect(near.pastM).toBeGreaterThan(0);
    expect(near.why).toContain('Little green before the flag');
  });

  it('plays out of sand with the sand wedge, or the most lofted club there is', () => {
    const bunker = place([FAIRWAY, feature('x', 'bunker', box(-4, -24, 4, -18))]);
    const sand = { lie: 'greensideBunker', from: at(0, -21) } as const;
    expect(ask(sand, LEVEL, bunker)!.best).toMatchObject({ kind: 'sand', clubId: 'sw' });
    const bare = ask({ ...sand, clubs: only('driver', '5i', '8i', '9i', 'putter') }, LEVEL, bunker)!;
    expect(bare.best).toMatchObject({ kind: 'sand', clubId: '9i' });
    expect(bare.other).toBeNull();
    // A long one is a different shot, with the ball hit first.
    expect(ask({ lie: 'fairwayBunker', from: at(0, -46) })!.best).toMatchObject({ kind: 'sand', why: expect.stringContaining('ball first') });
  });

  it('copes with no wedges in the bag', () => {
    const bag = only('driver', '3w', '5i', '6i', '7i', '8i', '9i', 'putter');
    for (const from of [at(0, -20), at(14, -20), at(0, -40), at(20, 15)]) {
      const a = ask({ clubs: bag, from })!;
      expect(a.best.clubName).toMatch(/^[6-9]-iron$/);
      expect(Math.abs(a.best.pastM)).toBeLessThan(6);
    }
  });

  it('uses a lofted club from long grass, and keeps it low under trees', () => {
    for (const from of [at(0, -19), at(0, -26)]) {
      for (const w of ways(ask({ from, lie: 'heavyRough' }))) expect(['pw', 'gw', 'sw']).toContain(w.clubId);
      for (const w of ways(ask({ from, lie: 'trees' }))) expect(['chip', 'bump']).toContain(w.kind);
    }
    // Long grass takes the spin off.
    const [fair, rough] = (['fairway', 'heavyRough'] as const).map((lie) => ways(ask({ clubs: only('sw'), from: at(0, -20), flag: at(0, 3), lie })).find((w) => w.kind === 'chip')!);
    expect(rough!.runM / rough!.carryM).toBeGreaterThan(fair!.runM / fair!.carryM);
  });

  it('putts from just off the green, and says nothing about a line or a slope for it', () => {
    const tilted = land((e, n) => -0.04 * e - 0.03 * n);
    const { best } = ask({ from: at(0, -17), flag: at(0, 0) }, tilted)!;
    expect(best).toMatchObject({ kind: 'putt', clubId: 'putter', land: at(0, -17), carryM: 0, ontoM: null, sideM: 0, pastM: 0 });
    expect(best.runM).toBeCloseTo(17, 0);
    expect(best.why).not.toMatch(/hill|falls|left|right|slope/);
    expect(ways(ask({ from: at(0, -17), lie: 'lightRough' })).some((w) => w.kind === 'putt')).toBe(false);
    expect(ways(ask({ from: at(0, -17), clubs: CLUBS.filter((c) => c.kind !== 'putter') })).some((w) => w.kind === 'putt')).toBe(false);
  });

  it('says what it doesn’t know', () => {
    expect(ask()!.missing).toEqual([]);
    expect(ask({}, null)!.missing).toEqual(['No laser heights here, so the green’s slope isn’t counted']);
    const a = ask({}, LEVEL, place([FAIRWAY], false))!;
    expect(a.missing).toEqual(['This green’s edge isn’t mapped, so check where it starts']);
    expect(a.best.ontoM).toBeNull();
    expect(ask({}, { ...LEVEL, meta: { ...LEVEL.meta, ground: { ...LEVEL.meta.ground, source: 'contour-8m' } } })!.missing).toHaveLength(1);
  });

  it('has a word about a strong wind for a pitch, and about a position too rough to go by', () => {
    const far = { from: at(0, -42) };
    const wind = (kmh: number, fromDeg: number) => ask({ ...far, wind: { kmh, fromDeg, source: 'forecast' } })!.best;
    expect(wind(30, 0)).toMatchObject({ kind: 'pitch', why: expect.stringContaining('Into the wind, so hit it harder.') });
    expect(wind(30, 180).why).toContain('Downwind, so hit it softer.');
    for (const none of [wind(30, 90), wind(12, 0)]) expect(none.why).not.toMatch(/wind/);
    expect(ask({ accuracyM: 12 })!.missing).toEqual(['Your position is only rough, so judge how far by eye']);
    expect(ask({ accuracyM: 12, laserM: 22 })!.missing).toEqual([]);
    expect(ask({ accuracyM: 5 })!.missing).toEqual([]);
  });

  it('stays a short shot for a few metres past where it starts to be one', () => {
    const { best } = ask({ from: at(0, -49) })!;
    expect(ask({ from: at(0, -52) })).toBeNull();
    expect(ask({ from: at(0, -52), last: best })).not.toBeNull();
    expect(ask({ from: at(0, -54), last: best })).toBeNull();
  });

  it('goes by a laser distance when there is one', () => {
    const far = ask({ laserM: 27 })!.best;
    expect(far.carryM + far.runM).toBeCloseTo(27 + far.pastM, 0);
    expect(ask({ laserM: 70 })).toBeNull();
  });

  it('has nothing to say about a target that is nowhere near the green', () => {
    expect(ask({ from: at(0, -95), flag: at(0, -60) })).toBeNull();
    // A flag they put just over the edge is still a flag, whichever is right about where the edge is.
    expect(ask({ from: at(0, -40), flag: at(0, -18) })).not.toBeNull();
    expect(ask({ from: at(0, -95), flag: at(0, -60) }, LEVEL, place([FAIRWAY], false))).toBeNull();
  });

  it('says nothing of the slope for a ball the map has on the green, whatever they call the lie', () => {
    const tilted = land((e, n) => -0.04 * e - 0.03 * n);
    for (const lie of ['fairway', 'lightRough', 'bare'] as const)
      for (const clubs of [CLUBS, CLUBS.filter((c) => c.kind !== 'putter')])
        for (const w of ways(ask({ from: at(-9, 9), flag: at(4, -4), lie, clubs }, tilted))) {
          expect(w.sideM).toBe(0);
          expect(w.why).not.toMatch(/hill|falls|slope/);
        }
  });

  it('doesn’t say it has to stop, or can’t be run, when it is landed short to run on', () => {
    for (let far = 24; far <= 48; far += 2)
      for (const flag of [at(0, -11), at(0, 0)])
        for (const w of ways(ask({ from: at(0, -far - 11), flag, lie: 'lightRough', clubs: only('5i', '7i', '9i'), firmness: 'firm', handicap: 36 }, LEVEL, place([feature('f', 'fairway', box(-60, -100, 60, -60))]))))
          if (w.ontoM! < -0.5) expect(w.why).not.toMatch(/has to stop|to run it/);
  });

  it('a thin chip runs on, but never leaves the ground faster than it came down', () => {
    const { course, hole } = place([]);
    const seed = [0.5, 0.5, 0.5, 0, 0.9]; // the bounce it meant, then a bad one, hit thin
    for (const [lie, far] of [['trees', 36], ['lightRough', 30], ['fairway', 48], ['fairway', 20]] as const) {
      let i = 0;
      const { end } = hitShort(course, LEVEL, hole, question({ from: at(0, -far), lie }), () => seed[i++]!)!;
      expect(distanceM(at(0, -far), end), `${far} m, ${lie}`).toBeGreaterThan(1.1 * far);
      expect(distanceM(at(0, -far), end), `${far} m, ${lie}`).toBeLessThan(2.2 * far);
    }
  });

  it('doesn’t change its mind at every step', () => {
    let last: ShortShot | null = null;
    let changes = 0;
    for (let i = 0; i <= 60; i++) {
      const now: ShortShot = ask({ from: at(Math.sin(i * 2.4) * 1.2, -34 + i * 0.25 + Math.cos(i * 1.7)), last })!.best;
      if (last && (now.clubId !== last.clubId || now.kind !== last.kind)) changes++;
      last = now;
    }
    expect(changes).toBeLessThanOrEqual(2);
  });

  it('lets a ball roll as far as a stimpmeter would, and off a slope that holds nothing', () => {
    const { course, hole } = place();
    const e = letRoll(greenside(course, LEVEL, hole, 'normal'), C[0], C[1] - 5, 0, 1, 1.83);
    expect(e.ranM).toBeGreaterThan(2.3);
    expect(e.ranM).toBeLessThan(2.9);
    const steep = greenside(place().course, land((_, n) => -0.12 * n), hole, 'normal');
    expect(letRoll(steep, C[0], C[1], 0, 1, 1).n - C[1]).toBeGreaterThan(14);
  });
});

describe('on real greens', () => {
  const terrainOf = (c: Course): Terrain | null => c.pack.terrain && decodeTerrain(gunzipSync(readFileSync(new URL(`../data/courses/${c.pack.terrain.file}`, import.meta.url))), c.pack.terrain);
  const some = packIds.filter((_, i) => i % 9 === 4);
  it.each(some)('gives a shot that makes sense all round the greens of %s', (id) => {
    const pack = readPack(id);
    const course: Course = { id, pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
    const terrain = terrainOf(course);
    pack.holes.slice(0, 4).forEach((hole, k) => {
      const f = localFrame(hole.green.centre);
      for (let i = 0; i < 6; i++) {
        const r = 20 + ((i * 7 + k * 5) % 26);
        const from = f.toLngLat([r * Math.sin(i + k), r * Math.cos(i + k)]);
        const flag = flagAt(course, hole, { where: (['front', 'middle', 'back'] as const)[i % 3]! });
        const a = shortGame(course, terrain, hole, question({ from, flag, lie: i % 2 ? 'lightRough' : 'fairway' }));
        const g = greenside(course, terrain, hole, 'normal');
        for (const w of ways(a)) {
          const on = whatIsAt(g, ...toNZTM(w.land));
          expect([SAND, WET]).not.toContain(on);
          expect(Number.isFinite(w.carryM + w.runM + w.pastM)).toBe(true);
          expect(Math.abs(w.pastM)).toBeLessThan(4 + 0.15 * distanceM(from, flag) + 0.1);
          expect(w.why.length).toBeLessThan(130);
        }
      }
    });
  });
});
