import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { isCourseEdit, isMyCourse, isScorecard } from '../src/course/check.ts';
import { addHoleChange, buildCourse, heightNear, twinsOf, withHeights } from '../src/course/edits.ts';
import { editId, type Change, type Course, type CourseEdit } from '../src/course/mine.ts';
import { decodeTerrain } from '../src/course/terrain.ts';
import type { CoursePack, FeatureKind, Geometry, Hole } from '../src/course/types.ts';
import { stamp } from '../src/course/update.ts';
import { distanceM, localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import { readPack } from './packs.ts';

const wanaka = readPack('wanaka-golf-club');
const castleHill = readPack('castle-hill-golf-course-9-hole-rustic');

/** As the app saves them. Each call is a second later than the one before. */
let clock = 1000;
const save = (pack: CoursePack, ...changes: Change[]): CourseEdit[] => {
  const updatedAt = (clock += 1000);
  return changes.map((c) => ({ ...c, id: editId(pack.id, c), courseId: pack.id, updatedAt, was: stamp(pack, c) }));
};
const on = (pack: CoursePack, ...changes: Change[]): Course => buildCourse(pack, save(pack, ...changes), []);
const hole = (c: { pack: CoursePack }, n: number): Hole => c.pack.holes.find((h) => h.number === n)!;
const at = (n: number): Hole => wanaka.holes.find((h) => h.number === n)!;
/** A point some metres east and north of another. */
const step = (p: LngLat, x: number, y: number): LngLat => localFrame(p).toLngLat([x, y]);
const square = (p: LngLat, r: number): Geometry => {
  const s: XY[] = [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]];
  return { type: 'Polygon', coordinates: [s.map(localFrame(p).toLngLat)] };
};
const shape = (target: string, kind: FeatureKind, geometry: Geometry): Change => ({ field: 'shape', target, value: { kind, geometry } });
/** Ids of the holes that came out different from the map's. */
const touched = (c: Course): number[] => c.pack.holes.filter((h) => !c.original.holes.includes(h)).map((h) => h.number!);

describe('no changes', () => {
  it('gives back the very same pack', () => {
    const c = buildCourse(wanaka, [], []);
    expect(c.pack).toBe(wanaka);
    expect(c.orphans).toEqual([]);
  });
  it('keeps every hole, loop and shape that a change does not touch', () => {
    const c = on(wanaka, { field: 'number', target: at(18).id, value: 17 });
    expect(touched(c)).toEqual([17, 17]);
    expect(c.pack.features).toBe(wanaka.features);
    expect(c.pack.ambiguous).toBe(wanaka.ambiguous);
    expect(hole(c, 3)).toBe(at(3));
  });
});

describe('greens', () => {
  const h = at(7);
  it('moves the middle, the end of the line and the length with it', () => {
    const centre = step(h.green.centre, 60, 40);
    const c = on(wanaka, { field: 'green', target: h.id, value: { centre, front: null, back: null } });
    const now = hole(c, 7);
    expect(now.green).toEqual({ featureId: null, centre, front: null, back: null, depthM: null, source: 'user' });
    expect(now.line.at(-1)).toEqual(centre);
    expect(now.line.slice(0, -1)).toEqual(h.line.slice(0, -1));
    expect(now.issues).toContain('no-green-outline');
    expect(now.source).toBe('user');
    expect(now.greenElevationM).toBeNull();
    expect(now.teeElevationM).toBe(h.teeElevationM);
  });
  it('keeps the outline when the middle moves within it, and measures front and back through the new middle', () => {
    const centre = step(h.green.centre, 2, -1);
    const now = hole(on(wanaka, { field: 'green', target: h.id, value: { centre, front: null, back: null } }), 7);
    expect(now.green.featureId).toBe(h.green.featureId);
    expect(distanceM(now.green.front!, h.green.front!)).toBeLessThan(6);
    expect(now.green.depthM).toBeGreaterThan(5);
  });
  it('puts an edge the player set ahead of the outline, and leaves the line alone when only edges were set', () => {
    const front = step(h.green.front!, 1, 1);
    const now = hole(on(wanaka, { field: 'green', target: h.id, value: { centre: h.green.centre, front, back: null } }), 7);
    expect(now.green.front).toEqual(front);
    expect(distanceM(now.green.back!, h.green.back!)).toBeLessThan(0.1);
    expect(now.green.depthM).toBeCloseTo(distanceM(front, now.green.back!), 1);
    expect(now.line).toBe(h.line);
    expect(now.greenElevationM).toBe(h.greenElevationM);
  });
  describe('when the outline is redrawn', () => {
    const point = (): CourseEdit[] => save(wanaka, { field: 'green', target: h.id, value: { centre: h.green.centre, front: h.green.front, back: h.green.back } });
    it('after the point, near enough: keeps the middle and works out edges that no longer touch it', () => {
      const edits = [...point(), ...save(wanaka, shape(h.green.featureId!, 'green', square(h.green.centre, 5)))];
      const now = hole(buildCourse(wanaka, edits, []), 7);
      expect(now.green.centre).toEqual(h.green.centre);
      expect(distanceM(now.green.centre, now.green.front!)).toBeLessThan(7.2);
      expect(now.green.depthM).toBeLessThan(14.2);
    });
    it('after the point, somewhere else: the outline is believed', () => {
      const centre = step(h.green.centre, 25, 0);
      const edits = [...point(), ...save(wanaka, shape(h.green.featureId!, 'green', square(centre, 8)))];
      const now = hole(buildCourse(wanaka, edits, []), 7);
      expect(distanceM(now.green.centre, centre)).toBeLessThan(0.1);
      expect(now.green.featureId).toBe(h.green.featureId);
    });
    it('before the point: the point is believed', () => {
      const centre = step(h.green.centre, 25, 0);
      const edits = [...save(wanaka, shape(h.green.featureId!, 'green', square(centre, 8))), ...point()];
      expect(hole(buildCourse(wanaka, edits, []), 7).green.centre).toEqual(h.green.centre);
    });
  });
  it('gives a drawn green to a hole that had none, and prefers one drawn over the map’s', () => {
    const bare = on(wanaka, { field: 'shape', target: h.green.featureId!, value: null });
    expect(hole(bare, 7).green.featureId).toBeNull();
    const drawn = on(wanaka, shape('user:g', 'green', square(h.green.centre, 9)));
    expect(hole(drawn, 7).green.featureId).toBe('user:g');
    expect(hole(drawn, 7).green.depthM).toBeGreaterThan(17);
  });
});

describe('lines, numbers and holes', () => {
  it('works out length, edges and links again for a new line', () => {
    const h = at(4);
    const line = [step(h.line[0]!, 5, 5), ...h.line.slice(1)];
    const c = on(wanaka, { field: 'line', target: h.id, value: line });
    const now = hole(c, 4);
    expect(now.line).toBe(line);
    expect(now.lineLengthM).not.toBe(h.lineLengthM);
    expect(now.green.featureId).toBe(h.green.featureId);
    expect(now.teeElevationM).toBeNull();
    expect(now.greenElevationM).toBe(h.greenElevationM);
    expect(touched(c)).toEqual([4]);
  });
  it('swaps two numbers', () => {
    const [a, b] = [at(3), at(4)];
    const c = on(wanaka, { field: 'number', target: a.id, value: 4 }, { field: 'number', target: b.id, value: 3 });
    expect(hole(c, 4).id).toBe(a.id);
    expect(hole(c, 3).id).toBe(b.id);
    expect(c.pack.holes.map((h) => h.number)).toEqual(wanaka.holes.map((h) => h.number));
    expect(c.pack.holes.every((h) => !h.issues.includes('duplicate-number'))).toBe(true);
    const ids = wanaka.loops[0]!.holeIds;
    expect(c.pack.loops[0]!.holeIds).toEqual([ids[0], ids[1], b.id, a.id, ...ids.slice(4)]);
    expect(c.pack.loops[0]!.name).toBe('18 holes');
    // What is beside a hole has nothing to do with its number, even though the map tags its tees with one.
    expect(wanaka.features.find((x) => x.id === a.teeIds[0])!.tags!.ref).toBe('3');
    for (const k of ['teeIds', 'bunkerIds', 'fairwayIds', 'waterIds'] as const) {
      expect(hole(c, 4)[k]).toBe(a[k]);
      expect(hole(c, 3)[k]).toBe(b[k]);
    }
  });
  it('says so when two holes share a number', () => {
    const c = on(wanaka, { field: 'number', target: at(3).id, value: 4 });
    expect(c.pack.holes.filter((h) => h.issues.includes('duplicate-number'))).toHaveLength(2);
  });
  it('takes a hole off, and out of its loop', () => {
    const c = on(wanaka, { field: 'hole', target: at(18).id, value: null });
    expect(c.pack.holes).toHaveLength(17);
    expect(c.pack.loops.map((l) => l.name)).toEqual(['17 mapped holes']);
    expect(c.orphans).toEqual([]);
  });
  it('takes a number off', () => {
    const c = on(wanaka, { field: 'number', target: at(18).id, value: null });
    expect(c.pack.holes.at(-1)!.issues).toContain('no-number');
    expect(c.pack.loops[0]!.holeIds).toHaveLength(17);
  });
  it('builds nine holes on a course that is only an outline', () => {
    const [lng, lat] = castleHill.centre;
    const changes = Array.from({ length: 9 }, (_, i): Change => {
      const tee: LngLat = [lng + i * 0.0006, lat];
      return addHoleChange(i + 1, i % 2 ? step(tee, 0, 200) : tee, i % 2 ? tee : step(tee, 0, 200), `user:h${i + 1}`);
    });
    const edits = save(castleHill, ...changes);
    expect(edits.every(isCourseEdit)).toBe(true);
    const c = buildCourse(castleHill, edits, []);
    expect(c.pack.holes.map((h) => h.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(c.pack.loops).toEqual([{ id: 'loop-1', name: '9 holes', holeIds: changes.map((x) => x.target) }]);
    const h = c.pack.holes[0]!;
    expect(h).toMatchObject({ source: 'user', par: { value: null, source: 'none' }, green: { featureId: null, front: null, depthM: null }, teeElevationM: null });
    expect(h.lineLengthM).toBeCloseTo(200, 0);
    expect(h.issues).toEqual(['no-green-outline', 'no-tee-outline', 'no-par', 'no-stroke-index']);
    expect(castleHill.holes).toEqual([]);
    // The player's own hole can be changed like any other.
    const green = step(h.green.centre, 0, 30);
    const moved = buildCourse(castleHill, [...edits, ...save(castleHill, { field: 'green', target: 'user:h1', value: { centre: green, front: null, back: null } })], []);
    expect(hole(moved, 1).lineLengthM).toBeCloseTo(230, 0);
    expect(moved.orphans).toEqual([]);
  });
  it('keeps two holes on one map line apart once one is moved, and knows they are a pair', () => {
    const p = readPack('gibbston-valley-golf-club');
    const [a, b] = [hole({ pack: p }, 3), hole({ pack: p }, 12)];
    expect(a.id.split('#')[0]).toBe(b.id.split('#')[0]);
    const c = on(p, { field: 'line', target: a.id, value: [step(a.line[0]!, 8, 0), ...a.line.slice(1)] });
    expect(hole(c, 12)).toBe(b);
    expect(hole(c, 3)).toMatchObject({ teeIds: a.teeIds, bunkerIds: a.bunkerIds, source: 'user' });
    expect(twinsOf(c, a.id)).toEqual([b.id]);
  });
});

describe('shapes', () => {
  const h = at(9);
  it('gives a new bunker to the hole beside it', () => {
    const c = on(wanaka, shape('user:b', 'bunker', square(step(h.green.centre, 14, 0), 3)));
    expect(hole(c, 9).bunkerIds).toContain('user:b');
    expect(hole(c, 9).source).toBeUndefined();
    expect(c.pack.features.find((x) => x.id === 'user:b')!.source).toBe('user');
    expect(c.pack.features).toHaveLength(wanaka.features.length + 1);
  });
  it('takes one off', () => {
    const with1 = wanaka.holes.find((x) => x.bunkerIds.length)!;
    const id = with1.bunkerIds[0]!;
    const c = on(wanaka, { field: 'shape', target: id, value: null });
    expect(c.pack.holes.some((x) => x.bunkerIds.includes(id))).toBe(false);
    expect(c.pack.features.some((x) => x.id === id)).toBe(false);
  });
  it('changes what a shape is, keeping its tags and closing its outline', () => {
    const x = wanaka.features.find((y) => y.kind === 'bunker' && y.tags)!;
    const ring = (x.geometry as { coordinates: LngLat[][] }).coordinates[0]!;
    const c = on(wanaka, shape(x.id, 'water', { type: 'Polygon', coordinates: [ring.slice(0, -1)] }));
    const now = c.pack.features.find((y) => y.id === x.id)!;
    expect(now).toMatchObject({ kind: 'water', source: 'user', tags: x.tags });
    expect(now.geometry).toEqual(x.geometry);
    const owner = wanaka.holes.find((y) => y.bunkerIds.includes(x.id))!;
    expect(c.pack.holes.find((y) => y.id === owner.id)!.waterIds).toContain(x.id);
  });
});

describe('tee spots', () => {
  it('lists them back tee first, without disturbing the map', () => {
    const h = at(1);
    const spot = (name: string, colour: 'red' | 'white' | null): Change => ({ field: 'tee', target: h.id, key: name.toLowerCase(), value: { name, colour, point: h.line[0]!, accuracyM: 4 } });
    const c = on(wanaka, spot('Red', 'red'), spot('White', 'white'), spot('Forward', null), { field: 'tee', target: h.id, key: 'blue', value: null });
    expect(c.teeSpots[h.id]!.map((t) => t.name)).toEqual(['White', 'Red', 'Forward']);
    expect(c.pack).toBe(wanaka);
  });
});

describe('heights', () => {
  const terrain = decodeTerrain(gunzipSync(readFileSync(new URL(`../data/courses/${wanaka.terrain!.file}`, import.meta.url))), wanaka.terrain!);
  it('reads them from the terrain the way the packs do', () => {
    for (const h of wanaka.holes) {
      expect(Math.abs(heightNear(terrain, h.line[0]!)! - h.teeElevationM!)).toBeLessThan(0.11);
      expect(Math.abs(heightNear(terrain, h.green.centre)! - h.greenElevationM!)).toBeLessThan(0.11);
    }
  });
  it('fills in only what moved', () => {
    const h = at(7);
    const c = on(wanaka, { field: 'green', target: h.id, value: { centre: step(h.green.centre, 40, 0), front: null, back: null } });
    const full = withHeights(c, terrain);
    expect(hole(full, 7).greenElevationM).toBeGreaterThan(200);
    expect(hole(full, 6)).toBe(at(6));
    expect(withHeights(c, null)).toBe(c);
  });
});

describe('strict checks on saved records', () => {
  const [edit] = save(wanaka, { field: 'green', target: at(1).id, value: { centre: at(1).green.centre, front: null, back: null } }) as [CourseEdit];
  it.each<[string, (e: Record<string, unknown>) => void]>([
    ['another id', (e) => (e.id = 'x')],
    ['no course', (e) => delete e.courseId],
    ['an unknown field', (e) => (e.field = 'toString')],
    ['a place off the globe', (e) => (e.value = { centre: [181, 0], front: null, back: null })],
    ['a place with a height', (e) => (e.value = { centre: [170, -45, 3], front: null, back: null })],
    ['a missing edge', (e) => (e.value = { centre: [170, -45], front: null })],
    ['no time', (e) => (e.updatedAt = '2026')],
    ['a broken note about the map', (e) => (e.was = { map: 3 })],
  ])('turns away %s', (_, spoil) => {
    expect(isCourseEdit(edit)).toBe(true);
    const e = structuredClone(edit) as unknown as Record<string, unknown>;
    spoil(e);
    expect(isCourseEdit(e)).toBe(false);
  });
  it('turns away what is not a record at all', () => {
    for (const v of [null, undefined, 1, 'x', [], {}, [edit]]) expect([isCourseEdit(v), isScorecard(v), isMyCourse(v)]).toEqual([false, false, false]);
  });
  it('checks scorecards and stars', () => {
    const card = { id: 'a', courseId: 'b', loopId: 'all', tee: '', colour: null, gender: 'women', holes: [{ number: 1, par: 3, strokeIndex: null, lengthM: 101.5, fromMap: ['par'] }], unit: 'metres', rating: null, slope: 113, updatedAt: 1 };
    expect(isScorecard(card)).toBe(true);
    for (const bad of [{ gender: 'x' }, { colour: 'pink' }, { holes: [{ number: 1, par: 3.5, strokeIndex: null, lengthM: null }] }, { holes: {} }, { rating: '70' }, { unit: 'feet' }, { updatedAt: null }]) {
      expect(isScorecard({ ...card, ...bad })).toBe(false);
    }
    expect(isMyCourse({ id: 'a', favourite: true, openedAt: null, updatedAt: 1 })).toBe(true);
    expect(isMyCourse({ id: 'a', favourite: 1, openedAt: null, updatedAt: 1 })).toBe(false);
  });
});

describe('any set of changes', () => {
  // Small and repeatable, so a failure can be run again.
  const random = (seed: number) => () => ((seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff) / 0x7fffffff);
  const ids = ['wanaka-golf-club', 'te-anau-golf-club', 'otago-golf-club', 'gibbston-valley-golf-club', 'waikaka-golf-club', 'hagley-golf-club'];

  const someChange = (p: CoursePack, r: () => number, k: number): Change => {
    const pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
    const h = pick(p.holes);
    const x = pick(p.features);
    const spot = (): LngLat => step(p.centre, (r() - 0.5) * 900, (r() - 0.5) * 900);
    const kind = pick(['green', 'bunker', 'tee', 'fairway', 'water', 'out_of_bounds', 'stream'] as const);
    switch (Math.floor(r() * 9)) {
      case 0: return { field: 'hole', target: h.id, value: null };
      case 1: return { field: 'hole', target: `user:h${k}`, value: { number: r() < 0.2 ? null : Math.ceil(r() * 18), line: [spot(), spot()] } };
      case 2: return { field: 'number', target: h.id, value: r() < 0.2 ? null : Math.ceil(r() * 18) };
      case 3: return { field: 'line', target: h.id, value: [spot(), ...h.line.slice(1)] };
      case 4: return { field: 'green', target: h.id, value: { centre: step(h.green.centre, r() * 40, r() * 40), front: r() < 0.5 ? spot() : null, back: null } };
      case 5: return { field: 'tee', target: h.id, key: pick(['white', 'red']), value: { name: 'White', colour: 'white', point: spot(), accuracyM: null } };
      case 6: return { field: 'shape', target: x.id, value: null };
      case 7: return shape(x.id, kind, square(spot(), 2 + r() * 20));
      default: return shape(`user:s${k}`, kind, kind === 'stream' ? { type: 'LineString', coordinates: [spot(), spot()] } : square(spot(), 2 + r() * 20));
    }
  };

  it.each(ids)('never breaks, never touches the pack, and undoes completely: %s', (id) => {
    const p = readPack(id);
    const before = JSON.stringify(p);
    const r = random(id.length * 7919);
    const rounds = Math.min(10, Math.ceil(4000 / p.features.length)); // the busy courses are slow to work out hundreds of times
    for (let round = 0; round < rounds; round++) {
      const edits = [...new Map(Array.from({ length: 1 + Math.floor(r() * 12) }, (_, k) => save(p, someChange(p, r, k))[0]!).map((e) => [e.id, e])).values()];
      expect(edits.every(isCourseEdit)).toBe(true);
      const c = buildCourse(p, edits, []);
      const again = buildCourse(p, [...edits].sort(() => r() - 0.5), []);
      expect(JSON.stringify([again.pack, again.teeSpots])).toBe(JSON.stringify([c.pack, c.teeSpots]));
      expect(c.orphans).toEqual([]);
      const known = new Set(c.pack.features.map((x) => x.id));
      for (const h of c.pack.holes) {
        for (const x of [h.green.featureId, ...h.teeIds, ...h.bunkerIds, ...h.waterIds, ...h.fairwayIds]) expect(x === null || known.has(x)).toBe(true);
        expect(Number.isFinite(h.lineLengthM)).toBe(true);
      }
      const inLoops = c.pack.loops.flatMap((l) => l.holeIds);
      expect(new Set(inLoops).size).toBe(inLoops.length);
      expect(inLoops.length).toBe(c.pack.holes.filter((h) => h.number !== null).length);
      // Put back one at a time, whatever is left still works, and the last one gives the pack itself.
      expect(() => edits.forEach((_, i) => buildCourse(p, edits.slice(i + 1), []))).not.toThrow();
      expect(buildCourse(p, [], []).pack).toBe(p);
      expect(JSON.stringify(p)).toBe(before);
    }
  });
});
