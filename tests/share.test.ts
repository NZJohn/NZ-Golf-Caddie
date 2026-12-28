import { describe, expect, it } from 'vitest';
import type { FeatureCollection } from 'geojson';
import { isChange } from '../src/course/check.ts';
import { addHoleChange, buildCourse } from '../src/course/edits.ts';
import { editId, type Change, type Course, type CourseEdit, type Scorecard } from '../src/course/mine.ts';
import { exportCourse, exportName, readShared } from '../src/course/share.ts';
import type { CoursePack, FeatureKind, Geometry } from '../src/course/types.ts';
import { stamp } from '../src/course/update.ts';
import { distanceM, localFrame, signedRingArea, type LngLat, type XY } from '../src/geo/geo.ts';
import { packIds, readPack } from './packs.ts';

const wanaka = readPack('wanaka-golf-club');
const castleHill = readPack('castle-hill-golf-course-9-hole-rustic');
let clock = 1000;
const save = (pack: CoursePack, ...changes: Change[]): CourseEdit[] =>
  changes.map((c) => ({ ...c, id: editId(pack.id, c), courseId: pack.id, updatedAt: (clock += 1000), was: stamp(pack, c) }));
const course = (pack: CoursePack, changes: Change[] = [], cards: Scorecard[] = []): Course => buildCourse(pack, save(pack, ...changes), cards);
/** What the app does when the player says yes. */
const take = (c: Course, changes: Change[], cards: Scorecard[] = []): Course => {
  const saved = save(c.original, ...changes);
  const ids = new Set(saved.map((e) => e.id));
  return buildCourse(c.original, [...c.edits.filter((e) => !ids.has(e.id)), ...saved], [...c.cards.filter((x) => !cards.some((y) => y.id === x.id)), ...cards]);
};
const step = (p: LngLat, x: number, y: number): LngLat => localFrame(p).toLngLat([x, y]);
const square = (p: LngLat, r: number): Geometry => {
  const s: XY[] = [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]];
  return { type: 'Polygon', coordinates: [s.map(localFrame(p).toLngLat)] };
};
const shape = (target: string, kind: FeatureKind, geometry: Geometry, name?: string): Change => ({ field: 'shape', target, value: { kind, geometry, ...(name ? { name } : {}) } });
const h = (n: number) => wanaka.holes.find((x) => x.number === n)!;
const card: Scorecard = {
  id: 'card-1', courseId: wanaka.id, loopId: 'loop-1', tee: 'White', colour: 'white', gender: 'men', unit: 'yards', rating: 70.1, slope: 121, updatedAt: 5,
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1, lengthM: 300 / 1.09361, ...(i ? {} : { fromMap: ['par'] as 'par'[] }) })),
};
const CHANGES: Change[] = [
  { field: 'green', target: h(7).id, value: { centre: step(h(7).green.centre, 40, 3), front: step(h(7).green.centre, 40, -9), back: null } },
  { field: 'number', target: h(3).id, value: 4 },
  { field: 'number', target: h(4).id, value: 3 },
  { field: 'line', target: h(5).id, value: [step(h(5).line[0]!, 11, 2), ...h(5).line.slice(1)] },
  { field: 'hole', target: h(18).id, value: null },
  { field: 'tee', target: h(1).id, key: 'white', value: { name: 'White', colour: 'white', point: h(1).line[0]!, accuracyM: 3.4 } },
  { field: 'shape', target: h(1).bunkerIds[0]!, value: null },
  shape(h(2).green.featureId!, 'green', square(h(2).green.centre, 9)),
  shape('user:b', 'bunker', square(step(h(9).green.centre, 22, 0), 3), 'Big Bertha'),
];
const mate = course(wanaka, CHANGES, [card]);
const parse = (text: string) => JSON.parse(text) as FeatureCollection & { attribution: string[]; golfCaddie: { changes: Change[]; scorecards: Scorecard[]; help: string } };
/** The same to seven places, which is about a centimetre. */
const expectSamePlaces = (a: Course, b: Course): void => {
  const numbers = (v: unknown): number[] => (typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(numbers) : []);
  const places = (c: Course) => [c.pack.holes.map((x) => [x.line, x.green.centre, x.green.front, x.green.back]), c.pack.features.map((x) => x.geometry.coordinates), Object.values(c.teeSpots).map((l) => l.map((t) => t.point))];
  const words = (c: Course) => [c.pack.holes.map((x) => [x.id, x.number, x.teeIds, x.bunkerIds, x.waterIds, x.fairwayIds, x.green.featureId, x.issues]), c.pack.features.map((x) => [x.id, x.kind, x.name]), c.pack.loops];
  const [x, y] = [numbers(places(a)), numbers(places(b))];
  expect(x.length).toBe(y.length);
  expect(Math.max(...x.map((n, i) => Math.abs(n - y[i]!)))).toBeLessThanOrEqual(1e-7);
  expect(words(a)).toEqual(words(b));
};

describe('a file the app made', () => {
  const text = exportCourse(mate);
  it('is ordinary GeoJSON with golf tags, and keeps the credits', () => {
    const f = parse(text);
    expect(f.type).toBe('FeatureCollection');
    expect(f.attribution).toEqual(expect.arrayContaining(['© OpenStreetMap contributors, ODbL', expect.stringContaining('LINZ')]));
    const by = (id: string) => f.features.find((x) => x.id === id)!;
    expect(by(h(2).id)).toMatchObject({ geometry: { type: 'LineString' }, properties: { golf: 'hole', ref: '2', name: h(2).name, source: 'OpenStreetMap' } });
    expect(by(h(3).id).properties).toMatchObject({ ref: '4', source: 'player' });
    expect(by(h(1).id).properties).toMatchObject({ 'par:men:white': '4', 'handicap:women:white': '15' });
    expect(by('user:b')).toMatchObject({ geometry: { type: 'Polygon' }, properties: { golf: 'bunker', name: 'Big Bertha', source: 'player' } });
    expect(f.features.some((x) => x.id === h(18).id)).toBe(false);
    expect(f.features.find((x) => x.properties!.tee === 'white' && x.geometry.type === 'Point')!.properties).toMatchObject({ golf: 'tee', name: 'White', ref: '1' });
    expect(f.golfCaddie.help).toContain('scorecards');
    for (const x of f.features) if (x.geometry.type === 'Polygon') x.geometry.coordinates.forEach((r, i) => expect(signedRingArea(r as XY[]) > 0).toBe(i === 0));
    expect(new Set(f.features.map((x) => x.id)).size).toBe(f.features.length);
    expect(exportName(mate, 'mine')).toBe('wanaka-golf-club-my-changes.geojson');
  });
  it.each(['course', 'mine'] as const)('gives a phone without the changes exactly the same course: %s', (what) => {
    const got = readShared(exportCourse(mate, what), course(wanaka));
    expect(got).toMatchObject({ from: what, ignored: [], replacing: { changes: [], cards: [], words: [] } });
    expect(got.words).toEqual([
      'Takes off hole 18',
      'Changes the number of holes 3 and 4',
      'Changes the line of hole 5',
      'Sets the green on hole 7',
      'Marks 1 tee',
      'Adds 1 bunker',
      'Redraws 1 green',
      'Takes off 1 bunker',
      'Adds 1 scorecard: White, men',
    ]);
    expect(got.cards).toEqual([card]);
    expect(got.changes.every(isChange)).toBe(true);
    const now = take(course(wanaka), got.changes, got.cards);
    expectSamePlaces(now, mate);
    expect(now.teeSpots).toEqual(mate.teeSpots);
    // And the same file has nothing more to give.
    expect(readShared(exportCourse(mate, what), now)).toMatchObject({ changes: [], cards: [], words: [], ignored: [], replacing: { changes: [], cards: [] } });
  });
  it('survives being passed on again and again', () => {
    let c = course(wanaka);
    let last = text;
    for (let i = 0; i < 4; i++) {
      const got = readShared(last, course(wanaka));
      c = take(course(wanaka), got.changes, got.cards);
      last = exportCourse(c);
    }
    expect(parse(last).golfCaddie.changes).toEqual(parse(text).golfCaddie.changes);
    expect(parse(last).features).toEqual(parse(text).features);
  });
  it('never replaces this player’s own work without saying so', () => {
    const mine: Change = { field: 'green', target: h(7).id, value: { centre: step(h(7).green.centre, -20, 0), front: null, back: null } };
    const myCard = { ...card, id: 'card-9', rating: 69 };
    const got = readShared(text, course(wanaka, [mine, { field: 'number', target: h(18).id, value: 20 }], [myCard]));
    expect(got.changes.some((c) => c.field === 'green')).toBe(false);
    expect(got.replacing.words).toEqual(['Takes off hole 20', 'Sets the green on hole 7', 'Replaces 1 scorecard: White, men']);
    expect(got.replacing.cards[0]).toMatchObject({ id: 'card-9', rating: 70.1 });
  });
  it('knows when two people drew the same thing', () => {
    const got = readShared(text, course(wanaka, [shape('user:mine', 'bunker', square(step(h(9).green.centre, 22, 1), 3))]));
    expect(got.changes.some((c) => c.target === 'user:b')).toBe(false);
    expect(got.ignored).toEqual(['1 thing you had already drawn in the same place.']);
  });
  it('puts work on a hole the map has gained since onto the map’s own hole', () => {
    const tee = castleHill.centre;
    const green = step(tee, 0, 250);
    const theirs = course(castleHill, [addHoleChange(1, tee, green, 'user:1'), { field: 'green', target: 'user:1', value: { centre: green, front: step(green, 0, -9), back: null } }]);
    const newer = structuredClone(castleHill);
    newer.holes = [{ ...structuredClone(h(1)), id: 'osm:w1', number: 1, line: [step(tee, 2, 1), step(green, 0, 2)], lineLengthM: 251, green: { featureId: null, centre: step(green, 0, 2), front: null, back: null, depthM: null } }];
    const got = readShared(exportCourse(theirs), course(newer));
    expect(got.changes.map((c) => [c.field, c.target])).toEqual([['green', 'osm:w1']]);
  });
  it('says what it can’t place', () => {
    const newer = structuredClone(wanaka);
    newer.holes = newer.holes.filter((x) => x.number !== 7);
    const got = readShared(text, course(newer));
    expect(got.ignored).toEqual(['1 change is to something that isn’t on this phone’s map. Updating the course may help.']);
    expect(got.changes).toHaveLength(CHANGES.length - 1);
  });
  it('is for one course only', () => {
    expect(() => readShared(text, course(castleHill))).toThrow('That file is for Wanaka Golf Club, not for Castle Hill Golf Course (9-hole rustic).');
  });
  it('works for every pack', () => {
    for (const id of packIds.filter((_, i) => i % 8 === 0)) {
      const c = course(readPack(id));
      const plain = parse(exportCourse(c)) as unknown as Record<string, unknown>;
      expect(readShared(JSON.stringify(plain), c)).toMatchObject({ from: 'course', changes: [], words: [], ignored: [] });
      // Without the app's own part it is still the same course, so there is nothing to change.
      delete plain.golfCaddie;
      const read = c.pack.holes.length ? readShared(JSON.stringify(plain), c) : null;
      expect([id, read?.changes ?? []]).toEqual([id, []]);
    }
  });
});

describe('a file changed in another tool', () => {
  const edited = (change: (f: ReturnType<typeof parse>) => void): string => {
    const f = parse(exportCourse(mate));
    change(f);
    return JSON.stringify(f);
  };
  it('uses the shapes as they are now, and still knows what was taken off', () => {
    const b2 = h(2).bunkerIds[0]!;
    const got = readShared(
      edited((f) => {
        f.features.find((x) => x.id === b2)!.geometry = square(step(h(2).green.centre, 30, 30), 5);
        f.features.push({ type: 'Feature', properties: { golf: 'bunker' }, geometry: square(step(h(2).green.centre, -30, 30), 5) });
      }),
      course(wanaka),
    );
    expect(got.from).toBe('other');
    expect(got.ignored[0]).toBe('The shapes were changed in another tool, so they were read as they are now.');
    const now = take(course(wanaka), got.changes, got.cards);
    const like = take(mate, got.changes.filter((c) => c.target === b2 || (c.field === 'shape' && c.target.startsWith('user:') && c.target !== 'user:b')));
    const key = (x: Course) => x.pack.holes.map((y) => [y.id, y.number, y.green.featureId, y.bunkerIds.length, Math.round(y.lineLengthM), Math.round(y.green.depthM ?? 0)]);
    expect(key(now)).toEqual(key(like));
    expect(now.teeSpots[h(1).id]![0]!.name).toBe('White');
  });
  it('takes nothing off because it is missing', () => {
    const got = readShared(edited((f) => void (f.features = f.features.filter((x) => x.properties!.golf !== 'fairway'))), course(wanaka));
    expect(got.ignored[1]).toMatch(/^\d+ shapes are missing from the file\. They stay on this phone\.$/);
    expect(got.changes.filter((c) => c.value === null)).toHaveLength(2);
  });
});

describe('a plain GeoJSON file', () => {
  const c = course(castleHill);
  const [lng, lat] = castleHill.centre;
  const tee: LngLat = [lng, lat];
  const green: LngLat = step(tee, 0, 300);
  const file = (...features: unknown[]) => JSON.stringify({ type: 'FeatureCollection', features });
  const f = (properties: unknown, geometry: unknown, more: object = {}) => ({ type: 'Feature', properties, geometry, ...more });
  const line = (...coordinates: unknown[]) => ({ type: 'LineString', coordinates });

  it('gives holes, greens, bunkers and marked tees', () => {
    const got = readShared(
      file(
        f({ golf: 'hole', ref: '1', par: '4' }, line([...tee, 500], [...green, 510])),
        f({ golf: 'green' }, square(green, 9)),
        f({ golf: 'bunker', name: 'Hell\u0000 \n bunker' }, { type: 'MultiPolygon', coordinates: [(square(step(green, 15, 0), 3) as { coordinates: unknown }).coordinates, (square(step(green, -15, 0), 3) as { coordinates: unknown }).coordinates] }),
        f({ natural: 'water' }, square(step(green, 30, -80), 12)),
        f({ golf: 'pin' }, { type: 'Point', coordinates: green }),
        f({ highway: 'footway' }, line(tee, green)),
        f({ golf: 'fairway' }, null),
        f({ golf: 'bunker' }, square([174.7, -36.8], 5)),
      ),
      c,
    );
    expect(got.from).toBe('other');
    expect(got.words).toEqual(['Adds hole 1', 'Adds 1 green, 2 bunkers and 1 patch of water']);
    expect(got.ignored).toEqual([
      '1 shape is too far from this course.',
      '1 shape couldn’t be read.',
      'Flags, because they move from day to day.',
      '1 other thing the app doesn’t use, such as paths, trees and buildings.',
      'Pars and stroke indexes. Enter those as a scorecard.',
    ]);
    const now = take(c, got.changes);
    expect(now.pack.holes).toHaveLength(1);
    const one = now.pack.holes[0]!;
    expect(one).toMatchObject({ number: 1, par: { value: null }, source: 'user' });
    expect(one.line[0]).toHaveLength(2);
    expect(one.bunkerIds).toHaveLength(2);
    expect(one.waterIds).toHaveLength(1);
    expect(one.green.depthM).toBeCloseTo(18, 0);
    expect(now.pack.features.find((x) => x.kind === 'bunker')!.name).toBe('Hell bunker');
    // The same file again adds nothing.
    expect(readShared(file(f({ golf: 'hole', ref: '1' }, line(tee, green)), f({ golf: 'green' }, square(green, 9))), now).changes).toEqual([]);
  });
  it('recognises OpenStreetMap ids and marks a tee on the nearest hole', () => {
    const b = wanaka.features.find((x) => x.kind === 'bunker')!;
    const spot = step(h(6).line[0]!, 3, 0);
    const got = readShared(
      file(
        f({ '@id': b.id.replace('osm:w', 'way/'), golf: 'bunker' }, square(step(wanaka.centre, 0, 0), 4)),
        f({ golf: 'tee', tee: 'blue', ref: '6' }, { type: 'Point', coordinates: spot }),
        f({ golf: 'hole', ref: '8' }, line(...h(8).line), { id: h(8).id.replace('osm:w', 'way/') }),
      ),
      course(wanaka),
    );
    expect(got.changes.map((x) => [x.field, x.target])).toEqual([['shape', b.id], ['tee', h(6).id]]);
    expect(distanceM((got.changes[1] as { value: { point: LngLat } }).value.point, spot)).toBeLessThan(0.02);
  });
  it('explains what is wrong', () => {
    const swap = ([a, b]: LngLat) => [b, a];
    expect(() => readShared(file(f({ golf: 'hole', ref: '1' }, line(swap(tee), swap(green)))), c)).toThrow('wrong way round');
    expect(() => readShared(file(f({ golf: 'hole', ref: '1' }, line([1270000, 5000000], [1270100, 5000000]))), c)).toThrow('map grid numbers');
    expect(() => readShared(file(f({ golf: 'bunker' }, square([174.7, -36.8], 5))), c)).toThrow('Nothing in that file is near Castle Hill');
    expect(() => readShared(file(f({ shop: 'bakery' }, { type: 'Point', coordinates: tee })), c)).toThrow('nothing about golf');
    expect(() => readShared(file(), c)).toThrow('nothing about golf');
  });
});

describe('rubbish', () => {
  const c = course(wanaka);
  it.each([
    '', '{', 'null', '[]', '1', '"x"', '{}', '{"type":"FeatureCollection"}', '{"type":"FeatureCollection","features":{}}', '{"type":"Topology"}', '['.repeat(200_000), 'x'.repeat(10_000_001),
    '{"type":"FeatureCollection","features":[null,1,"a",[],{"type":"Feature"}]}',
    '{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"golf":"constructor"},"geometry":{"type":"Point","coordinates":[1,2]}}]}',
    '{"type":"FeatureCollection","features":[],"golfCaddie":null}',
    '{"type":"FeatureCollection","features":[],"golfCaddie":{"app":"nz-golf-caddie","version":1,"course":"wanaka-golf-club"}}',
  ])('is turned away with a sentence: %.60s', (text) => {
    expect(() => readShared(text, c)).toThrow(/^(That|There|Nothing)[^{}[\]]*\.$/);
  });

  it('never lets one bad change through with the good ones', () => {
    const good = parse(exportCourse(mate));
    const bad: ((x: Record<string, unknown>) => void)[] = [
      (x) => (x.value = { kind: 'bunker', geometry: { type: 'Polygon', coordinates: [[[NaN, 0]]] } }),
      (x) => (x.value = { kind: '__proto__', geometry: { type: 'Point', coordinates: [169.1, -44.7] } }),
      (x) => (x.target = 7),
      (x) => (x.field = 'constructor'),
      (x) => (x.value = { kind: 'bunker', geometry: { type: 'Point', coordinates: [0, 0] } }),
      (x) => (x.value = { kind: 'bunker', geometry: { type: 'LineString', coordinates: Array(6000).fill([169.1, -44.7]) } }),
    ];
    for (const spoil of bad) {
      const f = structuredClone(good);
      spoil(f.golfCaddie.changes[8] as never);
      expect(() => readShared(JSON.stringify(f), c)).toThrow('damaged');
    }
    const f = structuredClone(good);
    f.golfCaddie.scorecards[0]!.holes[3]!.par = 40;
    expect(() => readShared(JSON.stringify(f), c)).toThrow('damaged');
    const newer = structuredClone(good) as unknown as { golfCaddie: { version: number } };
    newer.golfCaddie.version = 2;
    expect(() => readShared(JSON.stringify(newer), c)).toThrow('newer version');
  });

  it('keeps only what it knows, and leaves the language’s own objects alone', () => {
    const text = exportCourse(mate)
      .replace('"changes":[{', '"changes":[{"__proto__":{"polluted":1},"evil":"<script>",')
      .replaceAll('"properties":{', '"properties":{"__proto__":{"polluted":1},');
    const got = readShared(text, c);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(JSON.stringify(got.changes)).not.toMatch(/evil|proto|polluted/);
    const f = parse(exportCourse(mate));
    (f.golfCaddie.changes[8] as { value: { name: string } }).value.name = `A\u202E${'long '.repeat(38)}`;
    const name = (readShared(JSON.stringify(f), c).changes.find((x) => x.target === 'user:b') as { value: { name: string } }).value.name;
    expect(name).toHaveLength(60);
    expect(name).not.toContain('\u202E');
  });

  it('survives random damage', () => {
    let seed = 12345;
    const r = () => ((seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff) / 0x7fffffff);
    const small = exportCourse(mate, 'mine');
    const junk = [null, 0, -1, 1e9, '', 'x', [], {}, [[]], true, { type: 'Point' }];
    for (let i = 0; i < 400; i++) {
      const f = JSON.parse(small) as Record<string, unknown>;
      if (i % 2) delete f.golfCaddie;
      for (let k = 0; k < 1 + r() * 3; k++) {
        let at = f as Record<string, unknown>;
        for (let depth = 0; depth < 12; depth++) {
          const keys = Object.keys(at);
          if (!keys.length) break;
          const key = keys[Math.floor(r() * keys.length)]!;
          const next = at[key];
          if (typeof next !== 'object' || next === null || r() < 0.15) {
            at[key] = structuredClone(junk[Math.floor(r() * junk.length)]);
            break;
          }
          at = next as Record<string, unknown>;
        }
      }
      try {
        const got = readShared(JSON.stringify(f), c);
        expect([...got.changes, ...got.replacing.changes].every(isChange)).toBe(true);
        expect(() => take(c, got.changes)).not.toThrow();
      } catch (e) {
        expect((e as Error).message).toMatch(/^(That|There|Nothing).*\.$/);
      }
    }
  });
});
